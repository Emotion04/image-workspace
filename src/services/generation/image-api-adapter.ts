import { requestEdit, requestGeneration } from "@/services/api/image";
import type { AiConfig } from "@/stores/use-config-store";
import type { ModelAdapter, ModelAdapterInput, ModelImage } from "@/domain/generation/model-adapter";
import { isDashScopeRetryableError } from "@/services/api/dashscope";
import { getDashScopeModelCapabilities } from "@/services/api/dashscope-capabilities";
import { isServerExecutionRuntime } from "@/constant/runtime-config";
import { createServerTaskAdapter } from "@/services/server-task-client";
import { executeWorkflow } from "@/domain/workflows/expert-workflow-executor";
import { executionWorkflowForTask, getTaskDefinition } from "@/domain/tasks/task-registry";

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
            const images = input.references.length ? await requestEdit(requestConfig, input.prompt, input.references, input.mask, options) : await requestGeneration(requestConfig, input.prompt, options);
            return { images };
        },
        ...(config.apiFormat === "dashscope" ? { isRetryableError: isDashScopeRetryableError } : {}),
    };
}

/** Runtime-neutral image entry point for pages that need one image operation. */
export async function runImageGeneration(
    config: AiConfig,
    prompt: string,
    options: Omit<Partial<ModelAdapterInput>, "operation" | "prompt" | "references" | "count" | "size"> & { references?: ModelAdapterInput["references"]; count?: number; size?: string } = {},
): Promise<ModelImage[]> {
    const references = options.references || [];
    if (isServerExecutionRuntime() && options.mask) throw new Error("服务器模式暂不支持蒙版编辑");
    const adapter = isServerExecutionRuntime() ? createServerTaskAdapter({ taskId: "free-generation" }) : createImageApiAdapter(config);
    const task = getTaskDefinition("free-generation");
    const startedAt = Date.now();
    const result = await executeWorkflow({
        preset: executionWorkflowForTask(task),
        prompt,
        promptMode: "direct",
        references,
        mask: options.mask,
        adapter,
        count: options.count ?? Math.max(1, Math.min(15, Math.floor(Math.abs(Number(config.count)) || 1))),
        size: options.size || config.size || "1:1",
        quality: options.quality || config.quality,
        background: options.background || config.background,
        requestMode: options.requestMode,
        providerParameters: options.providerParameters,
        signal: options.signal,
        onProgress: (progress) => options.onStatus?.({ state: progress.message, elapsedMs: Date.now() - startedAt }),
    });
    if (result.status === "canceled") throw new DOMException("请求已取消", "AbortError");
    if (result.status !== "success") {
        const error = new Error(result.error || "生成失败") as Error & Record<string, unknown>;
        if (result.errorDetails) Object.assign(error, result.errorDetails);
        throw error;
    }
    return result.images;
}
