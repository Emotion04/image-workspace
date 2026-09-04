import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { Readable } from "node:stream";

import type { ModelAdapter, ModelAdapterInput } from "@denim-studio/core";

import type { ViapiServerConfig } from "../config.js";

export type ViapiActionId = "segment-cloth" | "segment-commodity" | "segment-body" | "image-resize" | "super-resolution" | "remove-watermark";

type ViapiAction = {
    product: "imageseg" | "imageenhan";
    method: string;
    request: string;
    endpoint: string;
    label: string;
};

export const VIAPI_ACTIONS: Record<ViapiActionId, ViapiAction> = {
    "segment-cloth": { product: "imageseg", method: "segmentClothAdvance", request: "SegmentClothAdvanceRequest", endpoint: "imageseg.{region}.aliyuncs.com", label: "服饰分割" },
    "segment-commodity": { product: "imageseg", method: "segmentCommodityAdvance", request: "SegmentCommodityAdvanceRequest", endpoint: "imageseg.{region}.aliyuncs.com", label: "商品分割" },
    "segment-body": { product: "imageseg", method: "segmentBodyAdvance", request: "SegmentBodyAdvanceRequest", endpoint: "imageseg.{region}.aliyuncs.com", label: "人体分割" },
    "image-resize": { product: "imageenhan", method: "changeImageSizeAdvance", request: "ChangeImageSizeAdvanceRequest", endpoint: "imageenhan.{region}.aliyuncs.com", label: "智能裁剪" },
    "super-resolution": { product: "imageenhan", method: "makeSuperResolutionImageAdvance", request: "MakeSuperResolutionImageAdvanceRequest", endpoint: "imageenhan.{region}.aliyuncs.com", label: "超分辨率" },
    "remove-watermark": { product: "imageenhan", method: "removeImageWatermarkAdvance", request: "RemoveImageWatermarkAdvanceRequest", endpoint: "imageenhan.{region}.aliyuncs.com", label: "去除水印" },
};

const require = createRequire(import.meta.url);

/** Server Adapter for Alibaba Cloud Visual Intelligence Platform actions. */
export function createViapiAdapter(actionId: ViapiActionId, config: ViapiServerConfig): ModelAdapter {
    const action = VIAPI_ACTIONS[actionId];
    return {
        id: `viapi:${actionId}`,
        capabilities: { operations: ["edit"], maxReferences: 1, maxOutputs: 1 },
        validate: (input) => {
            if (!config.accessKeyId || !config.accessKeySecret) return "服务器尚未配置阿里视觉 AccessKey";
            if (input.references.length !== 1) return `${action.label}需要 1 张参考图`;
            return undefined;
        },
        run: async (input) => {
            if (input.signal?.aborted) throw new DOMException("请求已取消", "AbortError");
            const reference = input.references[0];
            if (!reference) throw new Error(`${action.label}需要 1 张参考图`);
            input.onStatus?.({ state: `正在调用${action.label}`, elapsedMs: 0 });
            const response = await invokeViapi(actionId, action, config, reference.dataUrl, input.providerParameters || {});
            if (input.signal?.aborted) throw new DOMException("请求已取消", "AbortError");
            input.onStatus?.({ taskId: response.requestId, state: "completed", elapsedMs: 0 });
            return { images: [{ id: randomUUID(), dataUrl: response.imageUrl }], requestId: response.requestId };
        },
    };
}

async function invokeViapi(actionId: ViapiActionId, action: ViapiAction, credentials: ViapiServerConfig, inputDataUrl: string, options: Record<string, unknown>) {
    const sdk = loadSdk();
    const regionId = normalizeRegionId(options.regionId || credentials.regionId);
    const config = new sdk.Config({ accessKeyId: credentials.accessKeyId, accessKeySecret: credentials.accessKeySecret, regionId }) as { endpoint?: string };
    config.endpoint = action.endpoint.replace("{region}", regionId);
    const Client = action.product === "imageseg" ? sdk.ImagesegClient : sdk.ImageenhanClient;
    const client = new Client(config) as Record<string, (request: unknown, runtime: unknown) => Promise<unknown>>;
    const request = createRequest(sdk, action, inputDataUrl, options);
    const response = await client[action.method](request, { readTimeout: clampTimeout(options.timeoutMs), connectTimeout: 10000, maxAttempts: 2 });
    return normalizeResponse(actionId, response);
}

