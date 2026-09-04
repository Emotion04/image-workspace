export class ProviderRequestError extends Error {
    readonly provider: string;
    readonly status?: number;
    readonly code?: string;
    readonly requestId?: string;
    readonly endpoint?: string;
    readonly payload?: unknown;
    readonly retryable: boolean;

    constructor(
        message: string,
        options: {
            provider: string;
            status?: number;
            code?: string;
            requestId?: string;
            endpoint?: string;
            payload?: unknown;
            retryable?: boolean;
        },
    ) {
        super(message);
        this.name = "ProviderRequestError";
        this.provider = options.provider;
        this.status = options.status;
        this.code = options.code;
        this.requestId = options.requestId;
        this.endpoint = options.endpoint;
        this.payload = options.payload;
        this.retryable = options.retryable ?? (isRetryableStatus(options.status) || isRetryableCode(options.code));
    }
}

export function isProviderRetryableError(error: unknown) {
    return error instanceof ProviderRequestError ? error.retryable : false;
}

export async function readProviderPayload(response: Response) {
    const text = await response.text();
    if (!text) return {};
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return { message: text.slice(0, 1600) };
    }
}

export function providerErrorFromPayload(provider: string, payload: unknown, options: { status?: number; endpoint?: string; fallback?: string } = {}) {
    const record = asRecord(payload);
    const nested = asRecord(record?.error);
    const code = firstString(record?.code, record?.error_code, nested?.code);
    const message = firstString(record?.message, record?.msg, record?.error_message, typeof record?.error === "string" ? record.error : undefined, nested?.message, nested?.detail) || options.fallback || `${provider} 请求失败`;
    const requestId = firstString(record?.request_id, record?.requestId, record?.id, nested?.request_id);
    return new ProviderRequestError(message, { provider, status: options.status, code, requestId, endpoint: options.endpoint, payload });
}

export function normalizeProviderTransportError(provider: string, endpoint: string, error: unknown) {
    if (error instanceof ProviderRequestError) return error;
    if (isAbortError(error)) {
        return new ProviderRequestError("请求已取消", { provider, endpoint, code: "REQUEST_CANCELED", retryable: false });
    }
    const cause = error && typeof error === "object" && "cause" in error ? (error as { cause?: unknown }).cause : undefined;
    const causeCode = cause && typeof cause === "object" && "code" in cause ? String((cause as { code?: unknown }).code || "") : "";
    const ownCode = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code || "") : "";
    const message = error instanceof Error ? error.message : String(error || "未知网络错误");
    return new ProviderRequestError(`${provider} 网络请求失败：${message}${causeCode || ownCode ? ` [${causeCode || ownCode}]` : ""}`, {
        provider,
        endpoint,
        code: causeCode || ownCode || "NETWORK_ERROR",
    });
}

export function firstString(...values: unknown[]) {
    return values.find((value): value is string => typeof value === "string" && value.trim().length > 0)?.trim();
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

export function collectStringValues(value: unknown): string[] {
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) return value.flatMap(collectStringValues);
    if (!value || typeof value !== "object") return [];
    return Object.values(value).flatMap(collectStringValues);
}

export function isAbortError(error: unknown) {
    return (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError") || (error instanceof Error && /abort|取消/i.test(error.message));
}

function isRetryableStatus(status?: number) {
    return status === 408 || status === 409 || status === 425 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function isRetryableCode(code?: string) {
    return Boolean(code && /(thrott|rate.?limit|too.?many|internal|timeout|temporar|service.?unavailable|overload|busy|network)/i.test(code));
}
