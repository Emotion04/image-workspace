import { useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { nanoid } from "nanoid";

import i18n from "@/i18n";
import { isNativeDesktopShell, saveNativeChannelCredential, saveNativeViapiCredential, saveStoredSecrets } from "@/lib/native-secure-storage";

export type ApiCallFormat = "openai" | "gemini" | "dashscope";
export type OpenAiWireApi = "images" | "responses";
export type ModelCapability = "image" | "video" | "text" | "audio";
export type ReasoningEffort = "auto" | "low" | "medium" | "high" | "xhigh";

export type ChannelModel = {
    name: string;
    capability: ModelCapability;
    script?: string;
};

export type ModelChannel = {
    id: string;
    name: string;
    baseUrl: string;
    apiKey: string;
    /** Native-only credentials are deliberately represented as a status, never as a readable value. */
    credentialConfigured?: boolean;
    apiFormat: ApiCallFormat;
    /** OpenAI-compatible channels can use the Images API or the Responses API. */
    wireApi?: OpenAiWireApi;
    /** Non-secret headers required by a compatible relay. */
    requestHeaders?: Record<string, string>;
    models: ChannelModel[];
};

export type ViapiConfig = {
    regionId: string;
    accessKeyId: string;
    accessKeySecret: string;
    credentialConfigured?: boolean;
};

export type AiConfig = {
    channelMode: "remote" | "local";
    baseUrl: string;
    apiKey: string;
    apiFormat: ApiCallFormat;
    wireApi: OpenAiWireApi;
    requestHeaders?: Record<string, string>;
    channels: ModelChannel[];
    viapi: ViapiConfig;
    model: string;
    imageModel: string;
    videoModel: string;
    textModel: string;
    audioModel: string;
    audioVoice: string;
    audioFormat: string;
    audioSpeed: string;
    audioInstructions: string;
    videoSeconds: string;
    vquality: string;
    videoGenerateAudio: string;
    videoWatermark: string;
    systemPrompt: string;
    reasoningEffort: ReasoningEffort;
    models: string[];
    quality: string;
    size: string;
    background: string;
    count: string;
    canvasImageCount: string;
    batchConcurrency: string;
    batchMaxItems: string;
    budgetAlert: string;
    exportDirectory: string;
};

export type WebdavSyncConfig = {
    url: string;
    username: string;
    password: string;
    directory: string;
    lastSyncedAt: string;
};
export type ConfigTabKey = "channels" | "viapi" | "preferences" | "prompt-sources" | "webdav" | "local-storage";

export const CONFIG_STORE_KEY = "infinite-canvas:ai_config_store";
const CHANNEL_MODEL_SEPARATOR = "::";
const OPENAI_BASE_URL = "https://api.openai.com";
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";
export const DASHSCOPE_BASE_URL = "https://dashscope.aliyuncs.com/api/v1";

export const defaultConfig: AiConfig = {
    channelMode: "local",
    baseUrl: OPENAI_BASE_URL,
    apiKey: "",
    apiFormat: "openai",
    wireApi: "images",
    requestHeaders: undefined,
    viapi: { regionId: "cn-shanghai", accessKeyId: "", accessKeySecret: "" },
    channels: [
        {
            id: "default",
            name: i18n.t("config.channels.defaultName"),
            baseUrl: OPENAI_BASE_URL,
            apiKey: "",
            apiFormat: "openai",
            wireApi: "images",
            models: [
                { name: "gpt-image-2", capability: "image" },
                { name: "grok-imagine-video", capability: "video" },
                { name: "gpt-5.5", capability: "text" },
                { name: "gpt-4o-mini-tts", capability: "audio" },
            ],
        },
        {
            id: "yundu",
            name: "云渡 Responses",
            baseUrl: "https://yundu.lol",
            apiKey: "",
            apiFormat: "openai",
            wireApi: "responses",
            requestHeaders: { "x-openai-actor-authorization": "local-image-extension" },
            models: [{ name: "gpt-5.6-sol", capability: "image" }],
        },
        {
            id: "dashscope",
            name: "通义千问",
            baseUrl: DASHSCOPE_BASE_URL,
            apiKey: "",
            apiFormat: "dashscope",
            models: [
                { name: "qwen-image-3.0-pro", capability: "image" },
                { name: "qwen-image-3.0", capability: "image" },
                { name: "wan2.7-image-pro", capability: "image" },
                { name: "wan2.7-image", capability: "image" },
                { name: "qwen3-vl-flash", capability: "text" },
                { name: "qwen3-vl-plus", capability: "text" },
                { name: "qwen-vl-max", capability: "text" },
                { name: "qwen-vl-plus", capability: "text" },
            ],
        },
    ],
    model: "default::gpt-image-2",
    imageModel: "default::gpt-image-2",
    videoModel: "default::grok-imagine-video",
    textModel: "default::gpt-5.5",
    audioModel: "default::gpt-4o-mini-tts",
    audioVoice: "alloy",
    audioFormat: "mp3",
    audioSpeed: "1",
    audioInstructions: "",
    videoSeconds: "6",
    vquality: "720",
    videoGenerateAudio: "true",
    videoWatermark: "false",
    systemPrompt: "",
    reasoningEffort: "auto",
    models: [
        "default::gpt-image-2",
        "default::grok-imagine-video",
        "default::gpt-5.5",
        "default::gpt-4o-mini-tts",
        "yundu::gpt-5.6-sol",
        "dashscope::qwen-image-3.0-pro",
        "dashscope::qwen-image-3.0",
        "dashscope::wan2.7-image-pro",
        "dashscope::wan2.7-image",
        "dashscope::qwen3-vl-flash",
        "dashscope::qwen3-vl-plus",
        "dashscope::qwen-vl-max",
        "dashscope::qwen-vl-plus",
    ],
    quality: "auto",
    size: "1:1",
    background: "",
    count: "1",
    canvasImageCount: "3",
    batchConcurrency: "2",
    batchMaxItems: "20",
    budgetAlert: "",
    exportDirectory: "",
};

export const defaultWebdavSyncConfig: WebdavSyncConfig = {
    url: "",
    username: "",
    password: "",
    directory: "infinite-canvas",
    lastSyncedAt: "",
};

type ConfigStore = {
    config: AiConfig;
    webdav: WebdavSyncConfig;
    isConfigOpen: boolean;
    configTab: ConfigTabKey;
    shouldPromptContinue: boolean;
    updateConfig: <K extends keyof AiConfig>(key: K, value: AiConfig[K]) => void;
    replaceConfig: (config: AiConfig) => void;
    updateWebdavConfig: <K extends keyof WebdavSyncConfig>(key: K, value: WebdavSyncConfig[K]) => void;
    isAiConfigReady: (config: AiConfig, model: string) => boolean;
    openConfigDialog: (shouldPromptContinue?: boolean, tab?: ConfigTabKey) => void;
    setConfigDialogOpen: (isOpen: boolean) => void;
    clearPromptContinue: () => void;
};

const VIDEO_KEYWORDS = ["video", "sora", "veo", "kling", "wan", "hailuo"];

export function boolConfig(value: string, fallback: boolean) {
    return value ? value === "true" : fallback;
}
const AUDIO_KEYWORDS = ["audio", "tts", "speech", "voice", "music", "sound"];
const IMAGE_KEYWORDS = ["seedream", "gpt-image", "image", "dall-e", "dalle", "imagen", "flux", "sdxl", "stable-diffusion", "midjourney"];

/** Best-effort default capability for a freshly fetched model name; user can override in the channel editor. */
export function guessCapability(name: string): ModelCapability {
    const value = name.toLowerCase();
    if (VIDEO_KEYWORDS.some((keyword) => value.includes(keyword))) return "video";
    if (AUDIO_KEYWORDS.some((keyword) => value.includes(keyword))) return "audio";
    if (IMAGE_KEYWORDS.some((keyword) => value.includes(keyword))) return "image";
    return "text";
}

function findChannelModel(config: AiConfig, value: string): { channel: ModelChannel; model: ChannelModel } | null {
    const decoded = decodeChannelModel(value);
    const name = decoded?.model || value;
    const channel = decoded ? config.channels.find((item) => item.id === decoded.channelId) : config.channels.find((item) => item.models.some((model) => model.name === name));
    const model = channel?.models.find((item) => item.name === name);
    return channel && model ? { channel, model } : null;
}

export function modelCapabilityOf(config: AiConfig, value: string): ModelCapability | undefined {
    return findChannelModel(config, value)?.model.capability;
}

export function modelMatchesCapability(config: AiConfig, value: string, capability?: ModelCapability) {
    if (!capability) return true;
    return modelCapabilityOf(config, value) === capability;
}

export function resolveModelForCapability(config: AiConfig, currentModel: string | undefined, capability: ModelCapability) {
    const defaultModel = capability === "image" ? config.imageModel : capability === "video" ? config.videoModel : capability === "audio" ? config.audioModel : config.textModel;
    const fallbackModel = capability === "image" ? defaultConfig.imageModel : capability === "video" ? defaultConfig.videoModel : capability === "audio" ? defaultConfig.audioModel : defaultConfig.textModel;
    if (currentModel && modelMatchesCapability(config, currentModel, capability)) return currentModel;
    if (defaultModel && modelMatchesCapability(config, defaultModel, capability)) return defaultModel;
    return fallbackModel;
}

export function selectableModelsByCapability(config: AiConfig, capability?: ModelCapability) {
    if (!capability) return config.models;
    return config.channels.flatMap((channel) => channel.models.filter((model) => model.capability === capability).map((model) => encodeChannelModel(channel.id, model.name)));
}

/** The user script (if any) attached to a model; empty string means use the system default call. */
export function resolveModelScript(config: AiConfig, value: string) {
    return findChannelModel(config, value)?.model.script?.trim() || "";
}

export function channelHasCredential(channel: Pick<ModelChannel, "apiKey" | "credentialConfigured" | "apiFormat">) {
    return Boolean(channel.apiKey.trim() || (channel.apiFormat === "dashscope" && isNativeDesktopShell() && channel.credentialConfigured));
}

export function channelConfigurationStatus(channel: ModelChannel): "missingKey" | "missingEndpoint" | "missingModels" | "configured" {
    if (!channelHasCredential(channel)) return "missingKey";
    if (!channel.baseUrl.trim()) return "missingEndpoint";
    if (!channel.models.length) return "missingModels";
    return "configured";
}

export function viapiHasCredential(config: Pick<AiConfig, "viapi">) {
    return Boolean(config.viapi.accessKeyId.trim() && (config.viapi.accessKeySecret.trim() || (isNativeDesktopShell() && config.viapi.credentialConfigured)));
}

function isAiConfigReady(config: AiConfig, model: string) {
    const channel = resolveModelChannel(config, model);
    return Boolean(model.trim() && channel.baseUrl.trim() && channelHasCredential(channel));
}

export const useConfigStore = create<ConfigStore>()(
    persist(
        (set, get) => ({
            config: defaultConfig,
            webdav: defaultWebdavSyncConfig,
            isConfigOpen: false,
            configTab: "channels",
            shouldPromptContinue: false,
            updateConfig: (key, value) => set((state) => ({ config: prepareRuntimeConfig({ ...state.config, [key]: value }, state.config) })),
            replaceConfig: (config) => set((state) => ({ config: prepareRuntimeConfig(config, state.config) })),
            updateWebdavConfig: (key, value) =>
                set((state) => ({
                    webdav: {
                        ...state.webdav,
                        [key]: value,
                    },
                })),
            isAiConfigReady: (config, model) => isAiConfigReady(config, model),
            openConfigDialog: (shouldPromptContinue = false, configTab = "channels") => set({ isConfigOpen: true, shouldPromptContinue, configTab }),
            setConfigDialogOpen: (isConfigOpen) => set({ isConfigOpen }),
            clearPromptContinue: () => set({ shouldPromptContinue: false }),
        }),
        {
            name: CONFIG_STORE_KEY,
            partialize: (state) => {
                const nativeShell = typeof window !== "undefined" && Boolean(window.denimNative);
                return {
                    // AccessKey ID is not a secret and is kept for the settings
                    // form/readiness check; the Secret stays only in safeStorage.
                    config: nativeShell ? { ...state.config, apiKey: "", viapi: { ...state.config.viapi, accessKeySecret: "" }, channels: state.config.channels.map((channel) => ({ ...channel, apiKey: "" })) } : state.config,
                    webdav: state.webdav,
                };
            },
            merge: (persisted, current) => {
                const persistedState = (persisted || {}) as Partial<ConfigStore>;
                const persistedConfig = (persistedState.config || {}) as Partial<AiConfig>;
                const persistedWebdav = (persistedState.webdav || {}) as Partial<WebdavSyncConfig>;
                const config = { ...defaultConfig, ...persistedConfig };
                if (!Array.isArray(persistedConfig.channels)) config.channels = [];
                const channels = normalizeChannels(config);
                const models = modelOptionsFromChannels(channels);
                return {
                    ...current,
                    webdav: { ...defaultWebdavSyncConfig, ...persistedWebdav },
                    config: {
                        ...config,
                        channelMode: "local",
                        apiFormat: normalizeApiFormat(config.apiFormat),
                        wireApi: config.wireApi === "responses" ? "responses" : "images",
                        requestHeaders: normalizeRequestHeaders(config.requestHeaders),
                        viapi: normalizeViapiConfig(config.viapi),
                        channels,
                        models,
                        imageModel: normalizeModelOptionValue(config.imageModel || config.model, channels),
                        videoModel: normalizeModelOptionValue(config.videoModel, channels),
                        textModel: normalizeModelOptionValue(config.textModel || config.model, channels),
                        audioModel: normalizeModelOptionValue(config.audioModel || defaultConfig.audioModel, channels),
                        audioVoice: config.audioVoice || defaultConfig.audioVoice,
                        audioFormat: config.audioFormat || defaultConfig.audioFormat,
                        audioSpeed: config.audioSpeed || defaultConfig.audioSpeed,
                        audioInstructions: config.audioInstructions || "",
                        reasoningEffort: config.reasoningEffort || "auto",
                        videoSeconds: config.videoSeconds || "6",
                        vquality: config.vquality || "720",
                        videoGenerateAudio: config.videoGenerateAudio || "true",
                        videoWatermark: config.videoWatermark || "false",
                        canvasImageCount: config.canvasImageCount || "3",
                        batchConcurrency: config.batchConcurrency || defaultConfig.batchConcurrency,
                        batchMaxItems: config.batchMaxItems || defaultConfig.batchMaxItems,
                        budgetAlert: config.budgetAlert || defaultConfig.budgetAlert,
                        exportDirectory: config.exportDirectory || defaultConfig.exportDirectory,
                    },
                };
            },
        },
    ),
);

export function useEffectiveConfig() {
    const config = useConfigStore((state) => state.config);
    return useMemo(() => ({ ...config, channelMode: "local" as const }), [config]);
}

/** Normalize a mixed list of raw model names or model objects into deduped ChannelModel entries. */
export function normalizeChannelModels(models: Array<string | ChannelModel> | undefined): ChannelModel[] {
    const seen = new Set<string>();
    const result: ChannelModel[] = [];
    for (const item of models || []) {
        const name = (typeof item === "string" ? item : item?.name || "").trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        const capability = typeof item === "string" ? guessCapability(name) : item.capability || guessCapability(name);
        const script = typeof item === "string" ? undefined : item.script?.trim() || undefined;
        result.push({ name, capability, script });
    }
    return result;
}

export function createModelChannel(channel?: Partial<ModelChannel>): ModelChannel {
    const apiFormat = normalizeApiFormat(channel?.apiFormat);
    return {
        id: channel?.id?.trim() || nanoid(),
        name: channel?.name?.trim() || i18n.t("config.channels.newName"),
        baseUrl: channel?.baseUrl?.trim() || defaultBaseUrlForApiFormat(apiFormat),
        apiKey: channel?.apiKey || "",
        credentialConfigured: channel?.credentialConfigured || undefined,
        apiFormat,
        wireApi: apiFormat === "openai" ? channel?.wireApi || "images" : undefined,
        requestHeaders: normalizeRequestHeaders(channel?.requestHeaders),
        models: normalizeChannelModels(channel?.models),
    };
}

export function encodeChannelModel(channelId: string, model: string) {
    return `${channelId}${CHANNEL_MODEL_SEPARATOR}${model.trim()}`;
}

export function isChannelModelValue(value: string) {
    return value.includes(CHANNEL_MODEL_SEPARATOR);
}

export function decodeChannelModel(value: string) {
    const index = value.indexOf(CHANNEL_MODEL_SEPARATOR);
    if (index < 0) return null;
    return { channelId: value.slice(0, index), model: value.slice(index + CHANNEL_MODEL_SEPARATOR.length) };
}

export function modelOptionName(value: string) {
    return decodeChannelModel(value)?.model || value;
}

export function modelOptionLabel(config: AiConfig, value: string) {
    const decoded = decodeChannelModel(value);
    if (!decoded) return value;
    const channel = config.channels.find((item) => item.id === decoded.channelId);
    return channel ? `${decoded.model}（${channel.name}）` : decoded.model;
}

export function modelOptionsFromChannels(channels: ModelChannel[]) {
    return uniqueModelOptions(channels.flatMap((channel) => channel.models.map((model) => encodeChannelModel(channel.id, model.name))));
}

export function normalizeModelOptionValue(value: string | undefined, channels: ModelChannel[]) {
    const model = (value || "").trim();
    if (!model) return "";
    const decoded = decodeChannelModel(model);
    if (decoded) {
        const channel = channels.find((item) => item.id === decoded.channelId);
        return channel && channel.models.some((item) => item.name === decoded.model) ? model : "";
    }
    const channel = channels.find((item) => item.models.some((entry) => entry.name === model)) || channels[0];
    return channel && channel.models.some((item) => item.name === model) ? encodeChannelModel(channel.id, model) : model;
}

export function resolveModelChannel(config: AiConfig, value: string) {
    const decoded = decodeChannelModel(value);
    const model = decoded?.model || value;
    const matched = decoded ? config.channels.find((channel) => channel.id === decoded.channelId) : config.channels.find((channel) => channel.models.some((item) => item.name === model));
    return (
        matched ||
        config.channels[0] ||
        createModelChannel({
            id: "default",
            name: i18n.t("config.channels.defaultName"),
            baseUrl: config.baseUrl,
            apiKey: config.apiKey,
            apiFormat: config.apiFormat,
            wireApi: config.apiFormat === "openai" ? config.wireApi : undefined,
            requestHeaders: config.requestHeaders,
            models: config.models.map(modelOptionName).map((name) => ({ name, capability: guessCapability(name) })),
        })
    );
}

export function resolveModelRequestConfig(config: AiConfig, value: string) {
    const channel = resolveModelChannel(config, value);
    return {
        ...config,
        model: modelOptionName(value || config.model),
        channelId: channel.id,
        baseUrl: channel.baseUrl,
        apiKey: channel.apiKey,
        apiFormat: channel.apiFormat,
        wireApi: channel.wireApi || (channel.apiFormat === "openai" ? config.wireApi : "images"),
        requestHeaders: channel.requestHeaders,
    };
}

function normalizeChannels(config: AiConfig) {
    const persistedChannels = Array.isArray(config.channels) ? config.channels : [];
    const channels = persistedChannels.map((channel, index) =>
        createModelChannel({
            ...channel,
            id: channel.id || (index === 0 ? "default" : `channel-${index + 1}`),
            name: channel.name || (index === 0 ? i18n.t("config.channels.defaultName") : i18n.t("config.channels.indexedName", { index: index + 1 })),
            models: normalizeChannelModels(channel.models),
        }),
    );
    if (!channels.length) {
        channels.push(
            createModelChannel({
                id: "default",
                name: i18n.t("config.channels.defaultName"),
                baseUrl: config.baseUrl || defaultConfig.baseUrl,
                apiKey: config.apiKey || "",
                apiFormat: config.apiFormat || defaultConfig.apiFormat,
                models: normalizeChannelModels([config.model, config.imageModel, config.videoModel, config.textModel, config.audioModel].map(modelOptionName)),
            }),
        );
    }
    // Keep the first-party DashScope preset available when upgrading an older local config.
    if (!channels.some((channel) => channel.apiFormat === "dashscope")) {
        const preset = defaultConfig.channels.find((channel) => channel.apiFormat === "dashscope");
        if (preset) channels.push(createModelChannel({ ...preset, apiKey: "" }));
    }
    if (!channels.some((channel) => channel.id === "yundu")) {
        const preset = defaultConfig.channels.find((channel) => channel.id === "yundu");
        if (preset) channels.push(createModelChannel({ ...preset, apiKey: "" }));
    }
    return channels;
}

export function defaultBaseUrlForApiFormat(apiFormat: ApiCallFormat) {
    if (apiFormat === "gemini") return GEMINI_BASE_URL;
    if (apiFormat === "dashscope") return DASHSCOPE_BASE_URL;
    return OPENAI_BASE_URL;
}

function normalizeApiFormat(apiFormat: unknown): ApiCallFormat {
    return apiFormat === "gemini" || apiFormat === "dashscope" ? apiFormat : "openai";
}

function normalizeRequestHeaders(value: unknown) {
    if (!value || typeof value !== "object") return undefined;
    const allowed = new Set(["x-openai-actor-authorization"]);
    const entries = Object.entries(value).filter(([key, item]) => allowed.has(key.toLowerCase()) && typeof item === "string" && item.trim());
    return entries.length ? Object.fromEntries(entries.map(([key, item]) => [key.toLowerCase(), String(item).trim()])) : undefined;
}

function normalizeViapiConfig(value: unknown): ViapiConfig {
    const record = value && typeof value === "object" ? (value as Partial<ViapiConfig>) : {};
    const regionId = String(record.regionId || "cn-shanghai").trim();
    return {
        regionId: /^[a-z0-9-]{1,64}$/i.test(regionId) ? regionId : "cn-shanghai",
        accessKeyId: typeof record.accessKeyId === "string" ? record.accessKeyId : "",
        accessKeySecret: typeof record.accessKeySecret === "string" ? record.accessKeySecret : "",
        credentialConfigured: record.credentialConfigured === true || undefined,
    };
}

function uniqueModelOptions(models: string[]) {
    return Array.from(new Set((models || []).map((model) => model.trim()).filter(Boolean)));
}

export function buildApiUrl(baseUrl: string, path: string) {
    const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, "");
    const lowerBaseUrl = normalizedBaseUrl.toLowerCase();
    const apiBaseUrl = lowerBaseUrl.endsWith("/v1") ? normalizedBaseUrl : `${normalizedBaseUrl}/v1`;
    return `${apiBaseUrl}${path}`;
}

