import axios from "axios";

import type { AiTextMessage } from "./image";
import { imageToDataUrl } from "@/services/image-storage";
import type { ReferenceImage } from "@/types/image";
import { nanoid } from "nanoid";
import { getDashScopeModelCapabilities, normalizeModelName, registerDashScopeModelDescriptors, type DashScopeModelDescriptor, type DashScopeRequestMode } from "./dashscope-capabilities";

const DEFAULT_BASE_URL = "https://dashscope.aliyuncs.com/api/v1";
const GENERATION_PATH = "/services/aigc/multimodal-generation/generation";
const ASYNC_GENERATION_PATH = "/services/aigc/image-generation/generation";
const MODELS_PATH = "/models";
const TASK_PATH = "/tasks";
const DEFAULT_HTTP_TIMEOUT_MS = 300000;
const DEFAULT_ASYNC_TIMEOUT_MS = 900000;
const DEFAULT_POLL_INTERVAL_MS = 1500;
const MAX_POLL_INTERVAL_MS = 10000;

type DashScopeContent = { text?: string; image?: string };

export type DashScopeConfig = {
    baseUrl: string;
    apiKey: string;
    channelId?: string;
    model: string;
    count: string;
    quality: string;
    size: string;
    background: string;
    /** Setup-only: lets model discovery use an uncommitted draft credential. */
    allowStagedCredential?: boolean;
};

export type DashScopeRequestOptions = {
    signal?: AbortSignal;
    mode?: DashScopeRequestMode;
    /** Total time allowed for an asynchronous task, including polling. */
    timeoutMs?: number;
    pollIntervalMs?: number;
    /** Allows a model-specific option without changing the shared UI contract. */
    providerParameters?: Record<string, unknown>;
    onStatus?: (status: { taskId?: string; state: string; elapsedMs: number }) => void;
};

export type DashScopeImage = { id: string; dataUrl: string };

export type DashScopeImageResult = {
    images: DashScopeImage[];
    requestId?: string;
    usage?: Record<string, unknown>;
};

export class DashScopeError extends Error {
    readonly status?: number;
    readonly code?: string;
    readonly requestId?: string;
    readonly payload?: unknown;
    readonly retryable: boolean;

    constructor(message: string, options: { status?: number; code?: string; requestId?: string; payload?: unknown; retryable?: boolean } = {}) {
        super(message);
        this.name = "DashScopeError";
        this.status = options.status;
        this.code = options.code;
        this.requestId = options.requestId;
        this.payload = options.payload;
        this.retryable = options.retryable ?? (isRetryableStatus(options.status) || isRetryableCode(options.code));
    }
}

export function isDashScopeRetryableError(error: unknown) {
    return error instanceof DashScopeError ? error.retryable : false;
}

export async function requestDashScopeImage(config: DashScopeConfig, prompt: string, references: ReferenceImage[], options?: DashScopeRequestOptions) {
    return (await requestDashScopeImageDetailed(config, prompt, references, options)).images;
}

