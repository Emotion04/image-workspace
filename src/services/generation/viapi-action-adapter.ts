import { nanoid } from "nanoid";

import type { ModelAdapter } from "@/domain/generation/model-adapter";
import { imageToDataUrl } from "@/services/image-storage";
import type { ReferenceImage } from "@/types/image";

export type ViapiActionId = "segment-cloth" | "segment-commodity" | "segment-body" | "image-resize" | "super-resolution" | "remove-watermark";

const ACTION_LABELS: Record<ViapiActionId, string> = {
    "segment-cloth": "服饰分割",
    "segment-commodity": "商品分割",
    "segment-body": "人体分割",
    "image-resize": "智能裁剪",
    "super-resolution": "超分辨率",
    "remove-watermark": "去除水印",
};

export function createViapiActionAdapter(actionId: ViapiActionId): ModelAdapter {
    const label = ACTION_LABELS[actionId];
    return {
        id: `viapi:${actionId}`,
        capabilities: { operations: ["edit"], maxReferences: 1, maxOutputs: 1 },
        validate: (input) => {
            if (input.references.length !== 1) return `${label}需要 1 张参考图`;
            if (!window.denimNative?.viapiRequest) return "阿里视觉能力需要在桌面版中运行";
            return undefined;
        },
        run: async (input) => {
            const reference = input.references[0] as ReferenceImage | undefined;
            if (!reference || !window.denimNative?.viapiRequest) throw new Error("阿里视觉能力需要在桌面版中运行");
            const inputDataUrl = await imageToDataUrl(reference);
            const requestId = nanoid();
            const response = await window.denimNative.viapiRequest({
                requestId,
                actionId,
                inputDataUrl,
                options: input.providerParameters,
                timeoutMs: 120000,
            });
            const imageUrl = response.data?.imageUrl;
            if (!imageUrl) throw new Error("阿里视觉接口未返回图片");
            const dataUrl = await imageToDataUrl({ dataUrl: imageUrl });
            input.onStatus?.({ taskId: response.data?.requestId || requestId, state: "completed", elapsedMs: 0 });
            return { images: [{ id: nanoid(), dataUrl }], requestId: response.data?.requestId || requestId };
        },
    };
}
