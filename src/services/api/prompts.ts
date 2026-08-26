import localforage from "localforage";

import { runPromptSource, type RawPrompt } from "./prompt-source-runtime";
import { usePromptSourceStore } from "@/stores/use-prompt-source-store";
import i18n from "@/i18n";
import type { PromptSource } from "./prompt-source-presets";

export type Prompt = RawPrompt & {
    sourceId: string;
    category: string;
    githubUrl: string;
};

/** Stable identity used by every prompt consumer and deep link. */
export function getPromptKey(prompt: Pick<Prompt, "sourceId" | "id">) {
    return `${prompt.sourceId}:${prompt.id}`;
}

export const ALL_PROMPTS_OPTION = "all";
export const GENERAL_PROMPT_CATEGORY = "通用";
export const FASHION_PROMPT_CATEGORY = "电商服装";
export const PROMPT_CATALOG_UPDATED_EVENT = "denim-studio:prompt-catalog-updated";

const fashionPrompt = (item: Pick<RawPrompt, "id" | "title" | "prompt" | "description" | "coverUrl" | "tags">): Prompt => ({
    ...item,
    sourceId: "denim-studio",
    category: FASHION_PROMPT_CATEGORY,
    githubUrl: "",
    referenceImageUrls: [],
    preview: "",
    createdAt: "2026-08-26",
    updatedAt: "2026-08-26",
    author: "Denim Studio",
});

