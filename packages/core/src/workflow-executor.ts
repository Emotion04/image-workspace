import type { ModelAdapter, ModelAdapterInput, ModelErrorDetails, ModelImage } from "./model-adapter.js";
import type { ReferenceImage } from "./reference-image.js";
import type { WorkflowDefinition } from "./workflow-definition.js";

export type WorkflowPromptMode = "workflow" | "library" | "direct" | "expert";

export type WorkflowProgress = {
    phase: "validating" | "queued" | "running" | "persisting" | "completed";
    attempt: number;
    maxAttempts: number;
    message: string;
};

export type WorkflowRetryPolicy = {
    maxAttempts: number;
    baseDelayMs: number;
    maxDelayMs: number;
};

export type WorkflowPersistenceContext = {
    preset: WorkflowDefinition;
    prompt: string;
    references: ReferenceImage[];
    images: ModelImage[];
    adapterId: string;
    signal?: AbortSignal;
};

export type WorkflowPersistence = {
    persist: (context: WorkflowPersistenceContext) => Promise<ModelImage[] | void>;
};

export type WorkflowInput = {
    preset: WorkflowDefinition;
    prompt?: string;
    promptMode?: WorkflowPromptMode;
    references: ReferenceImage[];
    mask?: ReferenceImage;
    adapter: ModelAdapter;
    count?: number;
    size?: string;
    quality?: string;
    background?: string;
    requestMode?: "sync" | "async";
    providerParameters?: Record<string, unknown>;
    retry?: Partial<WorkflowRetryPolicy>;
    persistence?: WorkflowPersistence;
    signal?: AbortSignal;
    onProgress?: (progress: WorkflowProgress) => void;
};

export type WorkflowResult = {
    status: "success" | "failed" | "canceled";
    images: ModelImage[];
    prompt: string;
    presetId: string;
    adapterId: string;
    attempts: number;
    startedAt: number;
    durationMs: number;
    error?: string;
    errorDetails?: ModelErrorDetails;
};

const DEFAULT_RETRY: WorkflowRetryPolicy = { maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 5000 };

export function composeWorkflowPrompt({ preset, prompt = "", promptMode = "workflow" }: Pick<WorkflowInput, "preset" | "prompt" | "promptMode">) {
    const value = prompt.trim();
    if (promptMode === "direct") return value;
    if (promptMode === "library") {
        const workflowContext = `执行“${preset.name}”工作流。处理阶段：${preset.stages.join("、")}。`;
        return [workflowContext, value ? `提示词库要求：${value}` : ""].filter(Boolean).join("\n\n");
    }
    return [preset.prompt, value].filter(Boolean).join("\n\n补充要求：");
}

export async function executeWorkflow(input: WorkflowInput): Promise<WorkflowResult> {
    const startedAt = Date.now();
    const retry = normalizeRetryPolicy(input.retry);
    const prompt = composeWorkflowPrompt(input);
    const references = input.references || [];
    const count = clampInteger(input.count ?? 1, 1, 15);
    const size = input.size?.trim() || "1:1";
    const operation = references.length ? "edit" : "generate";
    const progress = input.onProgress || (() => undefined);
    progress({ phase: "validating", attempt: 0, maxAttempts: retry.maxAttempts, message: "正在检查工作流输入" });

    const validationError = validateInput(input.preset, references, prompt);
    if (validationError) return failedResult(input, prompt, startedAt, 0, validationError);
    let currentAttempt = 0;
    const adapterInput = {
        operation,
        prompt,
        references,
        mask: input.mask,
        count,
        size,
        quality: input.quality,
        background: input.background,
        requestMode: input.requestMode,
        providerParameters: input.providerParameters,
        onStatus: (status: { taskId?: string; state: string; elapsedMs: number }) => progress({ phase: "running", attempt: currentAttempt || 1, maxAttempts: retry.maxAttempts, message: status.taskId ? `模型任务 ${status.state}` : status.state }),
        signal: input.signal,
    } satisfies ModelAdapterInput;
    if (input.adapter.capabilities?.operations && !input.adapter.capabilities.operations.includes(operation)) return failedResult(input, prompt, startedAt, 0, `当前模型不支持${operation === "edit" ? "参考图编辑" : "文生图"}`);
    if (input.adapter.capabilities?.maxReferences !== undefined && references.length > input.adapter.capabilities.maxReferences) return failedResult(input, prompt, startedAt, 0, `当前模型最多支持 ${input.adapter.capabilities.maxReferences} 张参考图`);
    const outputLimit = input.providerParameters?.enable_sequential === true ? input.adapter.capabilities?.maxSequentialOutputs || input.adapter.capabilities?.maxOutputs : input.adapter.capabilities?.maxOutputs;
    if (outputLimit !== undefined && count > outputLimit) return failedResult(input, prompt, startedAt, 0, `当前模型最多生成 ${outputLimit} 张图片`);
    const adapterValidationError = input.adapter.validate?.(adapterInput);
    if (adapterValidationError) return failedResult(input, prompt, startedAt, 0, adapterValidationError);
    if (input.signal?.aborted) return canceledResult(input, prompt, startedAt, 0);

    let lastError = "生成失败";
    let lastErrorDetails: ModelErrorDetails | undefined;
    for (let attempt = 1; attempt <= retry.maxAttempts; attempt += 1) {
        currentAttempt = attempt;
        if (input.signal?.aborted) return canceledResult(input, prompt, startedAt, attempt - 1);
        progress({ phase: "running", attempt, maxAttempts: retry.maxAttempts, message: attempt === 1 ? "正在调用模型" : `正在第 ${attempt} 次重试` });
        let result;
        try {
            result = await input.adapter.run(adapterInput);
            if (!result.images.length) throw new Error("模型没有返回图片");
        } catch (error) {
            if (isAbortError(error) || input.signal?.aborted) return canceledResult(input, prompt, startedAt, attempt);
            lastError = error instanceof Error ? error.message : String(error);
            lastErrorDetails = readErrorDetails(error);
            const canRetry = attempt < retry.maxAttempts && (input.adapter.isRetryableError ? input.adapter.isRetryableError(error) : defaultRetryableError(error));
            if (!canRetry) break;
            progress({ phase: "queued", attempt, maxAttempts: retry.maxAttempts, message: `请求失败，将在稍后重试：${lastError}` });
            try {
                await wait(backoffMs(retry, attempt), input.signal);
            } catch (delayError) {
                if (isAbortError(delayError) || input.signal?.aborted) return canceledResult(input, prompt, startedAt, attempt);
                return failedResult(input, prompt, startedAt, attempt, delayError instanceof Error ? delayError.message : String(delayError));
            }
            continue;
        }
        let images = result.images.slice(0, count);
        if (input.persistence) {
            progress({ phase: "persisting", attempt, maxAttempts: retry.maxAttempts, message: "正在保存生成结果" });
            try {
                images = (await input.persistence.persist({ preset: input.preset, prompt, references, images, adapterId: input.adapter.id, signal: input.signal })) || images;
            } catch (error) {
                return failedResult(input, prompt, startedAt, attempt, `生成成功，但保存结果失败：${error instanceof Error ? error.message : String(error)}`);
            }
        }
        progress({ phase: "completed", attempt, maxAttempts: retry.maxAttempts, message: "工作流已完成" });
        return { status: "success", images, prompt, presetId: input.preset.id, adapterId: input.adapter.id, attempts: attempt, startedAt, durationMs: Date.now() - startedAt };
    }
    return failedResult(input, prompt, startedAt, retry.maxAttempts, lastError, lastErrorDetails);
}

