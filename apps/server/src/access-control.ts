import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export type ServerAccess = { mode: "basic"; username: string; password: string } | { mode: "unprotected" };

const SESSION_COOKIE = "denim_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type AccessController = {
    guard: (request: IncomingMessage, response: ServerResponse) => boolean;
    status: (request: IncomingMessage, response: ServerResponse) => void;
    login: (request: IncomingMessage, response: ServerResponse, password: unknown) => boolean;
    logout: (request: IncomingMessage, response: ServerResponse) => void;
};

/** Protect API/media routes with a signed browser session. */
export function createAccessController(access: ServerAccess): AccessController {
    const guard = (request: IncomingMessage, response: ServerResponse) => {
        if (!isAuthenticated(request, access)) {
            reject(response, 401, "请先在工作台锁定页输入访问码", "AUTH_REQUIRED");
            return false;
        }
        if (!["GET", "HEAD", "OPTIONS"].includes(request.method || "GET")) {
            const site = request.headers["sec-fetch-site"];
            if ((site && site !== "same-origin" && site !== "none") || !sameHostOrigin(request)) {
                reject(response, 403, "不允许跨站修改任务，请从本站打开工作台", "CROSS_ORIGIN_REQUEST");
                return false;
            }
            if (request.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
                reject(response, 415, "请求体必须使用 application/json", "JSON_REQUIRED");
                return false;
            }
        }
        return true;
    };

    return {
        guard,
        status: (request, response) => sendJson(response, 200, { authenticated: isAuthenticated(request, access) }),
        login: (request, response, password) => {
            if (access.mode === "unprotected") {
                sendJson(response, 200, { authenticated: true });
                return true;
            }
            if (!sameHostOrigin(request) || typeof password !== "string" || !matchesPassword(password, access.password)) {
                sendJson(response, 401, { authenticated: false, error: { message: "访问码不正确", status: 401, code: "AUTH_INVALID" } });
                return false;
            }
            const expiresAt = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;
            const token = `${expiresAt}.${signSession(expiresAt, access.password)}`;
            const secure = (request.socket as typeof request.socket & { encrypted?: boolean }).encrypted || request.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
            response.setHeader("Set-Cookie", `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax${secure}`);
            sendJson(response, 200, { authenticated: true });
            return true;
        },
        logout: (request, response) => {
            if (!sameHostOrigin(request)) {
                reject(response, 403, "不允许跨站退出服务器工作区", "CROSS_ORIGIN_REQUEST");
                return;
            }
            response.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
            sendJson(response, 200, { authenticated: false });
        },
    };
}

/** Compatibility helper for contract tests and named server seams. */
export function createAccessGuard(access: ServerAccess) {
    return createAccessController(access).guard;
}

function isAuthenticated(request: IncomingMessage, access: ServerAccess) {
    if (access.mode === "unprotected") return true;
    const cookie = readCookie(request.headers.cookie, SESSION_COOKIE);
    if (cookie && verifySession(cookie, access.password)) return true;
    // Keep already configured command-line clients working without reintroducing a browser prompt.
    const basic = request.headers.authorization?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/i);
    return Boolean(
        basic &&
        matchesPassword(
            Buffer.from(basic[1], "base64")
                .toString("utf8")
                .replace(/^[^:]*:/, ""),
            access.password,
        ),
    );
}

function matchesPassword(value: string, expected: string) {
    return timingSafeEqual(digest(value), digest(expected));
}

function signSession(expiresAt: number, password: string) {
    return createHmac("sha256", password).update(String(expiresAt)).digest("base64url");
}

function verifySession(token: string, password: string) {
    const [expiresText, signature] = token.split(".");
    const expiresAt = Number(expiresText);
    if (!Number.isInteger(expiresAt) || expiresAt < Math.floor(Date.now() / 1000) || !signature) return false;
    const expected = signSession(expiresAt, password);
    const provided = Buffer.from(signature);
    const actual = Buffer.from(expected);
    return provided.length === actual.length && timingSafeEqual(provided, actual);
}

function readCookie(header: string | undefined, name: string) {
    const value = header
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`));
    if (!value) return undefined;
    try {
        return decodeURIComponent(value.slice(name.length + 1));
    } catch {
        return undefined;
    }
}

function sameHostOrigin(request: IncomingMessage) {
    const origin = request.headers.origin;
    if (!origin) return true;
    try {
        const url = new URL(origin);
        return ["http:", "https:"].includes(url.protocol) && url.host.toLowerCase() === request.headers.host?.toLowerCase();
    } catch {
        return false;
    }
}

function digest(value: string | Buffer) {
    return createHash("sha256").update(value).digest();
}

function sendJson(response: ServerResponse, status: number, value: unknown) {
    const source = JSON.stringify(value);
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": String(Buffer.byteLength(source)), "Cache-Control": "no-store" });
    response.end(source);
}

function reject(response: ServerResponse, status: number, message: string, code: string) {
    sendJson(response, status, { error: { message, status, code } });
}
