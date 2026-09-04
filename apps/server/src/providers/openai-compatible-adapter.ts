import { randomUUID } from "node:crypto";

import type { ModelAdapter, ModelAdapterInput, ModelAdapterResult } from "@denim-studio/core";

import type { OpenAiCompatibleServerProviderConfig } from "../config.js";
import { asRecord, firstString, isProviderRetryableError, normalizeProviderTransportError, providerErrorFromPayload, readProviderPayload } from "../provider-error.js";

const PROVIDER_NAME = "OpenAI-compatible";

type ImagePayload = {
    data?: Array<Record<string, unknown>>;
    images?: Array<Record<string, unknown>>;
    results?: Array<Record<string, unknown>>;
    code?: string | number;
    msg?: string;
    message?: string;
    error?: unknown;
};

/**
 * Server-side implementation for OpenAI Images and Responses image tools.
 * It is intentionally protocol-focused: workflow orchestration stays in core.
 */
export function createOpenAiCompatibleAdapter(config: OpenAiCompatibleServerProviderConfig): ModelAdapter {
    return {
        id: `openai-compatible:${config.imageModel}`,
        capabilities: { operations: ["generate", "edit"], maxReferences: 10 },
        validate: (input) => (input.references.length > 10 ? "当前模型最多支持 10 张参考图" : undefined),
        run: (input) => (config.wireApi === "responses" ? requestResponsesImage(config, input) : requestImagesApi(config, input)),
        isRetryableError: isProviderRetryableError,
    };
}

async function requestImagesApi(config: OpenAiCompatibleServerProviderConfig, input: ModelAdapterInput): Promise<ModelAdapterResult> {
    input.onStatus?.({ state: input.operation === "edit" ? "正在提交图像编辑" : "正在提交图像生成", elapsedMs: 0 });
    const endpoint = `${openAiBaseUrl(config.baseUrl)}${input.operation === "edit" ? "/images/edits" : "/images/generations"}`;
    const response = input.operation === "edit" ? await fetch(endpoint, editRequest(config, input)) : await fetch(endpoint, generationRequest(config, input));
    const payload = await readProviderPayload(response);
    if (!response.ok) throw providerErrorFromPayload(PROVIDER_NAME, payload, { status: response.status, endpoint });
    return { images: parseImagesPayload(payload), requestId: requestIdFrom(payload) };
}

function generationRequest(config: OpenAiCompatibleServerProviderConfig, input: ModelAdapterInput): RequestInit {
    const size = resolveImageSize(input.size, input.quality);
    const body: Record<string, unknown> = {
        ...safeProviderParameters(input.providerParameters, ["model", "prompt", "n", "size", "quality", "background", "response_format", "output_format"]),
        model: config.imageModel,
        prompt: input.prompt,
        n: input.count,
        ...(input.quality ? { quality: normalizeQuality(input.quality) } : {}),
        ...(size ? { size } : {}),
        ...(normalizeBackground(input.background) ? { background: "transparent" } : {}),
        ...(!/gpt-image/i.test(config.imageModel) ? { response_format: "b64_json" } : {}),
        output_format: "png",
    };
    return {
        method: "POST",
        headers: jsonHeaders(config),
        body: JSON.stringify(body),
        signal: input.signal,
    };
}

function editRequest(config: OpenAiCompatibleServerProviderConfig, input: ModelAdapterInput): RequestInit {
    const form = new FormData();
    const parameters = {
        ...safeProviderParameters(input.providerParameters, ["model", "prompt", "n", "size", "quality", "background", "response_format", "output_format", "image", "mask"]),
        model: config.imageModel,
        prompt: input.prompt,
        n: input.count,
        ...(input.quality ? { quality: normalizeQuality(input.quality) } : {}),
        ...(resolveImageSize(input.size, input.quality) ? { size: resolveImageSize(input.size, input.quality) } : {}),
        ...(normalizeBackground(input.background) ? { background: "transparent" } : {}),
        ...(!/gpt-image/i.test(config.imageModel) ? { response_format: "b64_json" } : {}),
        output_format: "png",
    };
    Object.entries(parameters).forEach(([key, value]) => {
        if (value !== undefined && value !== null && isFormValue(value)) form.set(key, String(value));
    });
    input.references.forEach((reference) => form.append("image", dataUrlToBlob(reference.dataUrl), safeFileName(reference.name)));
    return {
        method: "POST",
        headers: authorizationHeaders(config),
        body: form,
        signal: input.signal,
    };
}

async function requestResponsesImage(config: OpenAiCompatibleServerProviderConfig, input: ModelAdapterInput): Promise<ModelAdapterResult> {
    const endpoint = `${openAiBaseUrl(config.baseUrl)}/responses`;
    const images = [] as ModelAdapterResult["images"];
    const startedAt = Date.now();
    for (let index = 0; index < input.count; index += 1) {
        input.onStatus?.({ state: `正在生成第 ${index + 1} 张`, elapsedMs: Date.now() - startedAt });
        const imageTool: Record<string, unknown> = {
            type: "image_generation",
            action: input.operation === "edit" ? "edit" : "generate",
            ...(input.quality ? { quality: normalizeQuality(input.quality) } : {}),
            ...(resolveImageSize(input.size, input.quality) ? { size: resolveImageSize(input.size, input.quality) } : {}),
            ...(normalizeBackground(input.background) ? { background: "transparent" } : {}),
        };
        const body: Record<string, unknown> = {
            ...safeProviderParameters(input.providerParameters, ["model", "input", "tools"]),
            model: config.imageModel,
            input: [
                {
                    role: "user",
                    content: [{ type: "input_text", text: input.prompt }, ...input.references.map((reference) => ({ type: "input_image", image_url: reference.dataUrl }))],
                },
            ],
            tools: [imageTool],
        };
        try {
            const response = await fetch(endpoint, { method: "POST", headers: jsonHeaders(config), body: JSON.stringify(body), signal: input.signal });
            const payload = await readProviderPayload(response);
            if (!response.ok) throw providerErrorFromPayload(PROVIDER_NAME, payload, { status: response.status, endpoint });
            const image = parseResponsesImage(payload);
            images.push({ id: randomUUID(), dataUrl: image });
        } catch (error) {
            throw normalizeProviderTransportError(PROVIDER_NAME, endpoint, error);
        }
    }
    return { images };
}