function validateInput(preset: WorkflowDefinition, references: ReferenceImage[], prompt: string) {
    if (!prompt.trim()) return "请输入生成要求";
    if (preset.inputPolicy === "reference-image" && references.length !== 1) return "当前功能需要恰好 1 张参考图";
    if (preset.inputPolicy === "reference-images" && references.length < 1) return "当前功能至少需要 1 张参考图";
    return "";
}

function normalizeRetryPolicy(value?: Partial<WorkflowRetryPolicy>): WorkflowRetryPolicy {
    return {
        maxAttempts: clampInteger(value?.maxAttempts ?? DEFAULT_RETRY.maxAttempts, 1, 5),
        baseDelayMs: clampInteger(value?.baseDelayMs ?? DEFAULT_RETRY.baseDelayMs, 0, 30000),
        maxDelayMs: clampInteger(value?.maxDelayMs ?? DEFAULT_RETRY.maxDelayMs, 0, 120000),
    };
}

function defaultRetryableError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (isAbortError(error)) return false;
    if (/\b(400|401|403|404)\b|鉴权|权限|api.?key|unsupported|不支持|请输入|需要参考图|没有返回图片/.test(message.toLowerCase())) return false;
    return true;
}

function backoffMs(policy: WorkflowRetryPolicy, attempt: number) {
    const exponential = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** Math.max(0, attempt - 1));
    return Math.round(exponential * (0.8 + Math.random() * 0.4));
}

function wait(ms: number, signal?: AbortSignal) {
    if (!ms) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
        const timer = globalThis.setTimeout(resolve, ms);
        signal?.addEventListener(
            "abort",
            () => {
                globalThis.clearTimeout(timer);
                reject(new Error("请求已取消"));
            },
            { once: true },
        );
    });
}

function clampInteger(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, Math.floor(Math.abs(value) || min)));
}

function isAbortError(error: unknown) {
    return (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError") || (error instanceof Error && /取消|abort/i.test(error.message));
}

function failedResult(input: WorkflowInput, prompt: string, startedAt: number, attempts: number, error: string, errorDetails?: ModelErrorDetails): WorkflowResult {
    return { status: "failed", images: [], prompt, presetId: input.preset.id, adapterId: input.adapter.id, attempts, startedAt, durationMs: Date.now() - startedAt, error, ...(errorDetails ? { errorDetails } : {}) };
}

function canceledResult(input: WorkflowInput, prompt: string, startedAt: number, attempts: number): WorkflowResult {
    return { status: "canceled", images: [], prompt, presetId: input.preset.id, adapterId: input.adapter.id, attempts, startedAt, durationMs: Date.now() - startedAt, error: "请求已取消" };
}

function readErrorDetails(error: unknown): ModelErrorDetails | undefined {
    if (!error || typeof error !== "object") return undefined;
    const value = error as Record<string, unknown>;
    const details: ModelErrorDetails = {};
    if (typeof value.provider === "string" && value.provider.trim()) details.provider = value.provider.trim().slice(0, 120);
    if (typeof value.status === "number" && Number.isFinite(value.status)) details.status = value.status;
    if (typeof value.code === "string" && value.code.trim()) details.code = value.code.trim().slice(0, 160);
    if (typeof value.requestId === "string" && value.requestId.trim()) details.requestId = value.requestId.trim().slice(0, 200);
    if (typeof value.endpoint === "string" && value.endpoint.trim()) details.endpoint = value.endpoint.split(/[?#]/, 1)[0].trim().slice(0, 500);
    if (typeof value.retryable === "boolean") details.retryable = value.retryable;
    return Object.keys(details).length ? details : undefined;
}

/** Compatibility aliases for persisted canvas plugins and older integrations. */
export type ExpertWorkflowInput = WorkflowInput;
export type ExpertWorkflowResult = WorkflowResult;
export const composeExpertPrompt = composeWorkflowPrompt;
export const executeExpertWorkflow = executeWorkflow;
