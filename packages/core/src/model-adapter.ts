import type { ReferenceImage } from "./reference-image.js";

export type ModelOperation = "generate" | "edit";
export type ModelRequestMode = "sync" | "async";

/** Safe provider context that can cross a task/runtime boundary. */
export type ModelErrorDetails = {
    provider?: string;
    status?: number;
    code?: string;
    requestId?: string;
    endpoint?: string;
    retryable?: boolean;
};

export type ModelImage = {
    id: string;
    dataUrl: string;
    width?: number;
    height?: number;
    bytes?: number;
    mimeType?: string;
    storageKey?: string;
};

export type ModelAdapterInput = {
    operation: ModelOperation;
    prompt: string;
    references: ReferenceImage[];
    mask?: ReferenceImage;
    count: number;
    size: string;
    quality?: string;
    background?: string;
    requestMode?: ModelRequestMode;
    providerParameters?: Record<string, unknown>;
    onStatus?: (status: { taskId?: string; state: string; elapsedMs: number }) => void;
    signal?: AbortSignal;
};

export type ModelAdapterResult = {
    images: ModelImage[];
    requestId?: string;
    usage?: Record<string, unknown>;
};

export type ModelAdapter = {
    id: string;
    capabilities?: {
        operations?: ModelOperation[];
        maxReferences?: number;
        maxOutputs?: number;
        maxSequentialOutputs?: number;
    };
    validate?: (input: ModelAdapterInput) => string | void;
    run: (input: ModelAdapterInput) => Promise<ModelAdapterResult>;
    isRetryableError?: (error: unknown) => boolean;
};
