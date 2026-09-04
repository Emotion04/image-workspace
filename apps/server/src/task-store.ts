import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import type { ServerTaskProgress, ServerTaskRecord, ServerTaskResult, ServerTaskStatus, ServerTaskSubmission } from "@denim-studio/core";

type DatabaseStatement = {
    run: (...values: unknown[]) => unknown;
    get: (...values: unknown[]) => unknown;
    all: (...values: unknown[]) => unknown[];
};

type Database = {
    exec: (source: string) => void;
    prepare: (source: string) => DatabaseStatement;
    close: () => void;
};

type DatabaseConstructor = new (filename: string) => Database;

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as { DatabaseSync: DatabaseConstructor };

type StoredRow = {
    id: string;
    workspace_id: string;
    task_id: string;
    provider_id: string | null;
    status: ServerTaskStatus;
    progress_json: string;
    submission_json: string;
    result_json: string | null;
    error: string | null;
    created_at: number;
    updated_at: number;
    started_at: number | null;
    completed_at: number | null;
};

export type CreateTaskInput = Omit<ServerTaskRecord, "updatedAt" | "progress" | "status"> & {
    status?: ServerTaskStatus;
    progress?: ServerTaskProgress;
};

export class SqliteTaskStore {
    private readonly database: Database;

    constructor(databasePath: string) {
        const filePath = resolve(databasePath);
        mkdirSync(dirname(filePath), { recursive: true });
        this.database = new DatabaseSync(filePath);
        this.database.exec(`
            CREATE TABLE IF NOT EXISTS generation_tasks (
                id TEXT PRIMARY KEY,
                workspace_id TEXT NOT NULL,
                task_id TEXT NOT NULL,
                provider_id TEXT,
                status TEXT NOT NULL,
                progress_json TEXT NOT NULL,
                submission_json TEXT NOT NULL,
                result_json TEXT,
                error TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                started_at INTEGER,
                completed_at INTEGER
            );
            CREATE INDEX IF NOT EXISTS generation_tasks_workspace_created_idx ON generation_tasks (workspace_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS generation_tasks_status_idx ON generation_tasks (status, created_at ASC);
        `);
    }

    create(input: CreateTaskInput): ServerTaskRecord {
        const now = Date.now();
        const record: ServerTaskRecord = {
            ...input,
            status: input.status || "queued",
            progress: input.progress || { phase: "queued", message: "等待服务器处理", updatedAt: now },
            updatedAt: now,
        };
        this.write(record);
        return record;
    }

    get(id: string) {
        const row = this.database.prepare("SELECT * FROM generation_tasks WHERE id = ?").get(id) as StoredRow | undefined;
        return row ? fromRow(row) : null;
    }

    list(workspaceId: string, limit = 100) {
        const rows = this.database.prepare("SELECT * FROM generation_tasks WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?").all(workspaceId, Math.min(Math.max(1, limit), 250)) as StoredRow[];
        return rows.map(fromRow);
    }

    update(id: string, patch: Partial<Omit<ServerTaskRecord, "id" | "workspaceId" | "taskId" | "createdAt" | "submission">>) {
        const current = this.get(id);
        if (!current) return null;
        const record: ServerTaskRecord = {
            ...current,
            ...patch,
            progress: patch.progress || current.progress,
            updatedAt: Date.now(),
        };
        this.write(record);
        return record;
    }

    markInterruptedRunningTasks() {
        const running = this.database.prepare("SELECT * FROM generation_tasks WHERE status = 'running'").all() as StoredRow[];
        running.forEach((row) => {
            const record = fromRow(row);
            this.update(record.id, {
                status: "failed",
                error: "服务器重启时任务仍在执行，请确认结果后手动重试",
                completedAt: Date.now(),
                progress: { phase: "failed", message: "服务器重启，任务等待手动重试", updatedAt: Date.now() },
            });
        });
    }

    queuedIds() {
        const rows = this.database.prepare("SELECT id FROM generation_tasks WHERE status = 'queued' ORDER BY created_at ASC").all() as Array<{ id: string }>;
        return rows.map((row) => row.id);
    }

    close() {
        this.database.close();
    }

    private write(record: ServerTaskRecord) {
        this.database
            .prepare(
                `INSERT INTO generation_tasks (
                    id, workspace_id, task_id, provider_id, status, progress_json, submission_json, result_json, error,
                    created_at, updated_at, started_at, completed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    provider_id = excluded.provider_id,
                    status = excluded.status,
                    progress_json = excluded.progress_json,
                    submission_json = excluded.submission_json,
                    result_json = excluded.result_json,
                    error = excluded.error,
                    updated_at = excluded.updated_at,
                    started_at = excluded.started_at,
                    completed_at = excluded.completed_at`,
            )
            .run(
                record.id,
                record.workspaceId,
                record.taskId,
                record.providerId || null,
                record.status,
                JSON.stringify(record.progress),
                JSON.stringify(record.submission),
                record.result ? JSON.stringify(record.result) : null,
                record.error || null,
                record.createdAt,
                record.updatedAt,
                record.startedAt || null,
                record.completedAt || null,
            );
    }
}

function fromRow(row: StoredRow): ServerTaskRecord {
    return {
        id: row.id,
        workspaceId: row.workspace_id,
        taskId: row.task_id,
        providerId: row.provider_id || undefined,
        status: row.status,
        progress: parseJson<ServerTaskProgress>(row.progress_json, { phase: "queued", message: "等待服务器处理", updatedAt: row.updated_at }),
        submission: parseJson<ServerTaskSubmission>(row.submission_json, { taskId: row.task_id, references: [] }),
        result: row.result_json ? parseJson<ServerTaskResult | undefined>(row.result_json, undefined) : undefined,
        error: row.error || undefined,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        startedAt: row.started_at || undefined,
        completedAt: row.completed_at || undefined,
    };
}

function parseJson<T>(value: string, fallback: T): T {
    try {
        return JSON.parse(value) as T;
    } catch {
        return fallback;
    }
}
