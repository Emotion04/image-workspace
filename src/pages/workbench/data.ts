import { nanoid } from "nanoid";
import type { ReferenceImage } from "@/types/image";

export { COMMON_WORKFLOWS, type WorkflowDefinition } from "@/domain/workflows/expert-presets";
import type { WorkflowDefinition } from "@/domain/workflows/expert-presets";

export type WorkbenchInput = {
    id: string;
    name: string;
    url: string;
    type: string;
};

export type BatchTask = {
    id: string;
    title: string;
    preset: string;
    presetId?: string;
    sourceName: string;
    references?: ReferenceImage[];
    status: "queued" | "running" | "success" | "failed" | "paused";
    progress: number;
    createdAt: number;
    resultUrl?: string;
    error?: string;
};

export const SAMPLE_RESULTS = [
    { id: "sample-1", title: "深蓝直筒 · 白底主图", preset: "白底主图", url: "https://images.unsplash.com/photo-1542272604-787c3835535d?auto=format&fit=crop&w=900&q=85" },
    { id: "sample-2", title: "复古水洗 · 平铺展示", preset: "平铺展示", url: "https://images.unsplash.com/photo-1551488831-00ddcb6c6bd3?auto=format&fit=crop&w=900&q=85" },
    { id: "sample-3", title: "赤耳细节 · 细节微距", preset: "细节微距", url: "https://images.unsplash.com/photo-1584370848010-d7fe6bc767ec?auto=format&fit=crop&w=900&q=85" },
];

export const BATCH_STORAGE_KEY = "denim-studio:batch-tasks";

export function readBatchTasks(): BatchTask[] {
    if (typeof window === "undefined") return [];
    try {
        const parsed = JSON.parse(window.localStorage.getItem(BATCH_STORAGE_KEY) || "[]");
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function saveBatchTasks(tasks: BatchTask[]) {
    if (typeof window !== "undefined") window.localStorage.setItem(BATCH_STORAGE_KEY, JSON.stringify(tasks.slice(0, 100)));
}

export function createBatchTask(preset: WorkflowDefinition, sourceName: string, index: number, references: ReferenceImage[] = []): BatchTask {
    return {
        id: nanoid(),
        title: `${sourceName || "未命名素材"} · ${preset.name}${index ? ` ${index + 1}` : ""}`,
        preset: preset.name,
        presetId: preset.id,
        sourceName: sourceName || "未命名素材",
        references,
        status: "queued",
        progress: 0,
        createdAt: Date.now(),
    };
}
