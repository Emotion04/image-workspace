import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, relative, resolve } from "node:path";

import type { ServerConfig } from "./config.js";
import { createAccessController } from "./access-control.js";
import { LocalMediaStore } from "./media-store.js";
import { ServerProviderGateway } from "./provider-gateway.js";
import { ServerTaskService } from "./task-service.js";

export type ServerRuntime = {
    config: ServerConfig;
    mediaStore: LocalMediaStore;
    providerGateway: ServerProviderGateway;
    taskService: ServerTaskService;
};

export type ServerApplication = {
    server: Server;
};

/** HTTP boundary for the browser client. All real provider calls remain server-side. */
export function createServerApplication(runtime: ServerRuntime): ServerApplication {
    const access = createAccessController(runtime.config.access);
    const server = createServer((request, response) => {
        if (request.method === "GET" && request.url === "/healthz") {
            sendJson(response, 200, { ok: true });
            return;
        }
        const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
        if (request.method === "GET" && url.pathname === "/api/auth/status") {
            access.status(request, response);
            return;
        }
        if (request.method === "POST" && url.pathname === "/api/auth/login") {
            void readJsonBody(request, runtime.config.maxBodyBytes)
                .then((body) => access.login(request, response, body && typeof body === "object" ? (body as { password?: unknown }).password : undefined))
                .catch((error) => sendError(response, error));
            return;
        }
        if (request.method === "POST" && url.pathname === "/api/auth/logout") {
            access.logout(request, response);
            return;
        }
        if (url.pathname.startsWith("/api/") && !access.guard(request, response)) return;
        void handleRequest(request, response, runtime).catch((error) => sendError(response, error));
    });
    return { server };
}

async function handleRequest(request: IncomingMessage, response: ServerResponse, runtime: ServerRuntime) {
    const method = request.method || "GET";
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    const pathname = url.pathname;

    if (method === "GET" && pathname === "/config.js") {
        sendJavaScript(response, runtimeConfigScript(runtime.config));
        return;
    }
    if (method === "GET" && pathname === "/api/health") {
        sendJson(response, 200, {
            ok: true,
            runtime: "server",
            now: Date.now(),
            providers: runtime.providerGateway.status(),
            taskConcurrency: runtime.config.taskConcurrency,
        });
        return;
    }
    if (method === "GET" && pathname === "/api/tasks") {
        sendJson(response, 200, { items: runtime.taskService.list(readLimit(url.searchParams.get("limit"))) });
        return;
    }
    if (method === "POST" && pathname === "/api/tasks") {
        const task = await runtime.taskService.submit(await readJsonBody(request, runtime.config.maxBodyBytes));
        sendJson(response, 202, { task });
        return;
    }
    if (method === "GET" && pathname.startsWith("/api/media/")) {
        const id = decodeURIComponent(pathname.slice("/api/media/".length));
        const media = await runtime.mediaStore.open(id);
        const content = await readFile(media.filePath);
        response.writeHead(200, {
            "Content-Type": media.mimeType,
            "Content-Length": String(content.byteLength),
            "Cache-Control": "private, max-age=86400",
            "X-Content-Type-Options": "nosniff",
        });
        response.end(content);
        return;
    }
    const taskRoute = pathname.match(/^\/api\/tasks\/([^/]+)(?:\/(cancel|retry))?$/);
    if (taskRoute) {
        const id = decodeURIComponent(taskRoute[1]);
        const action = taskRoute[2];
        if (method === "GET" && !action) {
            const task = runtime.taskService.get(id);
            if (!task) throw new HttpError(404, "任务不存在");
            sendJson(response, 200, { task });
            return;
        }
        if (method === "POST" && action === "cancel") {
            const task = runtime.taskService.cancel(id);
            if (!task) throw new HttpError(404, "任务不存在或已结束");
            sendJson(response, 200, { task });
            return;
        }
        if (method === "POST" && action === "retry") {
            const task = runtime.taskService.retry(id);
            if (!task) throw new HttpError(409, "只有失败或已取消的任务可以重试");
            sendJson(response, 202, { task });
            return;
        }
        if (method === "DELETE" && !action) {
            try {
                const task = await runtime.taskService.remove(id);
                if (!task) throw new HttpError(404, "任务不存在");
                sendJson(response, 200, { task });
            } catch (error) {
                if (error instanceof HttpError) throw error;
                throw new HttpError(409, error instanceof Error ? error.message : "任务当前不能删除");
            }
            return;
        }
    }
    if (pathname.startsWith("/api/")) throw new HttpError(404, "接口不存在");
    await serveStatic(response, pathname, runtime.config.staticDirectory);
}

