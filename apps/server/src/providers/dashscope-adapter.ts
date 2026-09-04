import { randomUUID } from "node:crypto";

import { getDashScopeModelCapabilities, normalizeModelName, type ModelAdapter, type ModelAdapterInput, type ModelAdapterResult } from "@denim-studio/core";

import type { DashScopeServerProviderConfig } from "../config.js";
import { asRecord, collectStringValues, firstString, isAbortError, isProviderRetryableError, normalizeProviderTransportError, providerErrorFromPayload, readProviderPayload } from "../provider-error.js";

const PROVIDER_NAME = "DashScope";
const SYNC_PATH = "/services/aigc/multimodal-generation/generation";
const ASYNC_PATH = "/services/aigc/image-generation/generation";
const TASK_PATH = "/tasks";
const POLL_INTERVAL_MS = 1500;
const MAX_POLL_INTERVAL_MS = 10000;
const TASK_TIMEOUT_MS = 15 * 60 * 1000;

/** Native DashScope HTTP Adapter for the server runtime. */
export function createDashScopeAdapter(config: DashScopeServerProviderConfig): ModelAdapter {
    const capabilities = getDashScopeModelCapabilities(config.imageModel);
    return {
        id: `dashscope:${config.imageModel}`,
        capabilities: {
            operations: capabilities.operations.filter((operation): operation is "generate" | "edit" => operation === "generate" || operation === "edit"),
            ...(capabilities.maxReferences === undefined ? {} : { maxReferences: capabilities.maxReferences }),
            ...(capabilities.maxOutputs === undefined ? {} : { maxOutputs: capabilities.maxOutputs }),
            ...(capabilities.maxSequentialOutputs === undefined ? {} : { maxSequentialOutputs: capabilities.maxSequentialOutputs }),
        },
        validate: (input) => {
            if (capabilities.kind === "vision") return "当前选择的是视觉理解模型，请在服务器设置中选择生图模型";
            if (!capabilities.operations.includes(input.operation)) return `当前模型不支持${input.operation === "edit" ? "参考图编辑" : "文生图"}`;
            if (capabilities.maxReferences !== undefined && input.references.length > capabilities.maxReferences) return `当前模型最多支持 ${capabilities.maxReferences} 张参考图`;
            return undefined;
        },
        run: (input) => requestDashScopeImage(config, input),
        isRetryableError: isProviderRetryableError,
    };
}

async function requestDashScopeImage(config: DashScopeServerProviderConfig, input: ModelAdapterInput): Promise<ModelAdapterResult> {
    const requestMode = input.requestMode || "sync";
    const body = {
        model: config.imageModel,
        input: {
            messages: [
                {
                    role: "user",
                    content: [...input.references.map((reference) => ({ image: reference.dataUrl })), { text: input.prompt }],
                },
            ],
        },
        parameters: buildParameters(config.imageModel, input),
    };
    const startedAt = Date.now();
    input.onStatus?.({ state: requestMode === "async" ? "正在创建异步任务" : "正在调用模型", elapsedMs: 0 });
    let payload: unknown;
    let mode = requestMode;
    try {
        payload = await postPayload(config, mode === "async" ? ASYNC_PATH : SYNC_PATH, body, mode === "async", input.signal);
    } catch (error) {
        if (mode !== "sync" || !canFallbackToAsync(error)) throw error;
        mode = "async";
        input.onStatus?.({ state: "模型切换为异步任务", elapsedMs: Date.now() - startedAt });
        payload = await postPayload(config, ASYNC_PATH, body, true, input.signal);
    }
    assertDashScopeSuccess(payload);
    const taskId = readTaskId(payload);
    if (mode === "async" || taskId) {
        if (!taskId) throw providerErrorFromPayload(PROVIDER_NAME, payload, { fallback: "DashScope 未返回任务标识" });
        return waitForTask(config, taskId, input, startedAt);
    }
    return { images: parseImages(payload), requestId: readRequestId(payload), usage: readUsage(payload) };
}

async function waitForTask(config: DashScopeServerProviderConfig, taskId: string, input: ModelAdapterInput, startedAt: number): Promise<ModelAdapterResult> {
    const deadline = startedAt + TASK_TIMEOUT_MS;
    let delay = POLL_INTERVAL_MS;
    while (Date.now() < deadline) {
        if (input.signal?.aborted) {
            await cancelTask(config, taskId);
            throw new DOMException("请求已取消", "AbortError");
        }
        const payload = await getPayload(config, `${TASK_PATH}/${encodeURIComponent(taskId)}`, input.signal);
        assertDashScopeSuccess(payload);
        const state = readTaskState(payload);
        input.onStatus?.({ taskId, state, elapsedMs: Date.now() - startedAt });
        if (state === "SUCCEEDED") return { images: parseImages(payload), requestId: readRequestId(payload), usage: readUsage(payload) };
        if (state === "FAILED" || state === "CANCELED" || state === "UNKNOWN") {
            throw providerErrorFromPayload(PROVIDER_NAME, payload, { fallback: state === "CANCELED" ? "DashScope 任务已取消" : "DashScope 任务失败" });
        }
        try {
            await wait(Math.min(delay, Math.max(0, deadline - Date.now())), input.signal);
        } catch (error) {
            if (isAbortError(error)) await cancelTask(config, taskId);
            throw error;
        }
        delay = Math.min(MAX_POLL_INTERVAL_MS, Math.round(delay * 1.35));
    }
    await cancelTask(config, taskId);
    throw providerErrorFromPayload(PROVIDER_NAME, { code: "TASK_TIMEOUT" }, { fallback: "DashScope 异步任务等待超时" });
}