export async function requestDashScopeImageDetailed(config: DashScopeConfig, prompt: string, references: ReferenceImage[], options: DashScopeRequestOptions = {}): Promise<DashScopeImageResult> {
    if (!config.apiKey.trim() && !canUseNativeDashScope(config)) throw new DashScopeError("请先配置 DashScope API Key", { code: "AUTH_REQUIRED", retryable: false });
    assertDashScopeBrowserTransport(config);
    const model = normalizeModelName(config.model);
    const capabilities = getDashScopeModelCapabilities(model);
    if (capabilities.kind === "vision") throw new DashScopeError("当前模型是视觉理解模型，不能用于图片生成", { code: "MODEL_CAPABILITY_MISMATCH" });

    const operation = references.length ? "edit" : "generate";
    if (!capabilities.operations.includes(operation)) {
        throw new DashScopeError(`当前模型不支持${operation === "edit" ? "参考图编辑" : "文生图"}`, { code: "UNSUPPORTED_OPERATION" });
    }
    if (capabilities.maxReferences !== undefined && references.length > capabilities.maxReferences) {
        throw new DashScopeError(`当前模型最多支持 ${capabilities.maxReferences} 张参考图`, { code: "REFERENCE_LIMIT" });
    }

    const content: DashScopeContent[] = [...(await Promise.all(references.map(async (reference) => ({ image: await imageToDataUrl(reference) })))), { text: prompt }];
    const requestedCount = clamp(Number(config.count), 1, 15);
    const imageSet = options.providerParameters?.enable_sequential === true;
    const count = Math.min(requestedCount, imageSet ? (capabilities.maxSequentialOutputs ?? capabilities.maxOutputs ?? 6) : (capabilities.maxOutputs ?? 6));
    const parameters = buildImageParameters(config, capabilities.defaults, operation, count, options.providerParameters);
    let mode = options.mode || "sync";
    if (!capabilities.requestModes.includes(mode)) throw new DashScopeError(`当前模型不支持${mode === "async" ? "异步" : "同步"}调用`, { code: "UNSUPPORTED_REQUEST_MODE" });

    const body = {
        model,
        input: { messages: [{ role: "user", content }] },
        parameters,
    };
    const startedAt = Date.now();
    let initial: DashScopePayload;
    try {
        const requestPath = mode === "async" ? ASYNC_GENERATION_PATH : GENERATION_PATH;
        initial = await postJson<DashScopePayload>(dashScopeUrl(config.baseUrl, requestPath), body, dashScopeHeaders(config.apiKey, mode === "async"), options.signal, nativeRequest(config, requestPath, mode === "async"));
    } catch (error) {
        // Some newly released image models are asynchronous-only. Fall back
        // once when the provider explicitly rejects a synchronous request.
        if (mode !== "sync" || !supportsAsyncFallback(error) || !capabilities.requestModes.includes("async")) throw error;
        mode = "async";
        initial = await postJson<DashScopePayload>(dashScopeUrl(config.baseUrl, ASYNC_GENERATION_PATH), body, dashScopeHeaders(config.apiKey, true), options.signal, nativeRequest(config, ASYNC_GENERATION_PATH, true));
    }
    if (mode === "async") {
        const taskId = readTaskId(initial);
        if (taskId) {
            options.onStatus?.({ taskId, state: "PENDING", elapsedMs: Date.now() - startedAt });
            return waitForDashScopeImageTask(config, taskId, options, startedAt);
        }
    }

    return {
        images: await parseDashScopeImages(initial),
        requestId: readRequestId(initial),
        usage: readUsage(initial),
    };
}

export async function requestDashScopeVision(
    config: Pick<DashScopeConfig, "baseUrl" | "apiKey" | "model" | "channelId"> & { systemPrompt?: string },
    messages: AiTextMessage[],
    options: Pick<DashScopeRequestOptions, "signal" | "providerParameters"> = {},
) {
    if (!config.apiKey.trim() && !canUseNativeDashScope(config)) throw new DashScopeError("请先配置 DashScope API Key", { code: "AUTH_REQUIRED", retryable: false });
    assertDashScopeBrowserTransport(config);
    const model = normalizeModelName(config.model);
    const capabilities = getDashScopeModelCapabilities(model);
    if (capabilities.kind === "image") throw new DashScopeError("当前模型是图片生成模型，不能用于视觉理解", { code: "MODEL_CAPABILITY_MISMATCH" });

    const content = await toDashScopeContent(messages, config.systemPrompt);
    const parameters = { result_format: "message", ...(options.providerParameters || {}) };
    const payload = await postJson<DashScopePayload>(
        dashScopeUrl(config.baseUrl, GENERATION_PATH),
        { model, input: { messages: [{ role: "user", content }] }, parameters },
        dashScopeHeaders(config.apiKey),
        options.signal,
        nativeRequest(config, GENERATION_PATH),
    );
    const text = parseDashScopeText(payload);
    if (!text) throw new DashScopeError("模型没有返回分析结果", { code: "EMPTY_OUTPUT", requestId: readRequestId(payload) });
    return text;
}

