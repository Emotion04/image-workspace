import axios from "axios";

import type { AiTextMessage } from "./image";
import { imageToDataUrl } from "@/services/image-storage";
import type { ReferenceImage } from "@/types/image";
import { nanoid } from "nanoid";

const DEFAULT_BASE_URL = "https://dashscope.aliyuncs.com/api/v1";
const GENERATION_PATH = "/services/aigc/multimodal-generation/generation";

type DashScopeContent = { text?: string; image?: string };
type DashScopeConfig = Pick<
    {
        baseUrl: string;
        apiKey: string;
        model: string;
        count: string;
        quality: string;
        size: string;
        background: string;
    },
    "baseUrl" | "apiKey" | "model" | "count" | "quality" | "size" | "background"
>;

export type DashScopeImage = { id: string; dataUrl: string };

export async function requestDashScopeImage(config: DashScopeConfig, prompt: string, references: ReferenceImage[], options?: { signal?: AbortSignal }) {
    const content: DashScopeContent[] = [...(await Promise.all(references.map(async (reference) => ({ image: await imageToDataUrl(reference) })))), { text: prompt }];
    const count = clamp(Number(config.count), 1, 6);
    const isWan = config.model.toLowerCase().startsWith("wan");
    const response = await axios.post<DashScopePayload>(
        dashScopeUrl(config.baseUrl),
        {
            model: config.model,
            input: { messages: [{ role: "user", content }] },
            parameters: {
                n: count,
                watermark: false,
                ...(!isWan ? { prompt_extend: true, result_format: "message" } : {}),
                ...(resolveDashScopeSize(config.size, config.quality) ? { size: resolveDashScopeSize(config.size, config.quality) } : {}),
            },
        },
        { headers: dashScopeHeaders(config.apiKey), signal: options?.signal, timeout: 300000 },
    );
    return parseDashScopeImages(response.data);
}

export async function requestDashScopeVision(config: Pick<DashScopeConfig, "baseUrl" | "apiKey" | "model"> & { systemPrompt?: string }, messages: AiTextMessage[], options?: { signal?: AbortSignal }) {
    const content = await toDashScopeContent(messages, config.systemPrompt);
    const response = await axios.post<DashScopePayload>(
        dashScopeUrl(config.baseUrl),
        { model: config.model, input: { messages: [{ role: "user", content }] }, parameters: { result_format: "message" } },
        { headers: dashScopeHeaders(config.apiKey), signal: options?.signal, timeout: 300000 },
    );
    const text = parseDashScopeText(response.data);
    if (!text) throw new Error("模型没有返回分析结果");
    return text;
}

export const DASHSCOPE_IMAGE_MODELS = ["qwen-image-3.0-pro", "qwen-image-3.0", "wan2.7-image-pro", "wan2.7-image", "z-image-turbo"];

export const DASHSCOPE_VISION_MODELS = ["qwen3-vl-flash", "qwen3-vl-plus", "qwen-vl-max", "qwen-vl-plus"];

function dashScopeUrl(baseUrl: string) {
    const normalized = baseUrl.trim().replace(/\/+$/, "");
    if (normalized.endsWith("/api/v1")) return `${normalized}${GENERATION_PATH}`;
    if (normalized.endsWith("/api")) return `${normalized}/v1${GENERATION_PATH}`;
    return `${normalized || DEFAULT_BASE_URL}${normalized ? "/api/v1" : ""}${GENERATION_PATH}`;
}

function dashScopeHeaders(apiKey: string) {
    return { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
}

function resolveDashScopeSize(size: string, quality: string) {
    const normalized = size.trim().toLowerCase();
    if (normalized === "1k" || normalized === "2k" || normalized === "4k") return normalized.toUpperCase();
    if (/^\d+\*\d+$/.test(size.trim())) return size.trim();
    const ratio = size.trim().match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
    if (ratio) {
        const ratioWidth = Number(ratio[1]);
        const ratioHeight = Number(ratio[2]);
        const longSide = quality.toLowerCase() === "low" ? 1024 : 2048;
        const longRatio = Math.max(ratioWidth, ratioHeight) / Math.min(ratioWidth, ratioHeight);
        const shortSide = Math.max(512, Math.round(longSide / longRatio / 16) * 16);
        return ratioWidth >= ratioHeight ? `${longSide}*${shortSide}` : `${shortSide}*${longSide}`;
    }
    if (quality.toLowerCase() === "low") return "1K";
    if (quality.toLowerCase() === "high") return "2K";
    return "2K";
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
    code?: string;
    message?: string;
    msg?: string;
    error?: { message?: string };
};

async function parseDashScopeImages(payload: DashScopePayload): Promise<DashScopeImage[]> {
    if (payload.code || payload.error) throw new Error(payload.message || payload.msg || payload.error?.message || "DashScope 请求失败");
    const urls = collectValues(payload.output).filter((value) => /^https?:\/\//i.test(value) || value.startsWith("data:image/"));
    const unique = Array.from(new Set(urls));
    if (!unique.length) throw new Error("DashScope 没有返回图片");
    return Promise.all(
        unique.map(async (dataUrl) => {
            try {
                return { id: nanoid(), dataUrl: await imageToDataUrl({ dataUrl }) };
            } catch {
                // Keep the temporary URL as a last resort; the asset persistence layer will retry the download.
                return { id: nanoid(), dataUrl };
            }
        }),
    );
}

function parseDashScopeText(payload: DashScopePayload) {
    if (payload.code || payload.error) throw new Error(payload.message || payload.msg || payload.error?.message || "DashScope 请求失败");
    return collectText(payload.output).join("\n").trim();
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

function clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, Math.floor(Math.abs(value) || min)));
}