async function cancelTask(config: DashScopeServerProviderConfig, taskId: string) {
    try {
        await postPayload(config, `${TASK_PATH}/${encodeURIComponent(taskId)}/cancel`, {}, false, undefined);
    } catch {
        // Cancellation is best effort. The local task remains canceled even
        // when a provider has already moved to an irreversible state.
    }
}

async function postPayload(config: DashScopeServerProviderConfig, path: string, body: unknown, asyncRequest: boolean, signal?: AbortSignal) {
    return requestPayload(config, path, {
        method: "POST",
        headers: { ...headers(config), ...(asyncRequest ? { "X-DashScope-Async": "enable" } : {}) },
        body: JSON.stringify(body),
        signal,
    });
}

async function getPayload(config: DashScopeServerProviderConfig, path: string, signal?: AbortSignal) {
    return requestPayload(config, path, { method: "GET", headers: headers(config), signal });
}

async function requestPayload(config: DashScopeServerProviderConfig, path: string, init: RequestInit) {
    const endpoint = dashScopeUrl(config.baseUrl, path);
    try {
        const response = await fetch(endpoint, init);
        const payload = await readProviderPayload(response);
        if (!response.ok) throw providerErrorFromPayload(PROVIDER_NAME, payload, { status: response.status, endpoint });
        return payload;
    } catch (error) {
        throw normalizeProviderTransportError(PROVIDER_NAME, endpoint, error);
    }
}

function headers(config: DashScopeServerProviderConfig) {
    return { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" };
}

function dashScopeUrl(baseUrl: string, path: string) {
    const normalized = baseUrl.trim().replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(normalized)) throw new Error("DashScope Base URL 必须使用 HTTP 或 HTTPS");
    const lower = normalized.toLowerCase();
    const apiBase = lower.endsWith("/api/v1") ? normalized : lower.endsWith("/api") ? `${normalized}/v1` : `${normalized}/api/v1`;
    return `${apiBase}${path.startsWith("/") ? path : `/${path}`}`;
}

function buildParameters(model: string, input: ModelAdapterInput) {
    const capabilities = getDashScopeModelCapabilities(model);
    const custom = input.providerParameters || {};
    const { n: _n, size: _size, ...rest } = custom;
    const requestedSize = typeof custom.size === "string" ? custom.size : input.size;
    return {
        ...(capabilities.defaults || {}),
        ...rest,
        n: input.count,
        ...(resolveDashScopeSize(model, requestedSize, input.quality, input.operation, custom.enable_sequential === true) ? { size: resolveDashScopeSize(model, requestedSize, input.quality, input.operation, custom.enable_sequential === true) } : {}),
    };
}

function resolveDashScopeSize(model: string, value: string, quality: string | undefined, operation: "generate" | "edit", sequential: boolean) {
    const requested = value.trim();
    if (!requested || requested.toLowerCase() === "auto") return undefined;
    if (/^[124]k$/i.test(requested)) {
        if (/^4k$/i.test(requested) && (operation === "edit" || sequential) && normalizeModelName(model) === "wan2.7-image-pro") return "2K";
        return requested.toUpperCase();
    }
    if (/^\d+\*\d+$/.test(requested)) return requested;
    const ratio = requested.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
    if (!ratio) return undefined;
    const width = Number(ratio[1]);
    const height = Number(ratio[2]);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return undefined;
    const longSide = quality?.trim().toLowerCase() === "low" ? 1024 : 2048;
    const longRatio = Math.max(width, height) / Math.min(width, height);
    const shortSide = Math.max(512, Math.round(longSide / longRatio / 16) * 16);
    return width >= height ? `${longSide}*${shortSide}` : `${shortSide}*${longSide}`;
}

function assertDashScopeSuccess(payload: unknown) {
    const record = asRecord(payload);
    const code = record?.code === undefined || record?.code === null ? undefined : String(record.code);
    if ((code && code !== "0") || record?.error || record?.success === false) throw providerErrorFromPayload(PROVIDER_NAME, payload);
}

function parseImages(payload: unknown) {
    const record = asRecord(payload);
    const output = record?.output;
    const sources = Array.from(new Set(collectStringValues(output).filter((value) => /^https?:\/\//i.test(value) || /^data:image\//i.test(value))));
    if (!sources.length) throw providerErrorFromPayload(PROVIDER_NAME, payload, { fallback: "DashScope 没有返回图片" });
    return sources.map((dataUrl) => ({ id: randomUUID(), dataUrl }));
}

function readTaskId(payload: unknown) {
    const record = asRecord(payload);
    const output = asRecord(record?.output);
    return firstString(output?.task_id, output?.taskId, record?.task_id);
}

function readTaskState(payload: unknown) {
    const record = asRecord(payload);
    const output = asRecord(record?.output);
    const value = firstString(output?.task_status, output?.taskState, output?.status, record?.task_status, record?.status);
    if (value) return value.toUpperCase().replace("CANCELLED", "CANCELED");
    return collectStringValues(output).some((item) => /^https?:\/\//i.test(item) || /^data:image\//i.test(item)) ? "SUCCEEDED" : "RUNNING";
}

function readRequestId(payload: unknown) {
    const record = asRecord(payload);
    const output = asRecord(record?.output);
    return firstString(record?.request_id, output?.request_id);
}

function readUsage(payload: unknown) {
    const record = asRecord(payload);
    return asRecord(record?.usage);
}

function canFallbackToAsync(error: unknown) {
    return error instanceof Error && /async|异步|unsupported|not support|request mode/i.test(error.message);
}

function wait(ms: number, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        const timer = globalThis.setTimeout(resolve, Math.max(0, ms));
        const onAbort = () => {
            globalThis.clearTimeout(timer);
            reject(new DOMException("请求已取消", "AbortError"));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        if (signal?.aborted) onAbort();
    });
}