function loadSdk() {
    try {
        const imagesegModule = require("@alicloud/imageseg20191230") as Record<string, unknown>;
        const imageenhanModule = require("@alicloud/imageenhan20190930") as Record<string, unknown>;
        const openapiModule = require("@alicloud/openapi-client") as Record<string, unknown>;
        const ImagesegClient = (imagesegModule.default || imagesegModule) as new (config: unknown) => unknown;
        const ImageenhanClient = (imageenhanModule.default || imageenhanModule) as new (config: unknown) => unknown;
        const Config = openapiModule.Config as new (input: Record<string, string>) => unknown;
        if (!ImagesegClient || !ImageenhanClient || !Config) throw new Error("SDK 导出不完整");
        return { imagesegModule, imageenhanModule, ImagesegClient, ImageenhanClient, Config };
    } catch (error) {
        throw new Error(`阿里视觉 SDK 未安装或不可用：${error instanceof Error ? error.message : String(error)}`);
    }
}

function createRequest(sdk: ReturnType<typeof loadSdk>, action: ViapiAction, inputDataUrl: string, options: Record<string, unknown>) {
    const module = action.product === "imageseg" ? sdk.imagesegModule : sdk.imageenhanModule;
    const Request = module[action.request] as (new (input: Record<string, unknown>) => Record<string, unknown>) | undefined;
    if (typeof Request !== "function") throw new Error("阿里视觉 SDK 请求类型不可用");
    const request = new Request({});
    const stream = Readable.from(decodeImageDataUrl(inputDataUrl));
    if (action.product === "imageseg") {
        request.imageURLObject = stream;
        request.returnForm = normalizeReturnForm(options.returnForm);
        if (action.method === "segmentClothAdvance") {
            const clothClass = Array.isArray(options.clothClass) ? options.clothClass.filter((value): value is string => typeof value === "string").slice(0, 8) : [];
            if (clothClass.length) request.clothClass = clothClass;
            if (Number.isFinite(Number(options.outMode))) request.outMode = Math.max(0, Math.min(2, Math.floor(Number(options.outMode))));
        }
    } else if (action.method === "changeImageSizeAdvance") {
        request.urlObject = stream;
        request.width = boundedInteger(options.width, 1024, 64, 8192);
        request.height = boundedInteger(options.height, 1024, 64, 8192);
    } else if (action.method === "makeSuperResolutionImageAdvance") {
        request.urlObject = stream;
        request.mode = options.mode === "face" ? "face" : "base";
        request.outputFormat = options.outputFormat === "jpg" ? "jpg" : "png";
        request.outputQuality = boundedInteger(options.outputQuality, 95, 1, 100);
        request.upscaleFactor = boundedInteger(options.upscaleFactor, 2, 1, 4);
    } else {
        request.imageURLObject = stream;
    }
    return request;
}

function normalizeResponse(actionId: ViapiActionId, response: unknown) {
    const record = asRecord(response);
    const body = asRecord(record?.body) || record || {};
    const data = asRecord(body.data) || {};
    let imageUrl = "";
    if (actionId === "segment-cloth") {
        const elements = Array.isArray(data.elements) ? data.elements : [];
        const first = asRecord(elements[0]);
        imageUrl = asString(first?.imageURL) || asString(asRecord(first?.classUrl)?.foreground);
    } else if (actionId === "segment-body" || actionId === "remove-watermark") {
        imageUrl = asString(data.imageURL);
    } else {
        imageUrl = asString(data.imageURL) || asString(data.url);
    }
    if (!imageUrl) throw new Error("阿里视觉接口未返回图片地址");
    return { imageUrl, requestId: asString(body.requestId) || asString(body.RequestId) || "" };
}

function decodeImageDataUrl(value: string) {
    const match = String(value || "").match(/^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\r\n]+)$/i);
    if (!match) throw new Error("仅支持 base64 图片输入");
    const buffer = Buffer.from(match[1].replace(/\s+/g, ""), "base64");
    if (!buffer.length || buffer.length > 40 * 1024 * 1024) throw new Error("图片大小必须在 40MB 以内");
    return buffer;
}

function normalizeReturnForm(value: unknown) {
    return ["mask", "whiteBK", "transparent", "crop"].includes(String(value || "")) ? String(value) : "transparent";
}

function normalizeRegionId(value: unknown) {
    const regionId = String(value || "cn-shanghai").trim();
    return /^[a-z0-9-]{1,64}$/i.test(regionId) ? regionId : "cn-shanghai";
}

function boundedInteger(value: unknown, fallback: number, minimum: number, maximum: number) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, Math.floor(number))) : fallback;
}

function clampTimeout(value: unknown) {
    return boundedInteger(value, 120000, 5000, 180000);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function asString(value: unknown) {
    return typeof value === "string" ? value.trim() : "";
}
