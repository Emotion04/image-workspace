import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export type ServerAccess = { mode: "basic"; username: string; password: string } | { mode: "unprotected" };

const accessRealm = "Denim Studio - Hint: 2016 + 10 = ?";

/** Protect all server routes at one boundary, before reading bodies or invoking services. */
export function createAccessGuard(access: ServerAccess) {
    const expected = access.mode === "basic" ? digest(`${access.username}:${access.password}`) : undefined;
    return (request: IncomingMessage, response: ServerResponse): boolean => {
        if (expected) {
            const match = request.headers.authorization?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/i);
            const provided = match ? digest(Buffer.from(match[1], "base64")) : undefined;
            if (!provided || !timingSafeEqual(expected, provided)) {
                response.setHeader("WWW-Authenticate", `Basic realm="${accessRealm}", charset="UTF-8"`);
                reject(response, 401, "请输入共享访问账号和密码", "AUTH_REQUIRED");
                return false;
            }
        }

        // Browsers automatically reuse Basic credentials; reject cross-origin mutations.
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

function reject(response: ServerResponse, status: number, message: string, code: string) {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify({ error: { message, status, code } }));
}