function prepareRuntimeConfig(candidate: AiConfig, previous: AiConfig): AiConfig {
    candidate = { ...candidate, viapi: normalizeViapiConfig(candidate.viapi) };
    if (!isNativeDesktopShell()) return candidate;

    const previousChannels = new Map(previous.channels.map((channel) => [channel.id, channel]));
    const viapi = normalizeViapiConfig(candidate.viapi);
    if (viapi.accessKeyId && viapi.accessKeySecret) {
        void saveNativeViapiCredential(viapi);
        viapi.accessKeySecret = "";
        viapi.credentialConfigured = true;
    } else if (previous.viapi?.credentialConfigured) {
        viapi.credentialConfigured = true;
    }
    const nativeWrites = candidate.channels
        .filter((channel) => channel.apiFormat === "dashscope")
        .map((channel) => ({ channel, apiKey: channel.apiKey.trim() }))
        .filter(({ apiKey }) => Boolean(apiKey));
    const channels = candidate.channels.map((channel) => {
        if (channel.apiFormat !== "dashscope") return channel;
        const previousChannel = previousChannels.get(channel.id);
        return {
            ...channel,
            apiKey: "",
            credentialConfigured: Boolean(channel.apiKey.trim() || channel.credentialConfigured || previousChannel?.credentialConfigured) || undefined,
        };
    });

    if (candidate.apiKey !== previous.apiKey || candidate.channels !== previous.channels) {
        // Non-DashScope transports are kept compatible until their typed main-process
        // adapters are migrated. Native-only credentials never enter this payload.
        const legacyCredentials = {
            apiKey: candidate.apiFormat === "dashscope" ? "" : candidate.apiKey,
            channelKeys: Object.fromEntries(channels.filter((channel) => channel.apiFormat !== "dashscope").map((channel) => [channel.id, channel.apiKey])),
        };
        // Write native keys first so a custom DashScope channel becomes native-only
        // before the compatibility writer persists non-native credentials.
        void Promise.all(nativeWrites.map(({ channel, apiKey }) => saveNativeChannelCredential(channel.id, apiKey))).then(() => saveStoredSecrets(legacyCredentials));
    }

    return {
        ...candidate,
        apiKey: candidate.apiFormat === "dashscope" ? "" : candidate.apiKey,
        channels,
        viapi,
    };
}