function parseImagesPayload(value: unknown) {
    const payload = (value || {}) as ImagePayload;
    if (payload.code !== undefined && String(payload.code) !== "0") throw providerErrorFromPayload(PROVIDER_NAME, payload);
    const candidates = payload.data || payload.images || payload.results || [];
    const images = candidates
        .map(imageSourceFrom)
        .filter((source): source is string => Boolean(source))
        .map((dataUrl) => ({ id: randomUUID(), dataUrl }));
    if (!images.length) throw providerErrorFromPayload(PROVIDER_NAME, payload, { fallback: "模型没有返回图片" });
    return images;
}

function parseResponsesImage(payload: unknown) {
    const record = asRecord(payload);
    const output = Array.isArray(record?.output) ? record.output : [];
    for (const item of output) {
        const call = asRecord(item);
        if (call?.type !== "image_generation_call") continue;
        const source = imageSourceFrom(call);
        if (source) return source;
    }
    const source = imageSourceFrom(record || {});
    if (source) return source;
    throw providerErrorFromPayload(PROVIDER_NAME, payload, { fallback: "Responses 图像工具没有返回图片" });
}

function imageSourceFrom(value: unknown) {
    const record = asRecord(value);
    if (!record) return undefined;
    const direct = firstString(record.b64_json, record.image_base64, record.base64, record.result);
    if (direct && /^data:image\//i.test(direct)) return direct;
    if (direct && /^[A-Za-z0-9+/=\r\n]+$/.test(direct)) return `data:image/png;base64,${direct.replace(/\s+/g, "")}`;
    const url = firstString(record.url, record.image_url, record.image);
    return url && (/^https?:\/\//i.test(url) || /^data:image\//i.test(url)) ? url : undefined;
}

function requestIdFrom(value: unknown) {
    const record = asRecord(value);
    return firstString(record?.request_id, record?.requestId, record?.id);
}

function openAiBaseUrl(value: string) {
    const baseUrl = value.trim().replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(baseUrl)) throw new Error("接口地址必须使用 http 或 https");
    return /\/v1$/i.test(baseUrl) ? baseUrl : `${baseUrl}/v1`;
}

function authorizationHeaders(config: OpenAiCompatibleServerProviderConfig) {
    return { Authorization: `Bearer ${config.apiKey}`, ...(config.requestHeaders || {}) };
}

function jsonHeaders(config: OpenAiCompatibleServerProviderConfig) {
    return { ...authorizationHeaders(config), "Content-Type": "application/json" };
}

function dataUrlToBlob(value: string) {
    const match = String(value || "").match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]+)$/i);
    if (!match) throw new Error("参考图片必须是 base64 图片数据");
    return new Blob([Buffer.from(match[2].replace(/\s+/g, ""), "base64")], { type: match[1] || "image/png" });
}

function safeFileName(value: string) {
    const name = String(value || "reference.png")
        .replace(/[\\/:*?\"<>|]+/g, "-")
        .trim();
    return name || "reference.png";
}

function safeProviderParameters(value: Record<string, unknown> | undefined, blocked: string[]) {
    const blockedKeys = new Set(blocked.map((key) => key.toLowerCase()));
    return Object.fromEntries(Object.entries(value || {}).filter(([key]) => !blockedKeys.has(key.toLowerCase())));
}

function isFormValue(value: unknown) {
    return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

function normalizeQuality(value: string) {
    const quality = value.trim().toLowerCase();
    const aliases: Record<string, string> = { "1k": "low", "2k": "medium", "4k": "high" };
    const normalized = aliases[quality] || quality;
    return ["low", "medium", "high", "standard", "hd"].includes(normalized) ? normalized : undefined;
}

function normalizeBackground(value: string | undefined) {
    return value?.trim().toLowerCase() === "transparent";
}

function resolveImageSize(value: string, quality?: string) {
    const size = value.trim();
    if (!size || size.toLowerCase() === "auto") return undefined;
    if (/^\d+x\d+$/i.test(size)) return size;
    const ratio = size.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
    if (!ratio) return undefined;
    const widthRatio = Number(ratio[1]);
    const heightRatio = Number(ratio[2]);
    if (!Number.isFinite(widthRatio) || !Number.isFinite(heightRatio) || widthRatio <= 0 || heightRatio <= 0) return undefined;
    const qualityToPixels: Record<string, number> = { low: 1024, standard: 1024, medium: 1536, hd: 2048, high: 2048 };
    const shortSide = qualityToPixels[normalizeQuality(quality || "") || ""] || 1024;
    const ratioValue = Math.max(widthRatio, heightRatio) / Math.min(widthRatio, heightRatio);
    const longSide = Math.min(3840, Math.round((shortSide * ratioValue) / 16) * 16);
    const short = Math.round(longSide / ratioValue / 16) * 16;
    return widthRatio >= heightRatio ? `${longSide}x${short}` : `${short}x${longSide}`;
}
