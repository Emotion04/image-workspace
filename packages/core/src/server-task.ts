import type { ModelErrorDetails, ModelImage } from "./model-adapter.js";
import type { ReferenceImage } from "./reference-image.js";
import type { WorkflowPromptMode } from "./workflow-executor.js";

export const DEFAULT_TEAM_WORKSPACE_ID = "team";

export type ServerTaskStatus = "queued" | "running" | "succeeded" | "failed" | "canceled";
export type ServerTaskPhase = "queued" | "validating" | "running" | "persisting" | "completed" | "failed" | "canceled";

export type ServerTaskProgress = {
    phase: ServerTaskPhase;
    message: string;
    attempt?: number;
    maxAttempts?: number;
    updatedAt: number;
};

export type ServerTaskSubmission = {
    workspaceId?: string;
    taskId: string;
    prompt?: string;
    promptMode?: WorkflowPromptMode;
    references: ReferenceImage[];
    count?: number;
    size?: string;
    quality?: string;
    background?: string;
    requestMode?: "sync" | "async";
    providerParameters?: Record<string, unknown>;
    providerId?: string;
};

export type ServerTaskResult = {
    images: ModelImage[];
    prompt: string;
    adapterId: string;
    attempts: number;
    durationMs: number;
};

/**
 * Safe, structured task failure information. Provider payloads are deliberately
 * not stored here because they may contain prompts, URLs, or credentials.
 */
export type ServerTaskError = ModelErrorDetails & {
    message: string;
};

/** Convert an arbitrary provider/runtime exception into a safe task error. */
export function normalizeServerTaskError(error: unknown): ServerTaskError {
    if (error && typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string") {
        const value = error as Record<string, unknown>;
        return {
            message: sanitizeErrorMessage(String(value.message)).slice(0, 1200),
            ...(typeof value.provider === "string" && value.provider.trim() ? { provider: value.provider.trim().slice(0, 120) } : {}),
            ...(typeof value.status === "number" && Number.isFinite(value.status) ? { status: value.status } : {}),
            ...(typeof value.code === "string" && value.code.trim() ? { code: value.code.trim().slice(0, 160) } : {}),
            ...(typeof value.requestId === "string" && value.requestId.trim() ? { requestId: value.requestId.trim().slice(0, 200) } : {}),
            ...(typeof value.endpoint === "string" && value.endpoint.trim() ? { endpoint: value.endpoint.split(/[?#]/, 1)[0].trim().slice(0, 500) } : {}),
            ...(typeof value.retryable === "boolean" ? { retryable: value.retryable } : {}),
        };
    }
    return { message: sanitizeErrorMessage(String(error || "任务执行失败")).slice(0, 1200) };
}

export function formatServerTaskError(error: ServerTaskError | string | undefined) {
    if (!error) return "";
    if (typeof error === "string") return error;
    const context = [error.provider, error.status ? `HTTP ${error.status}` : "", error.code, error.requestId ? `Request ID: ${error.requestId}` : ""].filter(Boolean).join(" · ");
    return context ? `${error.message}（${context}）` : error.message;
}

function sanitizeErrorMessage(message: string) {
    return message
        .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer <redacted>")
        .replace(/([?&](?:key|api[_-]?key|token|access[_-]?token|secret)=)[^&#\s]+/gi, "$1<redacted>")
        .replace(/\bsk-[A-Za-z0-9._-]+\b/g, "sk-<redacted>");
}

export type ServerTaskRecord = {
    id: string;
    workspaceId: string;
    taskId: string;
    /** Internal execution generation used to reject stale worker updates. */
    executionId?: string;
    providerId?: string;
    status: ServerTaskStatus;
    progress: ServerTaskProgress;
    submission: ServerTaskSubmission;
    result?: ServerTaskResult;
    error?: ServerTaskError;
    createdAt: number;
    updatedAt: number;
    startedAt?: number;
    completedAt?: number;
};

export function normalizeServerTaskSubmission(input: unknown): ServerTaskSubmission {
    const value = asRecord(input);
    const taskId = stringValue(value.taskId, 120);
    if (!taskId) throw new Error("任务标识不能为空");
    const references = Array.isArray(value.references) ? value.references.map(normalizeReference) : [];
    if (references.length > 12) throw new Error("一次任务最多上传 12 张参考图");
    const providerParameters = asRecord(value.providerParameters);
    return {
        workspaceId: stringValue(value.workspaceId, 80) || undefined,
        taskId,
        prompt: stringValue(value.prompt, 12000) || undefined,
        promptMode: normalizePromptMode(value.promptMode),
        references,
        count: normalizeNumber(value.count, 1, 15),
        size: stringValue(value.size, 80) || undefined,
        quality: stringValue(value.quality, 80) || undefined,
        background: stringValue(value.background, 80) || undefined,
        requestMode: value.requestMode === "async" ? "async" : value.requestMode === "sync" ? "sync" : undefined,
        providerParameters: Object.keys(providerParameters).length ? providerParameters : undefined,
        providerId: stringValue(value.providerId, 120) || undefined,
    };
}

function normalizeReference(value: unknown): ReferenceImage {
    const record = asRecord(value);
    const dataUrl = stringValue(record.dataUrl, 60 * 1024 * 1024);
    if (!/^data:image\/[a-z0-9.+-]+;base64,/i.test(dataUrl)) throw new Error("参考图必须是 base64 图片数据");
    return {
        id: stringValue(record.id, 160) || crypto.randomUUID(),
        name: stringValue(record.name, 260) || "reference.png",
        type: stringValue(record.type, 120) || "image/png",
        dataUrl,
        ...(stringValue(record.url, 2048) ? { url: stringValue(record.url, 2048) } : {}),
        ...(stringValue(record.storageKey, 160) ? { storageKey: stringValue(record.storageKey, 160) } : {}),
    };
}

function normalizePromptMode(value: unknown): WorkflowPromptMode | undefined {
    return value === "workflow" || value === "library" || value === "direct" || value === "expert" ? value : undefined;
}

function normalizeNumber(value: unknown, min: number, max: number) {
    if (value === undefined || value === null || value === "") return undefined;
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error("任务数量无效");
    return Math.min(max, Math.max(min, Math.floor(number)));
}

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function stringValue(value: unknown, maxLength: number) {
    return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}
