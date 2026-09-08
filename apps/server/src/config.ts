import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvFile } from "node:process";

import type { ServerAccess } from "./access-control.js";

export type ServerProviderId = "dashscope" | "openai-compatible";

export type DashScopeServerProviderConfig = {
    id: "dashscope";
    baseUrl: string;
    apiKey: string;
    imageModel: string;
};

export type OpenAiCompatibleServerProviderConfig = {
    id: "openai-compatible";
    baseUrl: string;
    apiKey: string;
    imageModel: string;
    wireApi: "images" | "responses";
    requestHeaders?: Record<string, string>;
};

export type ViapiServerConfig = {
    regionId: string;
    accessKeyId: string;
    accessKeySecret: string;
};

export type ServerConfig = {
    access: ServerAccess;
    host: string;
    port: number;
    dataDirectory: string;
    staticDirectory: string;
    publicApiBaseUrl: string;
    maxBodyBytes: number;
    maxImageBytes: number;
    taskConcurrency: number;
    defaultProviderId?: ServerProviderId;
    dashscope?: DashScopeServerProviderConfig;
    openAiCompatible?: OpenAiCompatibleServerProviderConfig;
    viapi: ViapiServerConfig;
};

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export function loadServerEnvironment(filePath = process.env.DENIM_ENV_FILE) {
    const target = filePath ? resolve(filePath) : resolve(projectRoot, ".env.server");
    try {
        loadEnvFile(target);
    } catch (error) {
        if (!filePath && (error as NodeJS.ErrnoException).code === "ENOENT") return;
        const code = (error as NodeJS.ErrnoException).code || "UNKNOWN";
        throw new Error(`无法读取服务器配置文件 (${code})，请检查 .env.server 或 DENIM_ENV_FILE 路径和权限`);
    }
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
    const access = readAccessConfig(env);
    const dashscopeKey = String(env.DASHSCOPE_API_KEY || "").trim();
    const openAiKey = String(env.OPENAI_COMPATIBLE_API_KEY || "").trim();
    const dashscope = dashscopeKey
        ? {
              id: "dashscope" as const,
              baseUrl: normalizeUrl(env.DASHSCOPE_BASE_URL, "https://dashscope.aliyuncs.com/api/v1"),
              apiKey: dashscopeKey,
              imageModel: String(env.DASHSCOPE_IMAGE_MODEL || "wan2.7-image").trim(),
          }
        : undefined;
    const openAiCompatible = openAiKey
        ? {
              id: "openai-compatible" as const,
              baseUrl: normalizeUrl(env.OPENAI_COMPATIBLE_BASE_URL, "https://api.openai.com"),
              apiKey: openAiKey,
              imageModel: String(env.OPENAI_COMPATIBLE_IMAGE_MODEL || "gpt-image-2").trim(),
              wireApi: (env.OPENAI_COMPATIBLE_WIRE_API === "responses" ? "responses" : "images") as "images" | "responses",
              requestHeaders: parseAllowedHeaders(env.OPENAI_COMPATIBLE_HEADERS_JSON),
          }
        : undefined;
    const requestedProvider = env.SERVER_DEFAULT_PROVIDER === "openai-compatible" || env.SERVER_DEFAULT_PROVIDER === "dashscope" ? env.SERVER_DEFAULT_PROVIDER : undefined;
    const defaultProviderId =
        requestedProvider === "dashscope" && dashscope ? requestedProvider : requestedProvider === "openai-compatible" && openAiCompatible ? requestedProvider : dashscope ? "dashscope" : openAiCompatible ? "openai-compatible" : undefined;
    const dataDirectory = resolve(env.DENIM_DATA_DIR || resolve(projectRoot, "data"));
    return {
        access,
        host: String(env.HOST || "0.0.0.0").trim() || "0.0.0.0",
        port: boundedInteger(env.PORT, 3001, 1, 65535),
        dataDirectory,
        staticDirectory: resolve(env.DENIM_STATIC_DIR || resolve(projectRoot, "dist")),
        publicApiBaseUrl: normalizeApiBaseUrl(env.DENIM_PUBLIC_API_BASE_URL || "/api"),
        maxBodyBytes: boundedInteger(env.DENIM_MAX_BODY_BYTES, 48 * 1024 * 1024, 1024 * 1024, 96 * 1024 * 1024),
        maxImageBytes: boundedInteger(env.DENIM_MAX_IMAGE_BYTES, 32 * 1024 * 1024, 256 * 1024, 64 * 1024 * 1024),
        taskConcurrency: boundedInteger(env.DENIM_TASK_CONCURRENCY, 2, 1, 8),
        defaultProviderId,
        dashscope,
        openAiCompatible,
        viapi: {
            regionId: String(env.VIAPI_REGION_ID || "cn-shanghai").trim() || "cn-shanghai",
            accessKeyId: String(env.VIAPI_ACCESS_KEY_ID || "").trim(),
            accessKeySecret: String(env.VIAPI_ACCESS_KEY_SECRET || "").trim(),
        },
    };
}

function readAccessConfig(env: NodeJS.ProcessEnv): ServerAccess {
    const username = env.DENIM_ACCESS_USERNAME?.trim() || "studio";
    const password = env.DENIM_ACCESS_PASSWORD || "";
    if (password) {
        if (!/^[A-Za-z0-9_.-]+$/.test(username)) throw new Error("DENIM_ACCESS_USERNAME 只能使用英文字母、数字、下划线、点和连字符");
        if (!password.trim()) throw new Error("DENIM_ACCESS_PASSWORD 不能为空白，请设置共享访问密码");
        return { mode: "basic", username, password };
    }
    if (env.DENIM_ALLOW_UNAUTHENTICATED === "true") return { mode: "unprotected" };
    throw new Error("请设置 DENIM_ACCESS_PASSWORD 后启动服务器；仅在受保护的内网开发环境可显式设置 DENIM_ALLOW_UNAUTHENTICATED=true");
}

function normalizeUrl(value: string | undefined, fallback: string) {
    const candidate = String(value || fallback)
        .trim()
        .replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(candidate)) throw new Error("服务器模型地址必须使用 http 或 https");
    return candidate;
}

function normalizeApiBaseUrl(value: string) {
    const candidate = String(value || "/api").trim();
    if (/^https?:\/\//i.test(candidate)) return candidate.replace(/\/+$/, "");
    return `/${candidate.replace(/^\/+|\/+$/g, "")}`.replace(/\/$/, "") || "/api";
}

function boundedInteger(value: string | undefined, fallback: number, minimum: number, maximum: number) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(maximum, Math.max(minimum, Math.floor(number)));
}

function parseAllowedHeaders(value: string | undefined) {
    if (!value?.trim()) return undefined;
    try {
        const parsed = JSON.parse(value) as Record<string, unknown>;
        const entries = Object.entries(parsed)
            .filter(([key, headerValue]) => key.toLowerCase() === "x-openai-actor-authorization" && typeof headerValue === "string" && headerValue.trim())
            .map(([key, headerValue]) => [key.toLowerCase(), String(headerValue).trim()]);
        return entries.length ? Object.fromEntries(entries) : undefined;
    } catch {
        throw new Error("OPENAI_COMPATIBLE_HEADERS_JSON 必须是 JSON 对象");
    }
}
