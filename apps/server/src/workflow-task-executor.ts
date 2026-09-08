import { executeWorkflow, executionWorkflowForTask, getTaskDefinition, type ModelImage, type ServerTaskProgress, type ServerTaskRecord, type ServerTaskResult } from "@denim-studio/core";

import { LocalMediaStore } from "./media-store.js";
import { ServerProviderGateway } from "./provider-gateway.js";
import type { ServerTaskExecutor } from "./task-queue.js";

/** Bridges durable server tasks to the one shared workflow executor. */
export function createWorkflowTaskExecutor(mediaStore: LocalMediaStore, providers: ServerProviderGateway): ServerTaskExecutor {
    return async (task, signal, report) => {
        const definition = getTaskDefinition(task.taskId);
        if (!definition) throw new Error(`未知任务：${task.taskId}`);
        const resolved = providers.resolve(definition, task.providerId || task.submission.providerId);
        const references = await restoreReferences(task, mediaStore);
        const workflow = executionWorkflowForTask(definition);
        const execution = await executeWorkflow({
            preset: workflow,
            prompt: task.submission.prompt,
            promptMode: task.submission.promptMode,
            references,
            adapter: resolved.adapter,
            count: task.submission.count,
            size: task.submission.size,
            quality: task.submission.quality,
            background: task.submission.background,
            requestMode: task.submission.requestMode,
            providerParameters: task.submission.providerParameters,
            signal,
            onProgress: (progress) => report(toServerProgress(progress)),
            persistence: {
                persist: async ({ images, signal: persistenceSignal }) => persistGeneratedImages(images, mediaStore, persistenceSignal),
            },
        });
        if (execution.status === "canceled") throw new DOMException("请求已取消", "AbortError");
        if (execution.status !== "success") {
            const error = new Error(execution.error || "工作流执行失败") as Error & Record<string, unknown>;
            if (execution.errorDetails) Object.assign(error, execution.errorDetails);
            throw error;
        }
        return {
            images: execution.images,
            prompt: execution.prompt,
            adapterId: execution.adapterId,
            attempts: execution.attempts,
            durationMs: execution.durationMs,
        } satisfies ServerTaskResult;
    };
}

async function restoreReferences(task: ServerTaskRecord, mediaStore: LocalMediaStore) {
    return Promise.all(
        task.submission.references.map(async (reference) => {
            const storageKey = reference.storageKey;
            if (!storageKey) throw new Error("任务参考图已缺失，无法继续执行");
            return { ...reference, dataUrl: await mediaStore.readDataUrl(storageKey) };
        }),
    );
}

async function persistGeneratedImages(images: ModelImage[], mediaStore: LocalMediaStore, signal?: AbortSignal) {
    const storedIds: string[] = [];
    try {
        const persisted = [];
        for (const image of images) {
            if (signal?.aborted) throw new DOMException("请求已取消", "AbortError");
            const stored = await mediaStore.saveImageSource(image.dataUrl);
            storedIds.push(stored.id);
            persisted.push({
                ...image,
                id: stored.id,
                dataUrl: stored.url,
                storageKey: stored.id,
                mimeType: stored.mimeType,
                bytes: stored.bytes,
            });
        }
        if (signal?.aborted) throw new DOMException("请求已取消", "AbortError");
        return persisted;
    } catch (error) {
        await mediaStore.remove(storedIds);
        throw error;
    }
}

function toServerProgress(progress: { phase: "validating" | "queued" | "running" | "persisting" | "completed"; attempt: number; maxAttempts: number; message: string }): ServerTaskProgress {
    return {
        phase: progress.phase,
        message: progress.message,
        attempt: progress.attempt,
        maxAttempts: progress.maxAttempts,
        updatedAt: Date.now(),
    };
}
