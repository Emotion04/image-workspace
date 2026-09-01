import { requestEdit, requestGeneration } from "@/services/api/image";
import type { AiConfig } from "@/stores/use-config-store";
import type { ModelAdapter } from "@/domain/generation/model-adapter";
import { isDashScopeRetryableError } from "@/services/api/dashscope";
import { getDashScopeModelCapabilities } from "@/services/api/dashscope-capabilities";

/** First adapter for the existing normalized image API. Provider-specific APIs stay behind this seam. */
export function createImageApiAdapter(config: AiConfig): ModelAdapter {
    const model = config.imageModel || config.model;
    const normalizedModel = model.toLowerCase();
    const capabilities = config.apiFormat === "dashscope" ? getDashScopeModelCapabilities(model) : undefined;
    const maxReferences = capabilities?.maxReferences ?? (config.apiFormat === "dashscope" ? undefined : 10);
    return {
        id: `image-api:${model}`,
        capabilities: {
            operations: capabilities?.operations.filter((operation): operation is "generate" | "edit" => operation === "generate" || operation === "edit") || (normalizedModel.includes("z-image-turbo") ? ["generate"] : ["generate", "edit"]),
            ...(maxReferences === undefined ? {} : { maxReferences }),
            ...(capabilities?.maxOutputs === undefined ? {} : { maxOutputs: capabilities.maxOutputs }),
            ...(capabilities?.maxSequentialOutputs === undefined ? {} : { maxSequentialOutputs: capabilities.maxSequentialOutputs }),
        },
        validate: (input) => {
            if (capabilities?.kind === "vision") return "当前选择的是视觉理解模型，请在图像模型设置中选择生图模型";
            if (capabilities?.operations && !capabilities.operations.includes(input.operation)) return `当前模型不支持${input.operation === "edit" ? "参考图编辑" : "文生图"}`;
            if (maxReferences !== undefined && input.references.length > maxReferences) return `当前模型最多支持 ${maxReferences} 张参考图`;
            const outputLimit = input.providerParameters?.enable_sequential === true ? capabilities?.maxSequentialOutputs || capabilities?.maxOutputs : capabilities?.maxOutputs;
            if (outputLimit !== undefined && input.count > outputLimit) return `当前模型最多生成 ${outputLimit} 张图片`;
            return undefined;
        },
        run: async (input) => {
            const requestConfig = { ...config, model, imageModel: model, size: input.size, count: String(input.count), quality: input.quality || config.quality, background: input.background || config.background };
            const options = { signal: input.signal, mode: input.requestMode, providerParameters: input.providerParameters, onStatus: input.onStatus };
            const images = input.references.length ? await requestEdit(requestConfig, input.prompt, input.references, undefined, options) : await requestGeneration(requestConfig, input.prompt, options);
            return { images };
        },
        ...(config.apiFormat === "dashscope" ? { isRetryableError: isDashScopeRetryableError } : {}),
    };
}