export async function fetchDashScopeImageModels(config: Pick<DashScopeConfig, "baseUrl" | "apiKey" | "channelId" | "allowStagedCredential">) {
    const descriptors = await fetchDashScopeModelDescriptors(config, "IG");
    return descriptors.map((descriptor) => descriptor.model).filter(Boolean);
}

export async function fetchDashScopeModels(config: Pick<DashScopeConfig, "baseUrl" | "apiKey" | "channelId" | "allowStagedCredential">) {
    const results = await Promise.allSettled([fetchDashScopeModelDescriptors(config, "IG"), fetchDashScopeModelDescriptors(config, "VU")]);
    const descriptors = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
    if (!descriptors.length) {
        const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
        throw failure?.reason instanceof Error ? failure.reason : new DashScopeError("没有找到可用的 DashScope 模型", { code: "MODEL_CATALOG_EMPTY" });
    }
    return Array.from(new Set(descriptors.map((descriptor) => descriptor.model).filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

export async function fetchDashScopeModelDescriptors(config: Pick<DashScopeConfig, "baseUrl" | "apiKey" | "channelId" | "allowStagedCredential">, capability?: "IG" | "VU") {
    if (!config.apiKey.trim() && !canUseNativeDashScope(config)) throw new DashScopeError("请先配置 DashScope API Key", { code: "AUTH_REQUIRED", retryable: false });
    assertDashScopeBrowserTransport(config);
    const pageSize = 100;
    const maxPages = 10;
    const descriptors: DashScopeModelDescriptor[] = [];
    let page = 1;
    let total = Number.POSITIVE_INFINITY;
    while (page <= maxPages && descriptors.length < total) {
        const query = new URLSearchParams({ page_no: String(page), page_size: String(pageSize), supports: "inference" });
        if (capability) query.set("capabilities", capability);
        const path = `${MODELS_PATH}?${query.toString()}`;
        const payload = await getJson<DashScopePayload>(dashScopeUrl(config.baseUrl, path), dashScopeHeaders(config.apiKey), undefined, nativeRequest(config, path));
        assertPayloadSuccess(payload);
        const output = asRecord(payload.output);
        const pageModels = Array.isArray(output?.models) ? output.models.filter(isDashScopeModelDescriptor) : [];
        descriptors.push(...pageModels);
        total = typeof output?.total === "number" ? output.total : descriptors.length;
        if (!pageModels.length || pageModels.length < pageSize) break;
        page += 1;
    }
    registerDashScopeModelDescriptors(descriptors);
    return descriptors;
}

export { DASHSCOPE_IMAGE_MODELS, DASHSCOPE_VISION_MODELS } from "./dashscope-capabilities";

function buildImageParameters(config: DashScopeConfig, defaults: Record<string, unknown> | undefined, operation: "generate" | "edit", count: number, providerParameters?: Record<string, unknown>) {
    const custom = providerParameters || {};
    const { n: _n, size: _size, ...safeCustom } = custom;
    const resolvedSize = resolveDashScopeSize(config.model, config.size, config.quality, operation, custom.size, custom.enable_sequential === true);
    return {
        ...(defaults || {}),
        ...safeCustom,
        n: count,
        ...(resolvedSize ? { size: resolvedSize } : {}),
    };
}

function resolveDashScopeSize(model: string, size: string, quality: string, operation: "generate" | "edit", override: unknown, imageSet: boolean) {
    const requested = typeof override === "string" && override.trim() ? override.trim() : size;
    const normalized = requested.trim().toLowerCase();
    if (normalized === "auto" || !normalized) return undefined;
    if (normalized === "1k" || normalized === "2k" || normalized === "4k") {
        // Wan 2.7 Pro only accepts 4K for text-to-image; editing and image sets top out at 2K.
        if (normalized === "4k" && (operation === "edit" || imageSet) && normalizeModelName(model) === "wan2.7-image-pro") return "2K";
        return normalized.toUpperCase();
    }
    if (/^\d+\*\d+$/.test(requested.trim())) return requested.trim();
    const ratio = requested.trim().match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
    if (!ratio) return undefined;
    const ratioWidth = Number(ratio[1]);
    const ratioHeight = Number(ratio[2]);
    const longSide = quality.toLowerCase() === "low" ? 1024 : 2048;
    const longRatio = Math.max(ratioWidth, ratioHeight) / Math.min(ratioWidth, ratioHeight);
    const shortSide = Math.max(512, Math.round(longSide / longRatio / 16) * 16);
    return ratioWidth >= ratioHeight ? `${longSide}*${shortSide}` : `${shortSide}*${longSide}`;
}

async function waitForDashScopeImageTask(config: DashScopeConfig, taskId: string, options: DashScopeRequestOptions, startedAt: number): Promise<DashScopeImageResult> {
    const timeoutMs = clamp(options.timeoutMs ?? DEFAULT_ASYNC_TIMEOUT_MS, 1000, 3600000);
    const deadline = startedAt + timeoutMs;
    let delayMs = clamp(options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS, 250, MAX_POLL_INTERVAL_MS);

    while (Date.now() < deadline) {
        if (options.signal?.aborted) {
            await cancelDashScopeImageTask(config, taskId);
            throw new DashScopeError("请求已取消", { code: "REQUEST_CANCELED", retryable: false });
        }
        const taskPath = `${TASK_PATH}/${encodeURIComponent(taskId)}`;
        let payload: DashScopePayload;
        try {
            payload = await getJson<DashScopePayload>(dashScopeUrl(config.baseUrl, taskPath), dashScopeHeaders(config.apiKey), options.signal, nativeRequest(config, taskPath));
        } catch (error) {
            if (isCanceledError(error)) await cancelDashScopeImageTask(config, taskId);
            throw error;
        }
        assertPayloadSuccess(payload);
        const state = readTaskState(payload);
        options.onStatus?.({ taskId, state, elapsedMs: Date.now() - startedAt });
        if (state === "SUCCEEDED") {
            return { images: await parseDashScopeImages(payload), requestId: readRequestId(payload), usage: readUsage(payload) };
        }
        if (state === "FAILED" || state === "CANCELED" || state === "UNKNOWN") throw errorFromTask(payload, state);
        try {
            await wait(delayMs, options.signal, Math.min(deadline - Date.now(), delayMs));
        } catch (error) {
            if (isCanceledError(error)) await cancelDashScopeImageTask(config, taskId);
            throw error;
        }
        delayMs = Math.min(MAX_POLL_INTERVAL_MS, Math.round(delayMs * 1.35));
    }
    await cancelDashScopeImageTask(config, taskId);
    throw new DashScopeError("DashScope 异步任务等待超时", { code: "TASK_TIMEOUT", retryable: true });
}

async function cancelDashScopeImageTask(config: DashScopeConfig, taskId: string) {
    const path = `${TASK_PATH}/${encodeURIComponent(taskId)}/cancel`;
    try {
        await postJson<unknown>(dashScopeUrl(config.baseUrl, path), {}, dashScopeHeaders(config.apiKey), undefined, nativeRequest(config, path));
    } catch {
        // Cancellation is best effort: DashScope only cancels tasks that are
        // still pending, while the local request must still finish as canceled.
    }
}

type NativeDashScopeRequest = { channelId: string; baseUrl: string; path: string; asyncRequest?: boolean; allowStagedCredential?: boolean };

async function postJson<T>(url: string, body: unknown, headers: Record<string, string>, signal?: AbortSignal, native?: NativeDashScopeRequest) {
    try {
        const nativeResponse = await requestNative<T>(native, "POST", body, signal);
        if (nativeResponse) {
            if (nativeResponse.status < 200 || nativeResponse.status >= 300) throw errorFromPayload(nativeResponse.status, nativeResponse.data);
            return nativeResponse.data;
        }
        const response = await axios.post<T>(url, body, { headers, signal, timeout: DEFAULT_HTTP_TIMEOUT_MS, validateStatus: () => true });
        if (response.status < 200 || response.status >= 300) throw errorFromPayload(response.status, response.data);
        return response.data;
    } catch (error) {
        throw normalizeDashScopeError(error);
    }
}

async function getJson<T>(url: string, headers: Record<string, string>, signal?: AbortSignal, native?: NativeDashScopeRequest) {
    try {
        const nativeResponse = await requestNative<T>(native, "GET", undefined, signal);
        if (nativeResponse) {
            if (nativeResponse.status < 200 || nativeResponse.status >= 300) throw errorFromPayload(nativeResponse.status, nativeResponse.data);
            return nativeResponse.data;
        }
        const response = await axios.get<T>(url, { headers, signal, timeout: DEFAULT_HTTP_TIMEOUT_MS, validateStatus: () => true });
        if (response.status < 200 || response.status >= 300) throw errorFromPayload(response.status, response.data);
        return response.data;
    } catch (error) {
        throw normalizeDashScopeError(error);
    }
}

async function requestNative<T>(native: NativeDashScopeRequest | undefined, method: "GET" | "POST", body: unknown, signal?: AbortSignal): Promise<{ status: number; data: T } | null> {
    if (!native || typeof window === "undefined" || !window.denimNative?.dashscopeRequest) return null;
    if (signal?.aborted) throw new DashScopeError("请求已取消", { code: "REQUEST_CANCELED", retryable: false });
    const requestId = nanoid();
    const onAbort = () => {
        void window.denimNative?.dashscopeCancel(requestId);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
        const response = await window.denimNative.dashscopeRequest({ requestId, channelId: native.channelId, baseUrl: native.baseUrl, path: native.path, method, body, asyncRequest: native.asyncRequest, allowStagedCredential: native.allowStagedCredential, timeoutMs: DEFAULT_HTTP_TIMEOUT_MS });
        if (signal?.aborted) throw new DashScopeError("请求已取消", { code: "REQUEST_CANCELED", retryable: false });
        return { status: response.status, data: response.data as T };
    } finally {
        signal?.removeEventListener("abort", onAbort);
    }
}

function normalizeDashScopeError(error: unknown): DashScopeError {
    if (error instanceof DashScopeError) return error;
    if (axios.isCancel(error) || (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError")) return new DashScopeError("请求已取消", { code: "REQUEST_CANCELED", retryable: false });
    if (axios.isAxiosError(error)) {
        const normalized = errorFromPayload(error.response?.status, error.response?.data, error.message);
        if (!error.response && !error.code?.toLowerCase().includes("abort")) {
            const message = error.code === "ERR_NETWORK" ? "浏览器无法读取 DashScope 响应（可能是 CORS 或代理限制）" : normalized.message;
            return new DashScopeError(message, { code: error.code || "NETWORK_ERROR", retryable: true });
        }
        return normalized;
    }
    const metadata = (error && typeof error === "object" ? error : {}) as {
        status?: unknown;
        code?: unknown;
        requestId?: unknown;
        payload?: unknown;
    };
    const message = error instanceof Error ? error.message : "DashScope 请求失败";
    const networkFailure = /network|fetch failed|econn|etimedout|enotfound|网络请求失败|超时|timeout/i.test(message) || metadata.code === "NETWORK_ERROR" || metadata.code === "TIMEOUT";
    const options = {
        status: typeof metadata.status === "number" ? metadata.status : undefined,
        code: typeof metadata.code === "string" ? metadata.code : undefined,
        requestId: typeof metadata.requestId === "string" ? metadata.requestId : undefined,
        payload: metadata.payload,
    };
    if (/abort|cancel|取消/i.test(message)) return new DashScopeError("请求已取消", { code: "REQUEST_CANCELED", retryable: false });
    if (networkFailure || options.code || options.requestId || options.status !== undefined || options.payload !== undefined) {
        return new DashScopeError(message, {
            ...options,
            code: options.code || (networkFailure ? "NETWORK_ERROR" : "IPC_ERROR"),
            retryable: networkFailure || isRetryableStatus(options.status) || isRetryableCode(options.code),
        });
    }
    return new DashScopeError(message);
}

function supportsAsyncFallback(error: unknown) {
    if (!(error instanceof DashScopeError)) return false;
    return /synchronous.?calls?|sync.?call|async.?only|仅支持异步|不支持同步/i.test(`${error.code || ""} ${error.message}`);
}

function isCanceledError(error: unknown) {
    return error instanceof DashScopeError && error.code === "REQUEST_CANCELED";
}

function errorFromPayload(status: number | undefined, payload: unknown, fallback = "DashScope 请求失败") {
    const record = asRecord(payload);
    const nestedError = asRecord(record?.error);
    const code = firstCode(record?.code, nestedError?.code, record?.error_code);
    const message = firstString(record?.message, record?.msg, record?.error, nestedError?.message, record?.error_message) || fallback;
    const requestId = firstString(record?.request_id, nestedError?.request_id);
    return new DashScopeError(message, { status, code, requestId, payload });
}

function errorFromTask(payload: DashScopePayload, state: string) {
    const output = asRecord(payload.output);
    const fallback = state === "CANCELED" ? "DashScope 任务已取消" : state === "UNKNOWN" ? "DashScope 任务状态未知或已过期" : "DashScope 任务失败";
    const error = errorFromPayload(undefined, { ...payload, ...(output || {}) }, fallback);
    return new DashScopeError(error.message, { status: error.status, code: error.code || `TASK_${state}`, requestId: error.requestId, retryable: state !== "CANCELED" && state !== "UNKNOWN" && error.retryable });
}

async function parseDashScopeImages(payload: DashScopePayload): Promise<DashScopeImage[]> {
    assertPayloadSuccess(payload);
    const urls = collectValues(payload.output).filter((value) => /^https?:\/\//i.test(value) || value.startsWith("data:image/"));
    const unique = Array.from(new Set(urls));
    if (!unique.length) throw new DashScopeError("DashScope 没有返回图片", { code: "EMPTY_OUTPUT", requestId: readRequestId(payload) });
    return Promise.all(
        unique.map(async (dataUrl) => {
            try {
                return { id: nanoid(), dataUrl: await imageToDataUrl({ dataUrl }) };
            } catch {
                // Keep the temporary URL as a last resort; persistence can retry the download.
                return { id: nanoid(), dataUrl };
            }
        }),
    );
}

function parseDashScopeText(payload: DashScopePayload) {
    assertPayloadSuccess(payload);
    return collectText(payload.output).join("\n").trim();
}

function assertPayloadSuccess(payload: DashScopePayload) {
    const record = asRecord(payload);
    const code = firstCode(record?.code);
    if ((code && code !== "0") || record?.error || record?.success === false) throw errorFromPayload(undefined, payload);
}

function readTaskId(payload: DashScopePayload) {
    const output = asRecord(payload.output);
    return firstString(output?.task_id, output?.taskId, recordValue(payload, "task_id"));
}

function readTaskState(payload: DashScopePayload) {
    const output = asRecord(payload.output);
    const state = firstString(output?.task_status, output?.taskState, output?.status, recordValue(payload, "task_status"), recordValue(payload, "status"));
    if (state) return state.toUpperCase().replace("CANCELLED", "CANCELED");
    return collectValues(output).some((value) => /^https?:\/\//i.test(value) || value.startsWith("data:image/")) ? "SUCCEEDED" : "RUNNING";
}

function readRequestId(payload: DashScopePayload) {
    const output = asRecord(payload.output);
    return firstString(payload.request_id, output?.request_id);
}

function readUsage(payload: DashScopePayload) {
    return asRecord(payload.usage) as Record<string, unknown> | undefined;
}

function isDashScopeModelDescriptor(value: unknown): value is DashScopeModelDescriptor {
    return Boolean(asRecord(value) && typeof (value as Record<string, unknown>).model === "string");
}

async function toDashScopeContent(messages: AiTextMessage[], systemPrompt?: string) {
    const content: DashScopeContent[] = [];
    if (systemPrompt?.trim()) content.push({ text: systemPrompt.trim() });
    for (const message of messages) {
        if (typeof message.content === "string") {
            if (message.content.trim()) content.push({ text: message.content });
            continue;
        }
        for (const item of message.content) {
            if (item.type === "text") {
                if (item.text.trim()) content.push({ text: item.text });
            } else {
                content.push({ image: await imageToDataUrl({ dataUrl: item.image_url.url }) });
            }
        }
    }
    return content;
}

type DashScopePayload = {
    request_id?: string;
    output?: unknown;
    usage?: Record<string, unknown>;
    code?: string | number;
    message?: string;
    msg?: string;
    error?: unknown;
    success?: boolean;
    [key: string]: unknown;
};

function dashScopeUrl(baseUrl: string, path: string) {
    const normalized = baseUrl.trim().replace(/\/+$/, "");
    const lower = normalized.toLowerCase();
    const apiBase = normalized ? (lower.endsWith("/api/v1") ? normalized : lower.endsWith("/api") ? `${normalized}/v1` : `${normalized}/api/v1`) : DEFAULT_BASE_URL;
    return `${apiBase}${path}`;
}

function nativeRequest(config: Pick<DashScopeConfig, "baseUrl" | "channelId" | "allowStagedCredential">, path: string, asyncRequest = false): NativeDashScopeRequest | undefined {
    const channelId = config.channelId?.trim();
    if (!channelId || typeof window === "undefined" || !window.denimNative?.dashscopeRequest) return undefined;
    return { channelId, baseUrl: config.baseUrl, path, asyncRequest, allowStagedCredential: config.allowStagedCredential };
}

function canUseNativeDashScope(config: Pick<DashScopeConfig, "channelId">) {
    return Boolean(config.channelId?.trim() && typeof window !== "undefined" && window.denimNative?.dashscopeRequest);
}

function assertDashScopeBrowserTransport(config: Pick<DashScopeConfig, "baseUrl" | "channelId">) {
    if (canUseNativeDashScope(config) || typeof window === "undefined") return;
    let host = "";
    try {
        host = new URL(config.baseUrl).hostname.toLowerCase();
    } catch {
        return;
    }
    const isDashScopeHost = host === "dashscope.aliyuncs.com" || host === "dashscope-intl.aliyuncs.com" || host.endsWith(".maas.aliyuncs.com");
    if (isDashScopeHost) {
        throw new DashScopeError("浏览器预览不能直接读取 DashScope 模型目录，请使用 Electron 开发模式（npm run electron:dev）或服务器代理", {
            code: "BROWSER_RUNTIME_UNSUPPORTED",
            retryable: false,
        });
    }
}

function dashScopeHeaders(apiKey: string, asyncRequest = false) {
    return {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(asyncRequest ? { "X-DashScope-Async": "enable" } : {}),
    };
}

function collectValues(value: unknown): string[] {
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) return value.flatMap(collectValues);
    if (!value || typeof value !== "object") return [];
    return Object.values(value).flatMap(collectValues);
}

function collectText(value: unknown): string[] {
    if (!value) return [];
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) return value.flatMap(collectText);
    if (typeof value !== "object") return [];
    const record = value as Record<string, unknown>;
    if (typeof record.text === "string") return [record.text];
    return Object.values(record).flatMap(collectText);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function recordValue(value: unknown, key: string) {
    const record = asRecord(value);
    return record?.[key];
}

function firstString(...values: unknown[]) {
    return values.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim();
}

function firstCode(...values: unknown[]) {
    const value = values.find((item) => (typeof item === "string" && item.trim().length > 0) || (typeof item === "number" && Number.isFinite(item)));
    return value === undefined ? undefined : String(value).trim();
}

function isRetryableStatus(status?: number) {
    return status === 408 || status === 409 || status === 425 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function isRetryableCode(code?: string) {
    return Boolean(code && /(thrott|rate.?limit|too.?many|internal|timeout|temporar|service.?unavailable|overload|busy)/i.test(code));
}

function wait(ms: number, signal?: AbortSignal, effectiveMs = ms) {
    if (effectiveMs <= 0) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
        const timer = globalThis.setTimeout(
            () => {
                signal?.removeEventListener("abort", onAbort);
                resolve();
            },
            Math.max(0, effectiveMs),
        );
        const onAbort = () => {
            globalThis.clearTimeout(timer);
            reject(new DashScopeError("请求已取消", { code: "REQUEST_CANCELED", retryable: false }));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        if (signal?.aborted) onAbort();
    });
}

function clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, Math.floor(Math.abs(value) || min)));
}