export const FASHION_PROMPTS: Prompt[] = [
    fashionPrompt({
        id: "denim-white-main",
        title: "牛仔裤白底主图 · 正面三分之四",
        prompt: "电商白底摄影，一条参考牛仔裤正面三分之四角度，完整展示腰头、口袋、裤脚和五金；纯白背景，柔和棚拍光线，边缘清晰，真实布料纹理，禁止添加文字和改变版型。",
        description: "适合淘宝、天猫和独立站主图。",
        coverUrl: "https://images.unsplash.com/photo-1542272604-787c3835535d?auto=format&fit=crop&w=720&q=80",
        tags: ["白底图", "主图", "牛仔裤"],
    }),
    fashionPrompt({
        id: "denim-back-main",
        title: "牛仔裤背面主图 · 版型展示",
        prompt: "电商服装摄影，展示参考牛仔裤背面，保持后袋、皮牌、铆钉、洗水和走线与原图一致；白色无缝背景，垂直居中，留出安全边距，不生成任何新 Logo。",
        description: "补齐商品正反面展示。",
        coverUrl: "https://images.unsplash.com/photo-1541099649105-f69ad21f3246?auto=format&fit=crop&w=720&q=80",
        tags: ["背面", "主图", "版型"],
    }),
    fashionPrompt({
        id: "denim-flat-lay",
        title: "复古水洗牛仔裤 · 平铺图",
        prompt: "俯拍平铺一条参考牛仔裤，布料自然展开，裤腿和裤脚完整可见，突出复古水洗层次与真实褶皱；低饱和灰色背景，柔和自然光，画面干净，不能改变商品比例。",
        description: "适合详情页首屏和社媒种草图。",
        coverUrl: "https://images.unsplash.com/photo-1551488831-00ddcb6c6bd3?auto=format&fit=crop&w=720&q=80",
        tags: ["平铺图", "水洗", "详情页"],
    }),
    fashionPrompt({
        id: "denim-fabric-detail",
        title: "赤耳与走线 · 面料微距",
        prompt: "商品细节微距摄影，聚焦参考牛仔裤的赤耳、橙色走线和斜纹面料，保留真实纤维、色差和磨损；浅中性背景，侧向柔光，浅景深，原有文字和 Logo 只能来自参考图。",
        description: "放大面料和工艺细节，适合作为卖点图。",
        coverUrl: "https://images.unsplash.com/photo-1584370848010-d7fe6bc767ec?auto=format&fit=crop&w=720&q=80",
        tags: ["细节图", "面料", "走线"],
    }),
    fashionPrompt({
        id: "denim-leather-patch",
        title: "皮牌与五金 · 真实细节",
        prompt: "根据参考图制作牛仔裤皮牌与五金细节特写，保持皮牌形状、压纹、扣件和颜色，不虚构文字；商业产品摄影，细节锐利，控制反光，背景简洁并保留真实材质。",
        description: "优先保护皮牌、吊牌和五金信息。",
        coverUrl: "https://images.unsplash.com/photo-1552902865-b72c031ac5ea?auto=format&fit=crop&w=720&q=80",
        tags: ["皮牌", "五金", "细节图"],
    }),
    fashionPrompt({
        id: "denim-model-street",
        title: "模特上身 · 城市生活方式",
        prompt: "让模特自然穿着参考牛仔裤进行城市生活方式摄影，严格保持版型、腰线、洗水和裤脚细节；轻松站姿，背景克制，真实皮肤和布料质感，适合 4:5 电商内容，不添加文字。",
        description: "适合抖音、小红书和详情页场景图。",
        coverUrl: "https://images.unsplash.com/photo-1548883354-94bcfe321cbb?auto=format&fit=crop&w=720&q=80",
        tags: ["上身图", "模特", "生活方式"],
    }),
    fashionPrompt({
        id: "denim-detail-layout",
        title: "详情页拼版 · 卖点分区草稿",
        prompt: "根据参考牛仔裤和已有商品素材规划电商详情页拼版：首图、版型、面料、工艺、细节和尺码区域层次清晰；为中文文案保留可编辑留白，使用短占位符，禁止生成不可读长文字。",
        description: "先做结构草稿，后续可在画布继续编辑。",
        coverUrl: "https://images.unsplash.com/photo-1558618666-fcd25c85cd64?auto=format&fit=crop&w=720&q=80",
        tags: ["详情页", "拼版", "电商设计"],
    }),
    fashionPrompt({
        id: "denim-cutout",
        title: "商品抠图 · 保留真实边缘",
        prompt: "将参考牛仔裤从背景中干净分离，保留裤脚毛边、缝线和轻微褶皱等真实边缘；透明背景或纯白背景，不能改变颜色、洗水、尺寸、五金和皮牌内容。",
        description: "作为白底图和详情页前置处理。",
        coverUrl: "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=720&q=80",
        tags: ["抠图", "后期", "透明背景"],
    }),
    fashionPrompt({
        id: "denim-ghost-mannequin",
        title: "幽灵模特 · 立体版型",
        prompt: "将参考牛仔裤制作成幽灵模特商品图，呈现自然穿着后的腰臀与裤腿立体轮廓，但画面中不出现人体或模特道具；纯白背景，商品占画面约 80%，保持真实颜色、洗水、口袋和五金。",
        description: "兼顾白底规范与上身后的立体版型。",
        coverUrl: "https://images.unsplash.com/photo-1604176424472-17cd740f74e9?auto=format&fit=crop&w=720&q=80",
        tags: ["幽灵模特", "版型", "白底图"],
    }),
    fashionPrompt({
        id: "denim-multi-angle",
        title: "标准多角度 · 四宫格",
        prompt: "为同一条参考牛仔裤制作正面、背面、左侧和右侧四个标准角度，统一相机高度、比例、白平衡和光线；四宫格留白一致，每格完整展示商品，所有角度必须保持同一颜色、洗水、版型与细节。",
        description: "快速补齐商品多角度展示。",
        coverUrl: "https://images.unsplash.com/photo-1548883354-7622d03aca27?auto=format&fit=crop&w=720&q=80",
        tags: ["多角度", "组图", "商品页"],
    }),
    fashionPrompt({
        id: "denim-fit-guide",
        title: "版型说明 · 尺码留白",
        prompt: "制作牛仔裤版型与尺码说明视觉底图，正面商品居中，清晰表现腰型、臀围、大腿、膝围和裤脚轮廓；四周保留可编辑标注空间，只使用短占位符，不生成具体尺码数据和不可读文字。",
        description: "生成可继续设计的尺码与版型说明底图。",
        coverUrl: "https://images.unsplash.com/photo-1598554747436-c9293d6a588f?auto=format&fit=crop&w=720&q=80",
        tags: ["尺码", "版型", "信息图"],
    }),
    fashionPrompt({
        id: "denim-ugc",
        title: "小红书 UGC · 日常试穿",
        prompt: "自然手机摄影风格的牛仔裤日常试穿图，真实室内或街边环境，轻微抓拍感但商品清楚，保持参考款式、颜色、洗水和版型；构图适合 3:4 或 4:5，避免过度磨皮和夸张身体比例。",
        description: "适合小红书与抖音的真实内容感。",
        coverUrl: "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=720&q=80",
        tags: ["UGC", "小红书", "试穿"],
    }),
    fashionPrompt({
        id: "denim-campaign-banner",
        title: "活动横幅 · 文案安全区",
        prompt: "以参考牛仔裤为视觉主体制作电商活动横幅，商品位于画面右侧，左侧保留干净文案安全区；使用克制的棚拍场景与品牌色点缀，不生成价格、促销文字或虚构 Logo，保持商品细节完全一致。",
        description: "用于店铺活动、首页焦点图和直播预告。",
        coverUrl: "https://images.unsplash.com/photo-1543087903-1ac2ec7aa8c5?auto=format&fit=crop&w=720&q=80",
        tags: ["横幅", "活动图", "留白"],
    }),
];

