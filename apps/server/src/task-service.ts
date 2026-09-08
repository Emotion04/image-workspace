import { randomUUID } from "node:crypto";

import { DEFAULT_TEAM_WORKSPACE_ID, getTaskDefinition, normalizeServerTaskSubmission, type ServerTaskRecord } from "@denim-studio/core";

import { LocalMediaStore } from "./media-store.js";
import { ServerProviderGateway } from "./provider-gateway.js";
import { PersistentTaskQueue } from "./task-queue.js";
import { SqliteTaskStore } from "./task-store.js";

/** Application service for the shared team task history. */
export class ServerTaskService {
    constructor(
        private readonly taskStore: SqliteTaskStore,
        private readonly taskQueue: PersistentTaskQueue,
        private readonly mediaStore: LocalMediaStore,
        private readonly providers: ServerProviderGateway,
    ) {}

    async submit(input: unknown): Promise<ServerTaskRecord> {
        const submission = normalizeServerTaskSubmission(input);
        const definition = getTaskDefinition(submission.taskId);
        if (!definition) throw new Error(`未知任务：${submission.taskId}`);
        const resolved = this.providers.resolve(definition, submission.providerId);
        const storedReferenceIds: string[] = [];
        try {
            const references = [];
            for (const reference of submission.references) {
                const stored = await this.mediaStore.saveDataUrl(reference.dataUrl);
                storedReferenceIds.push(stored.id);
                references.push({
                    ...reference,
                    dataUrl: "",
                    url: stored.url,
                    storageKey: stored.id,
                    type: stored.mimeType,
                });
            }
            const now = Date.now();
            const task = this.taskStore.create({
                id: randomUUID(),
                workspaceId: DEFAULT_TEAM_WORKSPACE_ID,
                taskId: definition.id,
                providerId: resolved.providerId,
                submission: { ...submission, workspaceId: undefined, providerId: resolved.providerId, references },
                createdAt: now,
            });
            this.taskQueue.enqueue(task.id);
            return task;
        } catch (error) {
            await this.mediaStore.remove(storedReferenceIds);
            throw error;
        }
    }

    get(id: string) {
        return this.taskStore.get(id);
    }

    list(limit?: number) {
        return this.taskStore.list(DEFAULT_TEAM_WORKSPACE_ID, limit);
    }

    cancel(id: string) {
        return this.taskQueue.cancel(id);
    }

    retry(id: string) {
        return this.taskQueue.retry(id);
    }

    async remove(id: string) {
        const task = this.taskStore.get(id);
        if (!task) return null;
        if (task.status === "queued" || task.status === "running") throw new Error("运行中的任务不能删除，请先取消任务");
        const mediaIds = [
            ...task.submission.references.map((reference) => reference.storageKey).filter((value): value is string => Boolean(value)),
            ...(task.result?.images || []).map((image) => image.storageKey).filter((value): value is string => Boolean(value)),
        ];
        const removed = this.taskStore.remove(id);
        if (!removed) return null;
        const stillReferenced = this.taskStore.referencedMediaIds();
        await this.mediaStore.remove(mediaIds.filter((mediaId) => !stillReferenced.has(mediaId)));
        return removed;
    }
}
