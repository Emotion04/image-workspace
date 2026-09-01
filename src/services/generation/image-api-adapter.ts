import { requestEdit, requestGeneration } from "@/services/api/image";
import type { AiConfig } from "@/stores/use-config-store";
import type { ModelAdapter } from "@/domain/generation/model-adapter";

/** First adapter for the existing normalized image API. Provider-specific APIs stay behind this seam. */
export function createImageApiAdapter(config: AiConfig): ModelAdapter {
    const model = config.imageModel || config.model;
    const normalizedModel = model.toLowerCase();
    const maxReferences = normalizedModel.includes("wan2.7") ? 9 : normalizedModel.includes("qwen-image") ? 3 : 10;
    return {
        id: `image-api:${model}`,
        capabilities: { operations: normalizedModel.includes("z-image-turbo") ? ["generate"] : ["generate", "edit"], maxReferences },
        validate: (input) => {
            if (input.operation === "edit" && normalizedModel.includes("z-image-turbo")) return "z-image-turbo 仅支持文生图";
            if (input.references.length > maxReferences) return `当前模型最多支持 ${maxReferences} 张参考图`;
            if (normalizedModel.includes("wan2.7") && input.count > (normalizedModel.includes("pro") ? 4 : 2)) return `当前模型最多生成 ${normalizedModel.includes("pro") ? 4 : 2} 张图片`;
            return undefined;
        },
        run: async (input) => {
            const requestConfig = { ...config, model, imageModel: model, size: input.size, count: String(input.count), quality: input.quality || config.quality, background: input.background || config.background };
            const images = input.references.length ? await requestEdit(requestConfig, input.prompt, input.references, undefined, { signal: input.signal }) : await requestGeneration(requestConfig, input.prompt, { signal: input.signal });
            return { images };
        },
    };
}
