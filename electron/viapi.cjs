const path = require("node:path");
const { app } = require("electron");
const { Readable } = require("node:stream");
const ImagesegModule = requireRuntimeModule("@alicloud/imageseg20191230");
const ImageenhanModule = requireRuntimeModule("@alicloud/imageenhan20190930");
const ImagesegClient = ImagesegModule.default;
const ImageenhanClient = ImageenhanModule.default;
const { Config } = requireRuntimeModule("@alicloud/openapi-client");
const { readViapiCredential } = require("./credential-vault.cjs");

function requireRuntimeModule(name) {
    try {
        return require(name);
    } catch (error) {
        if (!app.isPackaged) throw error;
        return require(path.join(process.resourcesPath, "node_modules", name));
    }
}

const ACTIONS = {
    "segment-cloth": { product: "imageseg", method: "segmentClothAdvance", request: "SegmentClothAdvanceRequest", endpoint: "imageseg.{region}.aliyuncs.com" },
    "segment-commodity": { product: "imageseg", method: "segmentCommodityAdvance", request: "SegmentCommodityAdvanceRequest", endpoint: "imageseg.{region}.aliyuncs.com" },
    "segment-body": { product: "imageseg", method: "segmentBodyAdvance", request: "SegmentBodyAdvanceRequest", endpoint: "imageseg.{region}.aliyuncs.com" },
    "image-resize": { product: "imageenhan", method: "changeImageSizeAdvance", request: "ChangeImageSizeAdvanceRequest", endpoint: "imageenhan.{region}.aliyuncs.com" },
    "super-resolution": { product: "imageenhan", method: "makeSuperResolutionImageAdvance", request: "MakeSuperResolutionImageAdvanceRequest", endpoint: "imageenhan.{region}.aliyuncs.com" },
    "remove-watermark": { product: "imageenhan", method: "removeImageWatermarkAdvance", request: "RemoveImageWatermarkAdvanceRequest", endpoint: "imageenhan.{region}.aliyuncs.com" },
};

const pending = new Map();

async function requestViapi(app, safeStorage, input) {
    const requestId = validRequestId(input?.requestId);
    const actionId = String(input?.actionId || "").trim();
    const action = ACTIONS[actionId];
    if (!action) throw new Error("不支持的阿里视觉能力");
    const inputDataUrl = String(input?.inputDataUrl || "");
    const buffer = decodeImageDataUrl(inputDataUrl);
    const credential = await readViapiCredential(app, safeStorage);
    if (!credential) throw new Error("请先在设置中配置阿里视觉 AccessKey");
    const regionId = normalizeRegionId(input?.options?.regionId || credential.regionId);
    const client = createClient(action.product, credential, regionId, action.endpoint.replace("{region}", regionId));
    const request = createRequest(action, input?.options || {}, buffer);
    const runtime = { readTimeout: clampTimeout(input?.timeoutMs), connectTimeout: 10000, maxAttempts: 2 };
    const task = Promise.resolve().then(() => client[action.method](request, runtime));
    pending.set(requestId, task);
    try {
        const response = await task;
        const data = normalizeResult(actionId, response);
        return { requestId, status: 200, data };
    } catch (error) {
        const message = error?.message || String(error);
        throw new Error(message.slice(0, 500));
    } finally {
        pending.delete(requestId);
    }
}

function createClient(product, credential, regionId, endpoint) {
    const config = new Config({ accessKeyId: credential.accessKeyId, accessKeySecret: credential.accessKeySecret, regionId });
    config.endpoint = endpoint;
    return product === "imageseg" ? new ImagesegClient(config) : new ImageenhanClient(config);
}

function createRequest(action, options, buffer) {
    const Module = action.product === "imageseg" ? ImagesegModule : ImageenhanModule;
    const Request = Module[action.request];
    if (typeof Request !== "function") throw new Error("阿里视觉 SDK 请求类型不可用");
    const request = new Request({});
    const stream = Readable.from(buffer);
    if (action.product === "imageseg") {
        request.imageURLObject = stream;
        request.returnForm = normalizeReturnForm(options.returnForm);
        if (action.method === "segmentClothAdvance") {
            const classes = Array.isArray(options.clothClass) ? options.clothClass.filter((value) => typeof value === "string").slice(0, 8) : [];
            if (classes.length) request.clothClass = classes;
            if (Number.isFinite(Number(options.outMode))) request.outMode = Math.max(0, Math.min(2, Math.floor(Number(options.outMode))));
        }
    } else if (action.method === "changeImageSizeAdvance") {
        request.urlObject = stream;
        // The first task UI has no dimension controls yet. Keep the default
        // useful (a square 1K product canvas) and allow advanced callers to
        // override it through providerParameters.
        request.width = boundedDimension(options.width || 1024, 64, 8192);
        request.height = boundedDimension(options.height || 1024, 64, 8192);
    } else if (action.method === "makeSuperResolutionImageAdvance") {
        request.urlObject = stream;
        request.mode = options.mode === "face" ? "face" : "base";
        request.outputFormat = options.outputFormat === "jpg" ? "jpg" : "png";
        request.outputQuality = boundedDimension(options.outputQuality || 95, 1, 100);
        request.upscaleFactor = boundedDimension(options.upscaleFactor || 2, 1, 4);
    } else {
        request.imageURLObject = stream;
    }
    return request;
}

function normalizeResult(actionId, response) {
    const body = response?.body || response || {};
    const data = body.data || {};
    let imageUrl = "";
    if (actionId === "segment-cloth") imageUrl = data.elements?.[0]?.imageURL || data.elements?.[0]?.classUrl?.foreground || "";
    else if (actionId === "segment-body" || actionId === "remove-watermark") imageUrl = data.imageURL || "";
    else imageUrl = data.imageURL || data.url || "";
    if (!imageUrl) throw new Error("阿里视觉接口未返回图片地址");
    return { imageUrl, requestId: body.requestId || body.RequestId || "", actionId };
}

function decodeImageDataUrl(value) {
    const match = value.match(/^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\r\n]+)$/i);
    if (!match) throw new Error("仅支持 base64 图片输入");
    const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
    if (!buffer.length || buffer.length > 40 * 1024 * 1024) throw new Error("图片大小必须在 40MB 以内");
    return buffer;
}

function normalizeReturnForm(value) {
    return ["mask", "whiteBK", "transparent", "crop"].includes(value) ? value : "transparent";
}

function normalizeRegionId(value) {
    const regionId = String(value || "cn-shanghai").trim();
    return /^[a-z0-9-]{1,64}$/i.test(regionId) ? regionId : "cn-shanghai";
}

function boundedDimension(value, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return min;
    return Math.max(min, Math.min(max, Math.floor(number)));
}

function clampTimeout(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(5000, Math.min(180000, Math.floor(number))) : 120000;
}

function validRequestId(value) {
    const requestId = String(value || "").trim();
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(requestId)) throw new Error("请求标识无效");
    return requestId;
}

async function cancelViapi(requestId) {
    const task = pending.get(String(requestId || ""));
    // The generated SDK does not expose AbortSignal cancellation. Removing the
    // handle still prevents stale UI requests from being tracked indefinitely.
    return Boolean(task && pending.delete(String(requestId || "")));
}

module.exports = { ACTIONS, cancelViapi, requestViapi };
