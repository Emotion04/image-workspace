import type { ModelAdapter, TaskDefinition } from "@denim-studio/core";

import type { ServerConfig, ServerProviderId } from "./config.js";
import { createDashScopeAdapter } from "./providers/dashscope-adapter.js";
import { createOpenAiCompatibleAdapter } from "./providers/openai-compatible-adapter.js";
import { createViapiAdapter, type ViapiActionId } from "./providers/viapi-adapter.js";

export type ResolvedProvider = {
    providerId: ServerProviderId | "viapi";
    adapter: ModelAdapter;
};

/** Chooses a provider Adapter without exposing credentials to API callers. */
export class ServerProviderGateway {
    constructor(private readonly config: ServerConfig) {}

    resolve(task: TaskDefinition, requestedProviderId?: string): ResolvedProvider {
        if (task.family === "alibaba") {
            if (!task.actionId || !isViapiActionId(task.actionId)) throw new Error("当前阿里视觉任务缺少可执行动作");
            return { providerId: "viapi", adapter: createViapiAdapter(task.actionId, this.config.viapi) };
        }

        const providerId = normalizeProviderId(requestedProviderId) || this.config.defaultProviderId;
        if (providerId === "dashscope" && this.config.dashscope) {
            return { providerId, adapter: createDashScopeAdapter(this.config.dashscope) };
        }
        if (providerId === "openai-compatible" && this.config.openAiCompatible) {
            return { providerId, adapter: createOpenAiCompatibleAdapter(this.config.openAiCompatible) };
        }
        if (!this.config.defaultProviderId) throw new Error("服务器尚未配置图像模型，请设置 DASHSCOPE_API_KEY 或 OPENAI_COMPATIBLE_API_KEY");
        throw new Error(`服务器没有可用的模型渠道：${requestedProviderId || providerId || "未选择"}`);
    }

    status() {
        return {
            dashscope: Boolean(this.config.dashscope),
            openAiCompatible: Boolean(this.config.openAiCompatible),
            viapi: Boolean(this.config.viapi.accessKeyId && this.config.viapi.accessKeySecret),
            defaultProviderId: this.config.defaultProviderId || null,
        };
    }
}

function normalizeProviderId(value: string | undefined): ServerProviderId | undefined {
    if (value === "dashscope") return value;
    if (value === "openai-compatible" || value === "openai") return "openai-compatible";
    return undefined;
}

function isViapiActionId(value: string): value is ViapiActionId {
    return ["segment-cloth", "segment-commodity", "segment-body", "image-resize", "super-resolution", "remove-watermark"].includes(value);
}
