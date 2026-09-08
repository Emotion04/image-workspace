import { randomUUID } from "node:crypto";

import { normalizeServerTaskError, type ServerTaskError, type ServerTaskProgress, type ServerTaskRecord, type ServerTaskResult } from "@denim-studio/core";
import { SqliteTaskStore } from "./task-store.js";

export type ServerTaskExecutor = (task: ServerTaskRecord, signal: AbortSignal, report: (progress: ServerTaskProgress) => void) => Promise<ServerTaskResult>;

export class PersistentTaskQueue {
    private readonly queued = new Set<string>();
    private readonly controllers = new Map<string, { executionId: string; controller: AbortController }>();
    private active = 0;

    constructor(
        private readonly taskStore: SqliteTaskStore,
        private readonly executor: ServerTaskExecutor,
        private readonly concurrency: number,
    ) {}

    start() {
        this.taskStore.markInterruptedRunningTasks();
        this.taskStore.queuedIds().forEach((id) => this.enqueue(id));
    }

    enqueue(id: string) {
        const task = this.taskStore.get(id);
        if (!task || task.status !== "queued" || this.queued.has(id) || this.controllers.has(id)) return false;
        this.queued.add(id);
        void this.pump();
        return true;
    }

    cancel(id: string) {
        const task = this.taskStore.get(id);
        if (!task || task.status === "succeeded" || task.status === "failed" || task.status === "canceled") return task;
        if (task.status === "queued") {
            this.queued.delete(id);
            return this.taskStore.update(id, {
                status: "canceled",
                executionId: undefined,
                error: canceledError(),
                completedAt: Date.now(),
                progress: { phase: "canceled", message: "任务已取消", updatedAt: Date.now() },
            });
        }
        const active = this.controllers.get(id);
        active?.controller.abort();
        return this.taskStore.update(
            id,
            {
                status: "canceled",
                executionId: undefined,
                error: canceledError(),
                completedAt: Date.now(),
                progress: { phase: "canceled", message: "任务已取消", updatedAt: Date.now() },
            },
            active ? { executionId: active.executionId } : undefined,
        );
    }

    retry(id: string) {
        const task = this.taskStore.get(id);
        if (!task || (task.status !== "failed" && task.status !== "canceled")) return null;
        // An aborted execution may still be unwinding its provider call. Detach
        // it from the current slot so the new attempt can be queued, while its
        // old callbacks remain harmless because they carry the old executionId.
        this.queued.delete(id);
        const active = this.controllers.get(id);
        active?.controller.abort();
        this.controllers.delete(id);
        const updated = this.taskStore.update(id, {
            status: "queued",
            executionId: undefined,
            error: undefined,
            result: undefined,
            startedAt: undefined,
            completedAt: undefined,
            progress: { phase: "queued", message: "等待服务器重新处理", updatedAt: Date.now() },
        });
        if (updated) this.enqueue(id);
        return updated;
    }

    private async pump() {
        while (this.active < this.concurrency) {
            const id = this.queued.values().next().value as string | undefined;
            if (!id) return;
            this.queued.delete(id);
            this.active += 1;
            void this.run(id).finally(() => {
                this.active -= 1;
                void this.pump();
            });
        }
    }

    private async run(id: string) {
        const queuedTask = this.taskStore.get(id);
        if (!queuedTask || queuedTask.status !== "queued") return;
        const executionId = randomUUID();
        const controller = new AbortController();
        this.controllers.set(id, { executionId, controller });
        const startedAt = Date.now();
        const started = this.taskStore.update(
            id,
            {
                status: "running",
                executionId,
                startedAt,
                progress: { phase: "running", message: "正在启动任务", updatedAt: startedAt },
            },
            { executionId: null },
        );
        if (!started) {
            this.removeController(id, executionId);
            return;
        }
        try {
            const task = this.taskStore.get(id);
            if (!task || task.executionId !== executionId) return;
            const result = await this.executor(task, controller.signal, (progress) => {
                this.taskStore.update(id, { progress: { ...progress, updatedAt: Date.now() } }, { executionId });
            });
            if (controller.signal.aborted) {
                this.taskStore.update(
                    id,
                    {
                        status: "canceled",
                        executionId: undefined,
                        error: canceledError(),
                        completedAt: Date.now(),
                        progress: { phase: "canceled", message: "任务已取消", updatedAt: Date.now() },
                    },
                    { executionId },
                );
                return;
            }
            this.taskStore.update(
                id,
                {
                    status: "succeeded",
                    executionId: undefined,
                    result,
                    error: undefined,
                    completedAt: Date.now(),
                    progress: { phase: "completed", message: "任务已完成", updatedAt: Date.now() },
                },
                { executionId },
            );
        } catch (error) {
            const canceled = controller.signal.aborted || isAbortError(error);
            this.taskStore.update(
                id,
                {
                    status: canceled ? "canceled" : "failed",
                    executionId: undefined,
                    error: canceled ? canceledError() : toTaskError(error),
                    completedAt: Date.now(),
                    progress: { phase: canceled ? "canceled" : "failed", message: canceled ? "任务已取消" : "任务执行失败", updatedAt: Date.now() },
                },
                { executionId },
            );
        } finally {
            this.removeController(id, executionId);
        }
    }

    private removeController(id: string, executionId: string) {
        if (this.controllers.get(id)?.executionId === executionId) this.controllers.delete(id);
    }
}

function isAbortError(error: unknown) {
    return error instanceof Error && /abort|取消/i.test(error.message);
}

function canceledError(): ServerTaskError {
    return { message: "任务已取消", code: "TASK_CANCELED", retryable: false };
}

function toTaskError(error: unknown): ServerTaskError {
    return normalizeServerTaskError(error);
}
