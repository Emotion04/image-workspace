import type { ServerTaskProgress, ServerTaskRecord, ServerTaskResult } from "@denim-studio/core";
import { SqliteTaskStore } from "./task-store.js";

export type ServerTaskExecutor = (task: ServerTaskRecord, signal: AbortSignal, report: (progress: ServerTaskProgress) => void) => Promise<ServerTaskResult>;

export class PersistentTaskQueue {
    private readonly queued = new Set<string>();
    private readonly controllers = new Map<string, AbortController>();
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
                completedAt: Date.now(),
                progress: { phase: "canceled", message: "任务已取消", updatedAt: Date.now() },
            });
        }
        this.controllers.get(id)?.abort();
        return this.taskStore.update(id, {
            status: "canceled",
            completedAt: Date.now(),
            progress: { phase: "canceled", message: "任务已取消", updatedAt: Date.now() },
        });
    }

    retry(id: string) {
        const task = this.taskStore.get(id);
        if (!task || (task.status !== "failed" && task.status !== "canceled")) return null;
        const updated = this.taskStore.update(id, {
            status: "queued",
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
        const controller = new AbortController();
        this.controllers.set(id, controller);
        const startedAt = Date.now();
        this.taskStore.update(id, {
            status: "running",
            startedAt,
            progress: { phase: "running", message: "正在启动任务", updatedAt: startedAt },
        });
        try {
            const task = this.taskStore.get(id);
            if (!task) return;
            const result = await this.executor(task, controller.signal, (progress) => {
                this.taskStore.update(id, { progress: { ...progress, updatedAt: Date.now() } });
            });
            if (controller.signal.aborted) {
                this.taskStore.update(id, {
                    status: "canceled",
                    completedAt: Date.now(),
                    progress: { phase: "canceled", message: "任务已取消", updatedAt: Date.now() },
                });
                return;
            }
            this.taskStore.update(id, {
                status: "succeeded",
                result,
                completedAt: Date.now(),
                progress: { phase: "completed", message: "任务已完成", updatedAt: Date.now() },
            });
        } catch (error) {
            const canceled = controller.signal.aborted || isAbortError(error);
            this.taskStore.update(id, {
                status: canceled ? "canceled" : "failed",
                error: canceled ? "任务已取消" : error instanceof Error ? error.message.slice(0, 1200) : String(error).slice(0, 1200),
                completedAt: Date.now(),
                progress: { phase: canceled ? "canceled" : "failed", message: canceled ? "任务已取消" : "任务执行失败", updatedAt: Date.now() },
            });
        } finally {
            this.controllers.delete(id);
        }
    }
}

function isAbortError(error: unknown) {
    return error instanceof Error && /abort|取消/i.test(error.message);
}
