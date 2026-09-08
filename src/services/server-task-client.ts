import { formatServerTaskError, type ModelAdapter, type ModelAdapterInput, type ModelAdapterResult, type ServerTaskRecord, type ServerTaskSubmission } from "@denim-studio/core";

import { SERVER_API_BASE_URL } from "@/constant/runtime-config";
import { imageToDataUrl } from "@/services/image-storage";

export class ServerTaskClientError extends Error {
    readonly status?: number;
    readonly detail?: unknown;

    constructor(message: string, options: { status?: number; detail?: unknown } = {}) {
        super(message);
        this.name = "ServerTaskClientError";
        this.status = options.status;
        this.detail = options.detail;
    }
}

export type ServerTaskAdapterOptions = {
    taskId: string;
    providerId?: string;
    pollIntervalMs?: number;
};

/**
 * Browser client for the durable server queue. It intentionally contains no
 * provider URL or credential knowledge: the server Gateway owns both.
 */
export function createServerTaskAdapter(options: ServerTaskAdapterOptions): ModelAdapter {
    return {
        id: "server-task",
        run: async (input) => {
            const task = await submitServerTask(
                {
                    taskId: options.taskId,
                    providerId: options.providerId,
                    prompt: input.prompt,
                    // The renderer has already assembled the workflow prompt. The
                    // server still validates the task recipe but must not append it
                    // a second time.
                    promptMode: "direct",
                    references: await serializeReferences(input),
                    count: input.count,
                    size: input.size,
                    quality: input.quality,
                    background: input.background,
                    requestMode: input.requestMode,
                    providerParameters: input.providerParameters,
                },
                input.signal,
            );
            return waitForServerTask(task.id, input, options.pollIntervalMs);
        },
        // The server workflow executor owns retry policy. Retrying here would
        // create duplicate durable tasks after a transient browser disconnect.
        isRetryableError: () => false,
    };
}

export async function submitServerTask(submission: ServerTaskSubmission, signal?: AbortSignal) {
    return requestJson<{ task: ServerTaskRecord }>("/tasks", { method: "POST", body: JSON.stringify(submission), signal }).then((payload) => payload.task);
}

export async function getServerTask(id: string, signal?: AbortSignal) {
    return requestJson<{ task: ServerTaskRecord }>(`/tasks/${encodeURIComponent(id)}`, { signal }).then((payload) => payload.task);
}

export async function cancelServerTask(id: string) {
    return requestJson<{ task: ServerTaskRecord }>(`/tasks/${encodeURIComponent(id)}/cancel`, { method: "POST" }).then((payload) => payload.task);
}

export async function retryServerTask(id: string) {
    return requestJson<{ task: ServerTaskRecord }>(`/tasks/${encodeURIComponent(id)}/retry`, { method: "POST" }).then((payload) => payload.task);
}

export async function deleteServerTask(id: string) {
    return requestJson<{ task: ServerTaskRecord }>(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" }).then((payload) => payload.task);
}

export function serverMediaUrl(value: string) {
    if (!value || /^data:/i.test(value) || /^https?:\/\//i.test(value) || /^blob:/i.test(value)) return value;
    return new URL(value, serverOrigin()).toString();
}

async function serializeReferences(input: ModelAdapterInput) {
    return Promise.all(
        input.references.map(async (reference) => ({
            ...reference,
            dataUrl: await imageToDataUrl(reference),
        })),
    );
}

async function waitForServerTask(id: string, input: ModelAdapterInput, pollIntervalMs = 900): Promise<ModelAdapterResult> {
    const startedAt = Date.now();
    let abortSent = false;
    const onAbort = () => {
        abortSent = true;
        void cancelServerTask(id).catch(() => undefined);
    };
    input.signal?.addEventListener("abort", onAbort, { once: true });
    try {
        for (;;) {
            if (input.signal?.aborted) throw new DOMException("请求已取消", "AbortError");
            const task = await getServerTask(id, input.signal);
            input.onStatus?.({ taskId: task.id, state: task.progress.message || task.status, elapsedMs: Date.now() - startedAt });
            if (task.status === "succeeded") {
                if (!task.result?.images.length) throw new ServerTaskClientError("服务器任务完成但没有返回图片");
                return {
                    images: task.result.images.map((image) => ({ ...image, dataUrl: serverMediaUrl(image.dataUrl) })),
                    requestId: task.id,
                };
            }
            if (task.status === "failed") throw new ServerTaskClientError(formatServerTaskError(task.error) || "服务器任务失败", { detail: task.error });
            if (task.status === "canceled") throw new DOMException("请求已取消", "AbortError");
            await wait(Math.max(300, Math.min(5000, pollIntervalMs)), input.signal);
        }
    } finally {
        input.signal?.removeEventListener("abort", onAbort);
        if (abortSent) void cancelServerTask(id).catch(() => undefined);
    }
}

async function requestJson<T>(path: string, init: RequestInit = {}) {
    const endpoint = apiUrl(path);
    let response: Response;
    try {
        response = await fetch(endpoint, {
            ...init,
            headers: { "Content-Type": "application/json", ...(init.headers || {}) },
        });
    } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") throw error;
        throw new ServerTaskClientError(`无法连接服务器任务服务：${error instanceof Error ? error.message : String(error)}`);
    }
    const payload = await readJson(response);
    if (!response.ok) {
        const detail = payload && typeof payload === "object" ? (payload as { error?: { message?: unknown } }).error : undefined;
        const message = detail && typeof detail === "object" && typeof (detail as { message?: unknown }).message === "string" ? String((detail as { message: string }).message) : `服务器请求失败（${response.status}）`;
        throw new ServerTaskClientError(message, { status: response.status, detail: payload });
    }
    return payload as T;
}

async function readJson(response: Response) {
    const text = await response.text();
    if (!text) return {};
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return { error: { message: text.slice(0, 1000) } };
    }
}

function apiUrl(path: string) {
    const base = SERVER_API_BASE_URL;
    if (/^https?:\/\//i.test(base)) return `${base.replace(/\/+$/, "")}${path}`;
    return `${base.replace(/\/+$/, "")}${path}`;
}

function serverOrigin() {
    if (/^https?:\/\//i.test(SERVER_API_BASE_URL)) return SERVER_API_BASE_URL;
    return window.location.origin;
}

function wait(ms: number, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        const timer = globalThis.setTimeout(resolve, ms);
        const onAbort = () => {
            globalThis.clearTimeout(timer);
            reject(new DOMException("请求已取消", "AbortError"));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        if (signal?.aborted) onAbort();
    });
}
