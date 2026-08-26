import type { ReferenceImage } from "@/types/image";

export type ModelOperation = "generate" | "edit";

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
    count: number;
    size: string;
    quality?: string;
    background?: string;
    signal?: AbortSignal;
};

export type ModelAdapterResult = {
    images: ModelImage[];
    requestId?: string;
    usage?: Record<string, unknown>;
};

/**
 * A provider adapter owns all provider-specific mechanics: HTTP shape, polling,
 * multipart uploads, streaming, and provider error classification.
 */
export type ModelAdapter = {
    id: string;
    capabilities?: {
        operations?: ModelOperation[];
        maxReferences?: number;
    };
    validate?: (input: ModelAdapterInput) => string | void;
    run: (input: ModelAdapterInput) => Promise<ModelAdapterResult>;
    isRetryableError?: (error: unknown) => boolean;
};
