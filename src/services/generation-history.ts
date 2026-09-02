import localforage from "localforage";
import { nanoid } from "nanoid";

import type { ReferenceImage } from "@/types/image";
import { deleteStoredImages, resolveImageUrl, uploadImage } from "@/services/image-storage";

export type HistoryKind = "image" | "video";
export type HistoryStatus = "success" | "partial" | "failed";

export type HistoryImage = {
    id: string;
    dataUrl: string;
    storageKey?: string;
    width?: number;
    height?: number;
    bytes?: number;
    mimeType?: string;
};

export type GenerationHistoryRecord = {
    id: string;
    kind: HistoryKind;
    createdAt: number;
    title: string;
    prompt: string;
    taskId?: string;
    taskFamily?: string;
    provider?: string;
    model?: string;
    status: HistoryStatus;
    images: HistoryImage[];
    references?: ReferenceImage[];
    error?: string;
    metadata?: Record<string, unknown>;
};

const historyStore = localforage.createInstance({ name: "infinite-canvas", storeName: "generation_history" });

export async function recordImageGeneration(input: Omit<GenerationHistoryRecord, "id" | "kind" | "createdAt" | "images"> & { images: HistoryImage[] }) {
    const images = await Promise.all(input.images.map(storeHistoryImage));
    const record: GenerationHistoryRecord = {
        ...input,
        id: nanoid(),
        kind: "image",
        createdAt: Date.now(),
        images: images.map((image) => ({ ...image, dataUrl: "" })),
        references: serializeReferences(input.references),
    };
    await historyStore.setItem(record.id, record);
    return hydrateHistoryRecord(record);
}

export async function listGenerationHistory(kind?: HistoryKind) {
    const records: GenerationHistoryRecord[] = [];
    await historyStore.iterate<GenerationHistoryRecord, void>((value) => {
        if (!value || typeof value !== "object") return;
        if (!kind || value.kind === kind) records.push(value);
    });
    const hydrated = await Promise.all(records.map(hydrateHistoryRecord));
    return hydrated.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getGenerationHistory(id: string) {
    const record = await historyStore.getItem<GenerationHistoryRecord>(id);
    return record ? hydrateHistoryRecord(record) : null;
}

export async function removeGenerationHistory(ids: string[]) {
    const uniqueIds = [...new Set(ids.filter(Boolean))];
    const records = await Promise.all(uniqueIds.map((id) => historyStore.getItem<GenerationHistoryRecord>(id)));
    const outputKeys = records.flatMap((record) => (record?.images || []).map((image) => image.storageKey).filter((key): key is string => Boolean(key)));
    await Promise.all([deleteStoredImages(outputKeys), ...uniqueIds.map((id) => historyStore.removeItem(id))]);
}

export async function clearGenerationHistory(kind?: HistoryKind) {
    const records = await listGenerationHistory(kind);
    await removeGenerationHistory(records.map((record) => record.id));
    return records.length;
}

export async function getGenerationHistoryCount(kind?: HistoryKind) {
    return (await listGenerationHistory(kind)).length;
}

async function storeHistoryImage(image: HistoryImage) {
    // History owns its own copy. Never reuse an asset/project storage key: a
    // later history cleanup must not delete media still referenced elsewhere.
    const sourceUrl = image.dataUrl || (image.storageKey ? await resolveImageUrl(image.storageKey) : "");
    if (!sourceUrl) throw new Error("生成结果图片不可用");
    const stored = await uploadImage(sourceUrl);
    return {
        ...image,
        dataUrl: stored.url,
        storageKey: stored.storageKey,
        width: image.width || stored.width,
        height: image.height || stored.height,
        bytes: image.bytes || stored.bytes,
        mimeType: image.mimeType || stored.mimeType,
    };
}

async function hydrateHistoryRecord(record: GenerationHistoryRecord): Promise<GenerationHistoryRecord> {
    const images = await Promise.all((record.images || []).map(async (image) => ({ ...image, dataUrl: await resolveImageUrl(image.storageKey, image.dataUrl) })));
    const references = await Promise.all((record.references || []).map(async (reference) => ({ ...reference, dataUrl: await resolveImageUrl(reference.storageKey, reference.dataUrl) })));
    return { ...record, images, references };
}

function serializeReferences(references: ReferenceImage[] | undefined) {
    return references?.map((reference) => ({ ...reference, dataUrl: reference.storageKey ? "" : reference.dataUrl }));
}
