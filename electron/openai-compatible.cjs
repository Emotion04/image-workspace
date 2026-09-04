const { readChannelCredential } = require("./credential-vault.cjs");

const DEFAULT_TIMEOUT_MS = 120000;
const OPERATIONS = new Set(["models.list", "image.generate", "image.edit", "responses.image"]);
const ALLOWED_REQUEST_HEADERS = new Set(["x-openai-actor-authorization"]);
const activeRequests = new Map();

function normalizeBaseUrl(value) {
    const baseUrl = String(value || "").trim().replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(baseUrl)) throw new Error("接口地址必须使用 http 或 https");
    return baseUrl.toLowerCase().endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
}

function pathForOperation(operation) {
    if (operation === "models.list") return "/models";
    if (operation === "image.generate") return "/images/generations";
    if (operation === "image.edit") return "/images/edits";
    if (operation === "responses.image") return "/responses";
    throw new Error("不支持的模型操作");
}

function dataUrlToBlob(value) {
    const match = String(value || "").match(/^data:([^;,]+);base64,(.+)$/s);
    if (!match) throw new Error("参考图片必须是 data URL");
    return new Blob([Buffer.from(match[2], "base64")], { type: match[1] || "image/png" });
}

function requestHeaders(value) {
    if (!value || typeof value !== "object") return {};
    return Object.fromEntries(
        Object.entries(value)
            .filter(([key, headerValue]) => ALLOWED_REQUEST_HEADERS.has(key.toLowerCase()) && typeof headerValue === "string" && headerValue.trim())
            .map(([key, headerValue]) => [key.toLowerCase(), headerValue.trim()]),
    );
}

async function performRequest({ requestId, baseUrl, operation, apiKey, body, images, mask, headers: configuredHeaders, timeoutMs }) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));
    try {
        if (requestId) activeRequests.set(requestId, controller);
        const headers = { Authorization: `Bearer ${apiKey}`, ...requestHeaders(configuredHeaders) };
        let requestBody;
        if (operation === "image.edit") {
            const form = new FormData();
            const payload = body && typeof body === "object" ? body : {};
            for (const [key, value] of Object.entries(payload)) {
                if (value !== undefined && value !== null) form.set(key, String(value));
            }
            for (const image of Array.isArray(images) ? images : []) {
                form.append("image", dataUrlToBlob(image.dataUrl), image.name || "reference.png");
            }
            if (mask?.dataUrl) form.set("mask", dataUrlToBlob(mask.dataUrl), mask.name || "mask.png");
            requestBody = form;
        } else if (body !== undefined) {
            headers["Content-Type"] = "application/json";
            requestBody = JSON.stringify(body);
        }
        const endpoint = `${normalizeBaseUrl(baseUrl)}${pathForOperation(operation)}`;
        const method = operation === "models.list" ? "GET" : "POST";
        const response = await fetch(endpoint, { method, headers, body: requestBody, signal: controller.signal });
        const text = await response.text();
        let data;
        try {
            data = text ? JSON.parse(text) : {};
        } catch {
            data = { message: text.slice(0, 500) };
        }
        return { status: response.status, data };
    } catch (error) {
        if (error?.name === "AbortError") throw new Error(`模型请求超时（operation=${operation}；requestId=${requestId || "unknown"}）`);
        const cause = error && typeof error === "object" && error.cause && typeof error.cause === "object" ? error.cause : null;
        const code = cause && typeof cause.code === "string" ? cause.code : error && typeof error === "object" && typeof error.code === "string" ? error.code : "";
        const message = error instanceof Error ? error.message : String(error || "未知错误");
        const formatted = new Error(`OpenAI-compatible 网络请求失败：${message}${code ? ` [${code}]` : ""}（operation=${operation}；requestId=${requestId || "unknown"}）`);
        formatted.provider = "OpenAI-compatible";
        formatted.code = code || "NETWORK_ERROR";
        formatted.requestId = requestId || "unknown";
        formatted.endpoint = `${normalizeBaseUrl(baseUrl)}${pathForOperation(operation)}`;
        formatted.cause = error;
        throw formatted;
    } finally {
        clearTimeout(timeout);
        if (requestId) activeRequests.delete(requestId);
    }
}

async function requestOpenAiCompatible(app, safeStorage, input) {
    const operation = String(input?.operation || "");
    if (!OPERATIONS.has(operation)) throw new Error("不支持的模型操作");
    const channelId = String(input?.channelId || "").trim();
    const apiKey = await readChannelCredential(app, safeStorage, channelId, { includeStaged: input?.allowStagedCredential === true });
    if (!apiKey) throw new Error("当前渠道尚未配置 API Key");
    const requestId = String(input?.requestId || "");
    const result = await performRequest({ requestId, baseUrl: input?.baseUrl, operation, apiKey, body: input?.body, images: input?.images, mask: input?.mask, headers: input?.requestHeaders, timeoutMs: input?.timeoutMs });
    return { requestId, ...result };
}

async function testOpenAiCompatibleConnection(app, safeStorage, input) {
    const apiKey = input?.channelId ? await readChannelCredential(app, safeStorage, input.channelId, { includeStaged: input?.allowStagedCredential === true }) : "";
    if (!apiKey) throw new Error("请先填写 API Key");
    const requestId = String(input?.requestId || "");
    const result = await performRequest({ requestId, baseUrl: input?.baseUrl, operation: "models.list", apiKey, headers: input?.requestHeaders, timeoutMs: input?.timeoutMs });
    return { requestId, ...result };
}

function cancelOpenAiCompatible(requestId) {
    const controller = activeRequests.get(String(requestId || "").trim());
    if (!controller) return false;
    controller.abort();
    return true;
}

module.exports = { requestOpenAiCompatible, testOpenAiCompatibleConnection, cancelOpenAiCompatible, normalizeBaseUrl, pathForOperation, requestHeaders };
