const { readNativeChannelCredential } = require("./credential-vault.cjs");

const activeRequests = new Map();

async function requestDashScope(app, safeStorage, input) {
    return runDashScopeRequest(app, safeStorage, input, Boolean(input?.allowStagedCredential));
}

async function testDashScopeConnection(app, safeStorage, input) {
    const value = input && typeof input === "object" ? input : {};
    return runDashScopeRequest(
        app,
        safeStorage,
        {
            ...value,
            method: "GET",
            path: "/models?capabilities=IG&supports=inference&page_no=1&page_size=1",
        },
        true,
    );
}

async function runDashScopeRequest(app, safeStorage, input, includeStaged = false) {
    const request = validateRequest(input);
    const apiKey = await readNativeChannelCredential(app, safeStorage, request.channelId, { includeStaged });
    if (!apiKey) throw new Error("DashScope API Key 未配置或无法读取");
    const endpoint = buildUrl(request.baseUrl, request.path);

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, request.timeoutMs);
    activeRequests.set(request.requestId, controller);
    try {
        try {
            const response = await fetch(endpoint, {
                method: request.method,
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    "Content-Type": "application/json",
                    ...(request.asyncRequest ? { "X-DashScope-Async": "enable" } : {}),
                },
                body: request.method === "GET" ? undefined : JSON.stringify(request.body ?? {}),
                signal: controller.signal,
            });
            const text = await response.text();
            let data;
            try {
                data = text ? JSON.parse(text) : {};
            } catch {
                data = { message: text.slice(0, 500) };
            }
            return { requestId: request.requestId, status: response.status, data };
        } catch (error) {
            if (timedOut) throw new Error(`DashScope 请求超时（${request.method} ${endpoint}；requestId=${request.requestId}）`);
            throw formatTransportError("DashScope", request, endpoint, error);
        }
    } finally {
        clearTimeout(timer);
        activeRequests.delete(request.requestId);
    }
}

function formatTransportError(provider, request, endpoint, error) {
    const cause = error && typeof error === "object" && error.cause && typeof error.cause === "object" ? error.cause : null;
    const message = error instanceof Error ? error.message : String(error || "未知错误");
    const code = cause && typeof cause.code === "string" ? cause.code : error && typeof error === "object" && typeof error.code === "string" ? error.code : "";
    const formatted = new Error(`${provider} 网络请求失败：${message}${code ? ` [${code}]` : ""}（${request.method} ${endpoint}；requestId=${request.requestId}）`);
    formatted.provider = provider;
    formatted.code = code || "NETWORK_ERROR";
    formatted.requestId = request.requestId;
    formatted.endpoint = endpoint;
    formatted.cause = error;
    return formatted;
}

function cancelDashScope(requestId) {
    const id = String(requestId || "").trim();
    const controller = activeRequests.get(id);
    if (!controller) return false;
    controller.abort();
    return true;
}

function validateRequest(input) {
    if (!input || typeof input !== "object") throw new Error("无效的 DashScope 请求");
    const channelId = String(input.channelId || "").trim();
    const baseUrl = String(input.baseUrl || "").trim();
    const path = String(input.path || "").trim();
    const method = String(input.method || "POST").toUpperCase();
    if (!channelId || !baseUrl || !path) throw new Error("DashScope 请求缺少渠道或路径");
    if (method !== "GET" && method !== "POST") throw new Error("DashScope 只允许 GET 或 POST");
    if (!isAllowedPath(path, method)) throw new Error("DashScope 请求路径不在允许范围内");
    return {
        channelId,
        baseUrl,
        path,
        method,
        body: input.body,
        asyncRequest: input.asyncRequest === true,
        requestId: String(input.requestId || `${Date.now()}-${Math.random().toString(36).slice(2)}`),
        timeoutMs: clamp(input.timeoutMs, 1000, 3600000, 300000),
    };
}

function isAllowedPath(path, method) {
    const pathname = path.split("?", 1)[0];
    if (method === "GET" && (pathname === "/models" || /^\/tasks\/[A-Za-z0-9._:-]+$/.test(pathname))) return true;
    if (method === "POST" && (pathname === "/services/aigc/multimodal-generation/generation" || pathname === "/services/aigc/image-generation/generation" || /^\/tasks\/[A-Za-z0-9._:-]+\/cancel$/.test(pathname))) return true;
    return false;
}

function buildUrl(baseUrl, path) {
    const normalized = baseUrl.replace(/\/+$/, "");
    const parsed = new URL(normalized);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("DashScope Base URL 必须使用 HTTP 或 HTTPS");
    const host = parsed.hostname.toLowerCase();
    const isAlibabaHost = host === "dashscope.aliyuncs.com" || host === "dashscope-intl.aliyuncs.com" || host.endsWith(".maas.aliyuncs.com");
    const isLocalDevHost = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
    if (!isAlibabaHost && !isLocalDevHost) throw new Error("DashScope Base URL 必须使用阿里云 Model Studio 域名");
    const lower = normalized.toLowerCase();
    const apiBase = lower.endsWith("/api/v1") ? normalized : lower.endsWith("/api") ? `${normalized}/v1` : `${normalized}/api/v1`;
    return `${apiBase}${path.startsWith("/") ? path : `/${path}`}`;
}

function clamp(value, min, max, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.floor(Math.abs(number)))) : fallback;
}

module.exports = { requestDashScope, testDashScopeConnection, cancelDashScope, validateRequest, isAllowedPath, buildUrl };