function runtimeConfigScript(config: ServerConfig) {
    const runtime = {
        EXECUTION_MODE: "server",
        SERVER_API_BASE_URL: config.publicApiBaseUrl,
    };
    return `window.__RUNTIME_CONFIG__=Object.assign(window.__RUNTIME_CONFIG__||{},${JSON.stringify(runtime)});`;
}

async function serveStatic(response: ServerResponse, pathname: string, staticDirectory: string) {
    const staticRoot = resolve(staticDirectory);
    const candidate = safeStaticPath(staticRoot, pathname);
    if (candidate) {
        try {
            const details = await stat(candidate);
            if (details.isFile()) {
                const content = await readFile(candidate);
                response.writeHead(200, { "Content-Type": mimeType(candidate), "Content-Length": String(content.byteLength), "X-Content-Type-Options": "nosniff" });
                response.end(content);
                return;
            }
        } catch {
            // SPA fallback below serves deep links when a physical file is absent.
        }
    }
    const indexFile = resolve(staticRoot, "index.html");
    try {
        const content = await readFile(indexFile);
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": String(content.byteLength), "Cache-Control": "no-cache" });
        response.end(content);
    } catch {
        throw new HttpError(404, "前端静态文件尚未构建；请先运行 npm run server:prepare");
    }
}

function safeStaticPath(staticRoot: string, pathname: string) {
    let decoded: string;
    try {
        decoded = decodeURIComponent(pathname);
    } catch {
        throw new HttpError(400, "请求路径无效");
    }
    const candidate = resolve(staticRoot, `.${decoded.replace(/\\/g, "/")}`);
    const relation = relative(staticRoot, candidate);
    if (relation.startsWith("..") || /^(?:[\\/]|[A-Za-z]:)/.test(relation)) throw new HttpError(403, "请求路径无效");
    return candidate;
}

function readJsonBody(request: IncomingMessage, maximumBytes: number) {
    return new Promise<unknown>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let total = 0;
        request.on("data", (chunk: Buffer) => {
            total += chunk.length;
            if (total > maximumBytes) {
                reject(new HttpError(413, `请求体超过 ${Math.floor(maximumBytes / (1024 * 1024))}MB 限制`));
                request.resume();
                return;
            }
            chunks.push(chunk);
        });
        request.on("error", reject);
        request.on("end", () => {
            if (total > maximumBytes) return;
            const source = Buffer.concat(chunks).toString("utf8").trim();
            if (!source) {
                resolve({});
                return;
            }
            try {
                resolve(JSON.parse(source) as unknown);
            } catch {
                reject(new HttpError(400, "请求体必须是 JSON"));
            }
        });
    });
}

function readLimit(value: string | null) {
    const limit = Number(value);
    return Number.isFinite(limit) ? Math.min(Math.max(Math.floor(limit), 1), 250) : undefined;
}

function mimeType(filePath: string) {
    const extension = extname(filePath).toLowerCase();
    return (
        {
            ".css": "text/css; charset=utf-8",
            ".html": "text/html; charset=utf-8",
            ".ico": "image/x-icon",
            ".js": "application/javascript; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".map": "application/json; charset=utf-8",
            ".png": "image/png",
            ".svg": "image/svg+xml",
            ".webp": "image/webp",
            ".woff2": "font/woff2",
        }[extension] || "application/octet-stream"
    );
}

function sendJson(response: ServerResponse, status: number, value: unknown) {
    const source = JSON.stringify(value);
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": String(Buffer.byteLength(source)), "Cache-Control": "no-store" });
    response.end(source);
}

function sendJavaScript(response: ServerResponse, source: string) {
    response.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Content-Length": String(Buffer.byteLength(source)), "Cache-Control": "no-store" });
    response.end(source);
}

function sendError(response: ServerResponse, error: unknown) {
    if (response.writableEnded) return;
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof Error ? error.message : "服务器处理失败";
    sendJson(response, status, { error: { message, status, ...(safeErrorDetails(error) || {}) } });
}

function safeErrorDetails(error: unknown) {
    if (!error || typeof error !== "object") return undefined;
    const value = error as Record<string, unknown>;
    const details = {
        ...(typeof value.code === "string" ? { code: value.code.slice(0, 160) } : {}),
        ...(typeof value.requestId === "string" ? { requestId: value.requestId.slice(0, 200) } : {}),
        ...(typeof value.provider === "string" ? { provider: value.provider.slice(0, 120) } : {}),
        ...(typeof value.retryable === "boolean" ? { retryable: value.retryable } : {}),
    };
    return Object.keys(details).length ? details : undefined;
}

class HttpError extends Error {
    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message);
        this.name = "HttpError";
    }
}
