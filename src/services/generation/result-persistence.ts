import { uploadImage } from "@/services/image-storage";
import type { ModelImage } from "@/domain/generation/model-adapter";

type ImageAssetWriter = (asset: {
    kind: "image";
    title: string;
    coverUrl: string;
    tags: string[];
    source: string;
    data: { dataUrl: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string };
    metadata: Record<string, unknown>;
    origin?: "generated" | "derived";
    lineage?: { taskId?: string; provider?: string; model?: string; sourceAssetIds?: string[] };
}) => string;

export function createAssetResultPersistence({ addAsset, title, tags = [], source = "生图工作流", metadata = {}, lineage }: { addAsset: ImageAssetWriter; title: (index: number) => string; tags?: string[]; source?: string; metadata?: Record<string, unknown>; lineage?: { taskId?: string; provider?: string; model?: string; sourceAssetIds?: string[] } }) {
    return {
        persist: async ({ images }: { images: ModelImage[] }) => {
            const persisted = await Promise.all(
                images.map(async (image, index) => {
                    const stored = await uploadImage(image.dataUrl);
                    addAsset({
                        kind: "image",
                        title: title(index),
                        coverUrl: stored.url,
                        tags,
                        source,
                        origin: "generated",
                        lineage,
                        data: { dataUrl: stored.url, storageKey: stored.storageKey, width: stored.width, height: stored.height, bytes: stored.bytes, mimeType: stored.mimeType },
                        metadata,
                    });
                    return { ...image, dataUrl: stored.url, storageKey: stored.storageKey, width: stored.width, height: stored.height, bytes: stored.bytes, mimeType: stored.mimeType };
                }),
            );
            return persisted;
        },
    };
}
