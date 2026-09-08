import { requestImageQuestion, type AiTextMessage } from "@/services/api/image";
import type { AiConfig } from "@/stores/use-config-store";
import { isServerExecutionRuntime } from "@/constant/runtime-config";

export type { AiTextMessage } from "@/services/api/image";

/** Shared vision entry point. Provider/runtime details remain in the API transport. */
export async function analyzeImage(config: AiConfig, messages: AiTextMessage[], onDelta: (text: string) => void = () => undefined, signal?: AbortSignal) {
    if (isServerExecutionRuntime()) throw new Error("服务器版暂未启用视觉理解任务，请先直接输入补充要求");
    return requestImageQuestion(config, messages, onDelta, { signal });
}