export type PromptListResponse = {
    items: Prompt[];
    tags: string[];
    categories: string[];
    total: number;
};

export type PromptSourceStatus = {
    sourceId: string;
    count: number;
    lastSuccessAt: string;
    lastError: string;
};

export type PromptSourceRefreshResult = PromptSourceStatus & {
    sourceName: string;
    success: boolean;
};

export type PromptSourceRefreshSummary = {
    results: PromptSourceRefreshResult[];
    total: number;
    successCount: number;
    failureCount: number;
};

type SourceCache = PromptSourceStatus & {
    items: Prompt[];
    fetchedAt: number;
    signature: string;
};

const cacheTtlMs = 1000 * 60 * 60;
const promptCacheStore = localforage.createInstance({ name: "infinite-canvas", storeName: "prompt_cache" });
const loadingSources = new Map<string, Promise<PromptSourceRefreshResult>>();

function enabledSources() {
    return usePromptSourceStore.getState().sources.filter((source) => source.enabled);
}

function cacheKey(sourceId: string) {
    return `prompt-source:${sourceId}`;
}

function sourceSignature(source: PromptSource) {
    const value = `${source.name}\n${source.url}\n${source.homepage}`;
    let hash = 0;
    for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) | 0;
    return `${value.length}:${hash}`;
}

function withSourceMeta(source: PromptSource, items: RawPrompt[]): Prompt[] {
    return items.map((item) => ({
        ...item,
        description: item.description || "",
        referenceImageUrls: Array.isArray(item.referenceImageUrls) ? item.referenceImageUrls : [],
        sourceId: source.id,
        category: GENERAL_PROMPT_CATEGORY,
        githubUrl: item.sourceUrl || source.homepage,
    }));
}

async function readSourceCache(sourceId: string) {
    return promptCacheStore.getItem<SourceCache>(cacheKey(sourceId));
}

async function refreshSourceRecord(source: PromptSource): Promise<PromptSourceRefreshResult> {
    const previous = await readSourceCache(source.id);
    try {
        const items = withSourceMeta(source, await runPromptSource(source));
        const lastSuccessAt = new Date().toISOString();
        const cache: SourceCache = { sourceId: source.id, items, count: items.length, fetchedAt: Date.now(), lastSuccessAt, lastError: "", signature: sourceSignature(source) };
        await promptCacheStore.setItem(cacheKey(source.id), cache);
        if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(PROMPT_CATALOG_UPDATED_EVENT, { detail: { sourceId: source.id } }));
        return { sourceId: source.id, sourceName: source.name, count: items.length, lastSuccessAt, lastError: "", success: true };
    } catch (error) {
        const lastError = error instanceof Error ? error.message : String(error);
        const cache: SourceCache = {
            sourceId: source.id,
            items: previous?.items || [],
            count: previous?.items?.length || 0,
            fetchedAt: previous?.fetchedAt || 0,
            lastSuccessAt: previous?.lastSuccessAt || "",
            lastError,
            signature: previous?.signature || sourceSignature(source),
        };
        await promptCacheStore.setItem(cacheKey(source.id), cache);
        return { sourceId: source.id, sourceName: source.name, count: cache.count, lastSuccessAt: cache.lastSuccessAt, lastError, success: false };
    }
}

function getOrStartRefresh(source: PromptSource) {
    const current = loadingSources.get(source.id);
    if (current) return current;
    const loading = refreshSourceRecord(source).finally(() => loadingSources.delete(source.id));
    loadingSources.set(source.id, loading);
    return loading;
}

async function getSourcePrompts(source: PromptSource): Promise<Prompt[]> {
    const cached = await readSourceCache(source.id);
    if (cached) {
        const stale = cached.signature !== sourceSignature(source) || Date.now() - cached.fetchedAt >= cacheTtlMs;
        if (stale) void getOrStartRefresh(source).catch(() => undefined);
        return withSourceMeta(source, cached.items);
    }
    const result = await getOrStartRefresh(source);
    if (!result.success) throw new Error(result.lastError);
    return (await readSourceCache(source.id))?.items || [];
}

async function getAllPrompts(): Promise<Prompt[]> {
    const settled = await Promise.all(
        enabledSources().map(async (source) => {
            try {
                return await getSourcePrompts(source);
            } catch {
                return [];
            }
        }),
    );
    return [...FASHION_PROMPTS, ...settled.flat()];
}

