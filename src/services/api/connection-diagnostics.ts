import copyToClipboard from "copy-to-clipboard";

import type { ModelChannel } from "@/stores/use-config-store";

export type ConnectionDiagnostic = {
    summary: string;
    details: string;
    clipboardText: string;
};

type ErrorMetadata = {
    status?: unknown;
    code?: unknown;
    requestId?: unknown;
    provider?: unknown;
    providerPayload?: unknown;
    payload?: unknown;
    response?: { status?: unknown; data?: unknown };
    cause?: unknown;
};

export function describeConnectionError(error: unknown, channel: Pick<ModelChannel, "id" | "apiFormat" | "baseUrl" | "wireApi">): ConnectionDiagnostic {
    const value = (error instanceof Error ? error : new Error(String(error || "未知错误"))) as Error & ErrorMetadata;
    const metadata = value as ErrorMetadata;
    const summary = redact(value.message.trim() || "渠道连接测试失败");
    const response = metadata.response && typeof metadata.response === "object" ? metadata.response : undefined;
    const status = metadata.status ?? response?.status;
    const providerPayload = metadata.providerPayload ?? metadata.payload ?? response?.data;
    const provider = metadata.provider || providerName(channel.apiFormat);
    const details = [
        `时间: ${new Date().toISOString()}`,
        `渠道 ID: ${channel.id}`,
        `协议: ${channel.apiFormat}${channel.wireApi ? ` / ${channel.wireApi}` : ""}`,
        `运行时: ${typeof window !== "undefined" && window.denimNative ? "Electron 主进程 IPC" : "浏览器 renderer"}`,
        `端点: ${safeEndpoint(channel.baseUrl)}`,
        `错误: ${summary}`,
        provider ? `供应商: ${String(provider)}` : "",
        status ? `HTTP 状态: ${String(status)}` : "",
        metadata.code ? `错误码: ${String(metadata.code)}` : "",
        metadata.requestId ? `Request ID: ${String(metadata.requestId)}` : "",
        providerPayload ? `响应摘要: ${safeJson(providerPayload)}` : "",
        metadata.cause ? `底层原因: ${safeCause(metadata.cause)}` : "",
        value.stack && value.stack !== value.message ? `堆栈: ${redact(value.stack).slice(0, 3000)}` : "",
    ].filter(Boolean).join("\n");
    return { summary, details, clipboardText: `Denim Studio 渠道连接诊断\n${details}` };
}

export async function copyDiagnosticText(value: string) {
    try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(value);
            return true;
        }
    } catch {
        // Fall through to the compatibility clipboard implementation.
    }
    try {
        return copyToClipboard(value);
    } catch {
        return false;
    }
}

export function attachProviderErrorMetadata(error: Error, metadata: Omit<ErrorMetadata, "cause">) {
    Object.assign(error, metadata);
    return error;
}

function safeEndpoint(value: string) {
    try {
        const url = new URL(value);
        return `${url.origin}${url.pathname}`;
    } catch {
        return String(value || "(未配置)").replace(/([?&](?:api[_-]?key|token|secret)=)[^&]*/gi, "$1<redacted>");
    }
}

function safeJson(value: unknown) {
    try {
        const text = JSON.stringify(value, (key, nested) => (/key|token|secret|authorization/i.test(key) ? "<redacted>" : nested));
        return text ? redact(text.slice(0, 4000)) : "(空)";
    } catch {
        return "(响应无法序列化)";
    }
}

function safeCause(value: unknown) {
    if (value instanceof Error) {
        const cause = value as Error & { code?: unknown };
        return redact(`${cause.message}${cause.code ? ` [${String(cause.code)}]` : ""}`).slice(0, 1000);
    }
    return redact(String(value)).slice(0, 1000);
}

function providerName(apiFormat: ModelChannel["apiFormat"]) {
    if (apiFormat === "dashscope") return "DashScope";
    if (apiFormat === "gemini") return "Gemini";
    return "OpenAI-compatible";
}

function redact(value: string) {
    return value
        .replace(/Bearer\s+[^\s,;]+/gi, "Bearer <redacted>")
        .replace(/sk-[A-Za-z0-9._-]{12,}/g, "sk-<redacted>");
}
