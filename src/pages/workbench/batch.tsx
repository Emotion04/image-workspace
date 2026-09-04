import { AlertCircle, CheckCircle2, CirclePause, Download, Play, RotateCcw, Square, Upload, XCircle } from "lucide-react";
import { App, Button, Empty, Progress, Select, Tag } from "antd";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useConfigStore, useEffectiveConfig } from "@/stores/use-config-store";
import { uploadImage } from "@/services/image-storage";
import type { ReferenceImage } from "@/types/image";
import { executeWorkflow, type WorkflowProgress } from "@/domain/workflows/expert-workflow-executor";
import { createImageApiAdapter } from "@/services/generation/image-api-adapter";
import { createDemoModelAdapter } from "@/services/generation/demo-model-adapter";
import { createServerTaskAdapter } from "@/services/server-task-client";
import { recordImageGeneration } from "@/services/generation-history";
import { isServerExecutionRuntime } from "@/constant/runtime-config";
import { COMMON_WORKFLOWS, createBatchTask, readBatchTasks, saveBatchTasks, type BatchTask } from "./data";

export default function BatchPage() {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const fileRef = useRef<HTMLInputElement>(null);
    const [tasks, setTasks] = useState<BatchTask[]>(readBatchTasks);
    const [presetId, setPresetId] = useState(COMMON_WORKFLOWS[0].id);
    const [paused, setPaused] = useState(false);
    const serverExecution = isServerExecutionRuntime();
    const [demoMode, setDemoMode] = useState(() => !serverExecution);
    const activeTaskIds = useRef(new Set<string>());
    const preset = COMMON_WORKFLOWS.find((item) => item.id === presetId) || COMMON_WORKFLOWS[0];
    const config = useConfigStore((state) => state.config);
    const effective = useEffectiveConfig();
    const concurrency = Math.max(1, Math.min(4, Number(config.batchConcurrency) || 2));
    const completed = tasks.filter((task) => task.status === "success").length;
    const active = tasks.filter((task) => task.status === "running").length;
    const progress = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;

    useEffect(() => saveBatchTasks(tasks), [tasks]);
    useEffect(() => {
        if (paused) return;
        const slots = Math.max(0, concurrency - activeTaskIds.current.size);
        const queued = tasks.filter((task) => task.status === "queued" && !activeTaskIds.current.has(task.id)).slice(0, slots);
        queued.forEach((task) => {
            activeTaskIds.current.add(task.id);
            setTasks((current) => current.map((item) => (item.id === task.id ? { ...item, status: "running", progress: 2, error: undefined } : item)));
            void runTask(task)
                .catch((error) => {
                    setTasks((current) => current.map((item) => (item.id === task.id ? { ...item, status: "failed", progress: 0, error: error instanceof Error ? error.message : String(error) } : item)));
                })
                .finally(() => activeTaskIds.current.delete(task.id));
        });
        // runTask is intentionally kept outside React state; the executor owns the async lifecycle.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [concurrency, demoMode, paused, tasks]);

    async function addFiles(files: FileList | null) {
        const images = Array.from(files || []).filter((file) => file.type.startsWith("image/"));
        if (!images.length) return;
        const references = await Promise.all(
            images.map(async (file): Promise<ReferenceImage> => {
                const stored = await uploadImage(file);
                return { id: `${file.name}-${Date.now()}`, name: file.name, type: stored.mimeType, dataUrl: stored.url, storageKey: stored.storageKey };
            }),
        );
        const created = images.map((file, index) => createBatchTask(preset, file.name, index, [references[index]]));
        setTasks((current) => [...created, ...current]);
        message.success(`已加入 ${created.length} 个任务，并发上限 ${concurrency}`);
    }

    async function runTask(task: BatchTask) {
        const taskPreset = COMMON_WORKFLOWS.find((item) => item.id === task.presetId || item.name === task.preset) || preset;
        const adapter = demoMode
            ? createDemoModelAdapter([{ id: task.id, url: "https://images.unsplash.com/photo-1542272604-787c3835535d?auto=format&fit=crop&w=900&q=85" }], 700)
            : serverExecution
              ? createServerTaskAdapter({ taskId: taskPreset.id })
              : createImageApiAdapter({ ...effective, model: effective.imageModel || effective.model, imageModel: effective.imageModel || effective.model });
        const execution = await executeWorkflow({
            preset: taskPreset,
            prompt: "",
            references: task.references || [],
            adapter,
            count: 1,
            size: effective.size || "1:1",
            quality: effective.quality,
            background: effective.background,
            onProgress: (progress) => updateTaskProgress(task.id, progress),
        });
        if (!demoMode && execution.status === "success") {
            await recordImageGeneration({
                title: `${task.sourceName} · ${taskPreset.name}`,
                prompt: execution.prompt,
                taskId: taskPreset.id,
                taskFamily: "common",
                provider: adapter.id.split(":")[0],
                model: effective.imageModel || effective.model,
                status: "success",
                images: execution.images,
                references: task.references,
            });
        }
        setTasks((current) =>
            current.map((item) =>
                item.id === task.id
                    ? execution.status === "success"
                        ? { ...item, status: "success", progress: 100, resultUrl: execution.images[0]?.dataUrl }
                        : { ...item, status: execution.status === "canceled" ? "paused" : "failed", progress: 0, error: execution.error }
                    : item,
            ),
        );
    }

    function updateTaskProgress(id: string, progress: WorkflowProgress) {
        const percent = progress.phase === "validating" ? 5 : progress.phase === "queued" ? 12 : progress.phase === "running" ? 48 : progress.phase === "persisting" ? 88 : 100;
        setTasks((current) => current.map((task) => (task.id === id ? { ...task, progress: percent } : task)));
    }
    function retry(id: string) {
        setTasks((current) => current.map((task) => (task.id === id ? { ...task, status: "queued", progress: 0, error: undefined } : task)));
    }
    function remove(id: string) {
        setTasks((current) => current.filter((task) => task.id !== id));
    }
    return (
        <main className="h-full overflow-y-auto bg-[#f5f6f7] text-[#18212a] dark:bg-[#111417] dark:text-stone-100">
            <div className="mx-auto max-w-[1320px] px-6 pb-16 pt-8">
                <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#67747d]">DENIM STUDIO / BATCH QUEUE</div>
                        <h1 className="font-[Georgia] text-4xl tracking-tight">批量任务</h1>
                        <p className="mt-2 text-sm text-[#67747d]">把一张图、多个素材或一组 SKU 统一交给常用功能处理。任务可以暂停、恢复和失败重试。</p>
                    </div>
                    <div className="flex gap-2">
                        <Button icon={<CirclePause className="size-4" />} onClick={() => setPaused((value) => !value)}>
                            {paused ? "继续队列" : "暂停队列"}
                        </Button>
                        <Button onClick={() => setDemoMode((value) => !value)}>{demoMode ? "切换真实" : "切换演示"}</Button>
                        <Button type="primary" icon={<Upload className="size-4" />} onClick={() => fileRef.current?.click()} className="!bg-[#bd7841]">
                            添加素材
                        </Button>
                        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(event) => void addFiles(event.target.files)} />
                    </div>
                </div>
                <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
                    <section className="rounded-[18px] border border-[#dfe4e7] bg-white p-5 dark:border-stone-800 dark:bg-[#191e22]">
                        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="flex size-10 items-center justify-center rounded-xl bg-[#f5e9dc] text-[#b96f36]">{active ? <Play className="size-4" /> : <Square className="size-4" />}</div>
                                <div>
                                    <div className="text-sm font-semibold">{demoMode ? "演示队列" : serverExecution ? "服务器队列" : "真实队列"}</div>
                                    <div className="text-xs text-[#879299]">并发 {concurrency} · 失败自动重试 2 次</div>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-[#7d8990]">新任务预设</span>
                                <Select value={presetId} onChange={setPresetId} options={COMMON_WORKFLOWS.map((item) => ({ label: item.name, value: item.id }))} className="w-36" />
                            </div>
                        </div>
                        <div className="mb-5 rounded-xl border border-[#e4e9eb] bg-[#f8fafb] p-4 dark:border-stone-700 dark:bg-[#14181b]">
                            <div className="mb-2 flex items-center justify-between text-xs">
                                <span className="font-medium">总体进度</span>
                                <span className="text-[#bd7841]">
                                    {completed} / {tasks.length || 0} 完成
                                </span>
                            </div>
                            <Progress percent={progress} showInfo={false} strokeColor="#bd7841" railColor="#e6ebed" />
                        </div>
                        {tasks.length ? (
                            <div className="space-y-2">
                                {tasks.map((task) => (
                                    <div key={task.id} className="grid grid-cols-[minmax(0,1fr)_160px_auto] items-center gap-4 rounded-xl border border-[#e7ebed] px-4 py-3 dark:border-stone-800">
                                        <div className="flex min-w-0 items-center gap-3">
                                            {task.status === "success" ? (
                                                <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                                            ) : task.status === "failed" ? (
                                                <AlertCircle className="size-4 shrink-0 text-red-500" />
                                            ) : task.status === "running" ? (
                                                <Play className="size-4 shrink-0 animate-pulse text-[#bd7841]" />
                                            ) : (
                                                <CirclePause className="size-4 shrink-0 text-[#9ba6ab]" />
                                            )}
                                            <div className="min-w-0">
                                                <div className="truncate text-sm font-medium">{task.title}</div>
                                                <div className="mt-0.5 truncate text-xs text-[#8a969c]">
                                                    {task.sourceName} · {task.preset}
                                                </div>
                                            </div>
                                        </div>
                                        <div>
                                            {task.status === "running" || task.status === "queued" ? (
                                                <Progress percent={task.progress} size="small" showInfo={false} strokeColor="#bd7841" />
                                            ) : (
                                                <Tag color={task.status === "success" ? "green" : task.status === "failed" ? "red" : "default"} className="m-0">
                                                    {task.status === "success" ? "已完成" : task.status === "failed" ? "失败" : "暂停"}
                                                </Tag>
                                            )}
                                        </div>
                                        <div className="flex justify-end gap-1">
                                            {task.status === "failed" ? <Button type="text" size="small" icon={<RotateCcw className="size-4" />} onClick={() => retry(task.id)} /> : null}
                                            <Button type="text" danger size="small" icon={<XCircle className="size-4" />} onClick={() => remove(task.id)} />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有批量任务" className="!my-24" />
                        )}
                    </section>
                    <aside className="rounded-[18px] border border-[#dfe4e7] bg-[#edf1f2] p-5 dark:border-stone-800 dark:bg-[#1a2024]">
                        <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#7b878e]">QUEUE NOTES</div>
                        <h2 className="mt-2 text-lg font-semibold">批量工作流</h2>
                        <div className="mt-5 space-y-4 text-sm text-[#65737b]">
                            <div className="flex gap-3">
                                <span className="font-mono text-xs text-[#bd7841]">01</span>
                                <span>素材可以来自单张图片、文件夹或项目，不要求先建立 SKU。</span>
                            </div>
                            <div className="flex gap-3">
                                <span className="font-mono text-xs text-[#bd7841]">02</span>
                                <span>每个素材会生成一个独立任务，适合混合处理不同商品图。</span>
                            </div>
                            <div className="flex gap-3">
                                <span className="font-mono text-xs text-[#bd7841]">03</span>
                                <span>结果审核和导出会在后续版本加入，任务状态会持久化到本机。</span>
                            </div>
                        </div>
                        <Button block className="!mt-8" icon={<Download className="size-4" />} disabled={!completed}>
                            导出已完成结果
                        </Button>
                        <Button block type="link" onClick={() => navigate("/workbench")} className="!mt-2">
                            回到快速生成
                        </Button>
                    </aside>
                </div>
            </div>
        </main>
    );
}