/** Resolve a prompt from the canonical catalog. The key is safe to put in a URL. */
export async function findPromptByKey(key: string) {
    const separator = key.indexOf(":");
    if (separator <= 0) return null;
    const sourceId = key.slice(0, separator);
    const id = key.slice(separator + 1);
    const prompt = (await getAllPrompts()).find((item) => item.sourceId === sourceId && item.id === id);
    return prompt || null;
}

export async function fetchPrompts({ keyword = "", tag = [], category = ALL_PROMPTS_OPTION, page = 1, pageSize = 20 }: { keyword?: string; tag?: string[]; category?: string; page?: number; pageSize?: number } = {}) {
    const items = await getAllPrompts();
    const normalizedKeyword = keyword.trim().toLowerCase();
    const normalizedPage = Math.max(1, page);
    const normalizedPageSize = Math.max(1, Math.min(100, pageSize));
    const withoutTagFilter = filterPrompts(items, { keyword: normalizedKeyword, category, tags: [] });
    const filtered = filterPrompts(items, { keyword: normalizedKeyword, category, tags: tag });
    const categories = Array.from(new Set(items.map((item) => item.category)));

    return {
        items: filtered.slice((normalizedPage - 1) * normalizedPageSize, normalizedPage * normalizedPageSize),
        tags: collectTags(withoutTagFilter),
        categories,
        total: filtered.length,
    };
}

export async function fetchSourcePrompts(sourceId: string): Promise<Prompt[]> {
    const source = usePromptSourceStore.getState().sources.find((item) => item.id === sourceId);
    if (!source) throw new Error(i18n.t("prompts.sourceMissing"));
    return getSourcePrompts(source);
}

export async function refreshSource(sourceId: string): Promise<PromptSourceRefreshResult> {
    const source = usePromptSourceStore.getState().sources.find((item) => item.id === sourceId);
    if (!source) throw new Error(i18n.t("prompts.sourceMissing"));
    const result = await getOrStartRefresh(source);
    if (!result.success) throw new Error(result.lastError);
    return result;
}

export async function refreshAllSources(): Promise<PromptSourceRefreshSummary> {
    const results = await Promise.all(enabledSources().map(getOrStartRefresh));
    return summarizeRefresh(results);
}

export async function refreshDueSources(maxAgeMs: number): Promise<PromptSourceRefreshSummary> {
    const sources = await Promise.all(
        enabledSources().map(async (source) => {
            const cached = await readSourceCache(source.id);
            const lastSuccess = cached?.lastSuccessAt ? new Date(cached.lastSuccessAt).getTime() : 0;
            return !lastSuccess || Boolean(cached?.lastError) || Date.now() - lastSuccess >= maxAgeMs || cached?.signature !== sourceSignature(source) ? source : null;
        }),
    );
    const results = await Promise.all(sources.filter((source): source is PromptSource => Boolean(source)).map(getOrStartRefresh));
    return summarizeRefresh(results);
}

export async function fetchPromptSourceStatuses(): Promise<Record<string, PromptSourceStatus>> {
    const entries = await Promise.all(
        usePromptSourceStore.getState().sources.map(async (source) => {
            const cache = await readSourceCache(source.id);
            return [source.id, { sourceId: source.id, count: cache?.items?.length || 0, lastSuccessAt: cache?.lastSuccessAt || "", lastError: cache?.lastError || "" }] as const;
        }),
    );
    return Object.fromEntries(entries);
}

function summarizeRefresh(results: PromptSourceRefreshResult[]): PromptSourceRefreshSummary {
    return {
        results,
        total: results.reduce((total, item) => total + item.count, 0),
        successCount: results.filter((item) => item.success).length,
        failureCount: results.filter((item) => !item.success).length,
    };
}

function filterPrompts(items: Prompt[], options: { keyword: string; category: string; tags: string[] }) {
    return items.filter((item) => {
        if (isActiveOption(options.category) && item.category !== options.category) return false;
        if (options.tags.length && !options.tags.some((tag) => item.tags.includes(tag))) return false;
        if (!options.keyword) return true;
        return [item.title, item.prompt, item.description, item.category, ...item.tags].join(" ").toLowerCase().includes(options.keyword);
    });
}

function collectTags(items: Prompt[]) {
    return Array.from(new Set(items.flatMap((item) => item.tags).filter(Boolean)));
}

function isActiveOption(value: string) {
    return value && value !== ALL_PROMPTS_OPTION && value !== "all";
}

export function formatPromptDate(value: string, locale?: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
