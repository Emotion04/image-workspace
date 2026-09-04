export type DashScopeModelKind = "image" | "vision" | "unknown";
export type DashScopeRequestMode = "sync" | "async";
export type DashScopeModelOperation = "generate" | "edit" | "vision";

export type DashScopeModelCapabilities = {
    model: string;
    kind: DashScopeModelKind;
    operations: DashScopeModelOperation[];
    requestModes: DashScopeRequestMode[];
    maxReferences?: number;
    maxOutputs?: number;
    maxSequentialOutputs?: number;
    defaults?: Record<string, unknown>;
};

export type DashScopeModelDescriptor = {
    model: string;
    capabilities?: string[];
    inference_metadata?: {
        request_modality?: string[];
        response_modality?: string[];
    };
    features?: string[];
};

const MODEL_CAPABILITIES: Record<string, DashScopeModelCapabilities> = {
    "qwen-image-3.0-pro": imageProfile("qwen-image-3.0-pro", 3, 6, { prompt_extend: true, result_format: "message", watermark: false }),
    "qwen-image-3.0": imageProfile("qwen-image-3.0", 3, 6, { prompt_extend: true, result_format: "message", watermark: false }),
    "wan2.7-image-pro": imageProfile("wan2.7-image-pro", 9, 4, { watermark: false, thinking_mode: false }, 12),
    "wan2.7-image": imageProfile("wan2.7-image", 9, 4, { watermark: false, thinking_mode: false }, 12),
    "z-image-turbo": { model: "z-image-turbo", kind: "image", operations: ["generate"], requestModes: ["sync", "async"], maxReferences: 0, defaults: { watermark: false } },
    "qwen3-vl-flash": visionProfile("qwen3-vl-flash"),
    "qwen3-vl-plus": visionProfile("qwen3-vl-plus"),
    "qwen-vl-max": visionProfile("qwen-vl-max"),
    "qwen-vl-plus": visionProfile("qwen-vl-plus"),
};

const DISCOVERED_CAPABILITIES = new Map<string, DashScopeModelCapabilities>();

export const DASHSCOPE_IMAGE_MODELS = Object.values(MODEL_CAPABILITIES)
    .filter((profile) => profile.kind === "image")
    .map((profile) => profile.model);

export const DASHSCOPE_VISION_MODELS = Object.values(MODEL_CAPABILITIES)
    .filter((profile) => profile.kind === "vision")
    .map((profile) => profile.model);

const UNKNOWN_IMAGE_CAPABILITIES: DashScopeModelCapabilities = {
    model: "unknown",
    kind: "unknown",
    operations: ["generate", "edit"],
    requestModes: ["sync", "async"],
};

/** Known models use documented constraints; unknown models remain pass-through capable. */
export function getDashScopeModelCapabilities(model: string): DashScopeModelCapabilities {
    const normalized = normalizeModelName(model);
    const exact = MODEL_CAPABILITIES[normalized];
    if (exact) return exact;
    const discovered = DISCOVERED_CAPABILITIES.get(normalized);
    if (discovered) return discovered;
    if (/^(qwen3-?vl|qwen-vl)/i.test(normalized)) return visionProfile(normalized);
    return { ...UNKNOWN_IMAGE_CAPABILITIES, model: normalized };
}

/** The provider's catalog can enrich unknown profiles but never overwrite documented limits. */
export function registerDashScopeModelDescriptors(descriptors: DashScopeModelDescriptor[]) {
    descriptors.forEach((descriptor) => {
        const model = normalizeModelName(descriptor.model);
        if (!model || MODEL_CAPABILITIES[model]) return;
        const requestModalities = descriptor.inference_metadata?.request_modality || [];
        const responseModalities = descriptor.inference_metadata?.response_modality || [];
        const capabilityCodes = descriptor.capabilities || [];
        const isImage = responseModalities.some((item) => item.toLowerCase() === "image") || capabilityCodes.some((item) => item.toUpperCase() === "IG");
        const isVision = responseModalities.some((item) => item.toLowerCase() === "text") && (requestModalities.some((item) => item.toLowerCase() === "image") || capabilityCodes.some((item) => item.toUpperCase() === "VU"));
        if (!isImage && !isVision) return;
        const supportsImageInput = requestModalities.some((item) => item.toLowerCase() === "image");
        DISCOVERED_CAPABILITIES.set(model, {
            model,
            kind: isImage ? "image" : "vision",
            operations: isImage ? ["generate", ...(supportsImageInput || requestModalities.length === 0 ? ["edit" as const] : [])] : ["vision"],
            requestModes: isImage ? ["sync", "async"] : ["sync"],
        });
    });
}

export function normalizeModelName(model: string) {
    const value = model.trim();
    const separator = value.lastIndexOf("::");
    return (separator >= 0 ? value.slice(separator + 2) : value).toLowerCase();
}

export function isDashScopeImageModel(model: string) {
    return getDashScopeModelCapabilities(model).kind === "image";
}

export function isDashScopeVisionModel(model: string) {
    return getDashScopeModelCapabilities(model).kind === "vision";
}

function imageProfile(model: string, maxReferences: number, maxOutputs: number, defaults: Record<string, unknown>, maxSequentialOutputs?: number): DashScopeModelCapabilities {
    return { model, kind: "image", operations: ["generate", "edit"], requestModes: ["sync", "async"], maxReferences, maxOutputs, ...(maxSequentialOutputs ? { maxSequentialOutputs } : {}), defaults };
}

function visionProfile(model: string): DashScopeModelCapabilities {
    return { model, kind: "vision", operations: ["vision"], requestModes: ["sync"] };
}
