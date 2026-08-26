import { requestEdit, requestGeneration } from "@/services/api/image";
import type { AiConfig } from "@/stores/use-config-store";
import type { ModelAdapter } from "@/domain/generation/model-adapter";

/** First adapter for the existing normalized image API. Provider-specific APIs stay behind this seam. */
export function createImageApiAdapter(config: AiConfig): ModelAdapter {
    const model = config.imageModel || config.model;
    return {
        id: `image-api:${model}`,
        capabilities: { operations: ["generate", "edit"], maxReferences: 10 },
        run: async (input) => {
            const requestConfig = { ...config, model, imageModel: model, size: input.size, count: String(input.count), quality: input.quality || config.quality, background: input.background || config.background };
            const images = input.references.length ? await requestEdit(requestConfig, input.prompt, input.references, undefined, { signal: input.signal }) : await requestGeneration(requestConfig, input.prompt, { signal: input.signal });
            return { images };
        },
    };
}
