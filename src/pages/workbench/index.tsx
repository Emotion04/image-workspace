import { ArrowUpRight, CheckCircle2, ChevronRight, CircleDashed, Download, FolderPlus, LayoutGrid, Pin, RotateCcw, Sparkles, Upload, WandSparkles, X } from "lucide-react";
import { App, Button, Empty, Input, Progress, Tag, Tooltip } from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useConfigStore, useEffectiveConfig, viapiHasCredential } from "@/stores/use-config-store";
import { uploadImage } from "@/services/image-storage";
import type { ReferenceImage } from "@/types/image";
import { PromptSelectDialog } from "@/components/prompts/prompt-select-dialog";
import { ModelPicker } from "@/components/model-picker";
import { findPromptByKey } from "@/services/api/prompts";
import { useAssetStore } from "@/stores/use-asset-store";
import { composeWorkflowPrompt, executeWorkflow, type WorkflowProgress } from "@/domain/workflows/expert-workflow-executor";
import { createImageApiAdapter } from "@/services/generation/image-api-adapter";
import { createViapiActionAdapter, type ViapiActionId } from "@/services/generation/viapi-action-adapter";
import { createDemoModelAdapter } from "@/services/generation/demo-model-adapter";
import { createAssetResultPersistence } from "@/services/generation/result-persistence";
import { createServerTaskAdapter } from "@/services/server-task-client";
import { requestImageQuestion } from "@/services/api/image";
import { getGenerationHistory, recordImageGeneration } from "@/services/generation-history";
import { COMMON_WORKFLOWS } from "@/domain/workflows/expert-presets";
import { executionWorkflowForTask, getTaskDefinition, getTasksByFamily, TASK_FAMILY_LABELS, type TaskFamily } from "@/domain/tasks/task-registry";
import { useTaskPreferencesStore } from "@/stores/use-task-preferences-store";
import { readLaunchIntent } from "@/domain/tasks/launch-intent";
import { isServerExecutionRuntime } from "@/constant/runtime-config";
import { SAMPLE_RESULTS } from "./data";

type Result = { id: string; url: string; title: string; status: "pending" | "success" | "failed"; error?: string };

export default function WorkbenchPage() {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const fileRef = useRef<HTMLInputElement>(null);
    const config = useConfigStore((state) => state.config);
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const effective = useEffectiveConfig();
    const openConfig = useConfigStore((state) => state.openConfigDialog);
    const isAiConfigReady = useConfigStore((state) => state.isAiConfigReady);
    const assets = useAssetStore((state) => state.assets);
    const addAsset = useAssetStore((state) => state.addAsset);
    const serverExecution = isServerExecutionRuntime();
    const [taskFamily, setTaskFamily] = useState<TaskFamily>("common");
    const [selectedTaskId, setSelectedTaskId] = useState(COMMON_WORKFLOWS[0]?.id || "white-background");
    const [prompt, setPrompt] = useState("");
    const [promptDialogOpen, setPromptDialogOpen] = useState(false);
    const [promptMode, setPromptMode] = useState<"workflow" | "library" | "direct">("workflow");
    const [libraryPromptTitle, setLibraryPromptTitle] = useState("");
    const [references, setReferences] = useState<ReferenceImage[]>([]);
    const [results, setResults] = useState<Result[]>([]);
    const [savedResultIds, setSavedResultIds] = useState<string[]>([]);
    const [running, setRunning] = useState(false);
    const [demoMode, setDemoMode] = useState(() => !serverExecution);
    const [analyzing, setAnalyzing] = useState(false);
    const [ratio, setRatio] = useState("1:1");
    const pinnedTaskIds = useTaskPreferencesStore((state) => state.pinnedTaskIds);
    const togglePinnedTask = useTaskPreferencesStore((state) => state.togglePinned);

    const selectedTask = useMemo(() => getTaskDefinition(selectedTaskId) || getTasksByFamily("common")[0], [selectedTaskId]);
    const visibleTasks = useMemo(() => {
        const tasks = getTasksByFamily(taskFamily);
        return [...tasks].sort((left, right) => Number(pinnedTaskIds.includes(right.id)) - Number(pinnedTaskIds.includes(left.id)));
    }, [pinnedTaskIds, taskFamily]);
    const executionPreset = useMemo(() => executionWorkflowForTask(selectedTask), [selectedTask]);
    const finalPrompt = useMemo(
        () => composeWorkflowPrompt({ preset: executionPreset, prompt: prompt || (selectedTask?.family === "alibaba" ? executionPreset.name : ""), promptMode: selectedTask?.family === "common" ? promptMode : "direct" }),
        [executionPreset, prompt, promptMode, selectedTask],
    );
    const [workflowProgress, setWorkflowProgress] = useState<WorkflowProgress | null>(null);

    function selectTaskFamily(family: TaskFamily) {
        setTaskFamily(family);
        const first = getTasksByFamily(family)[0];
        if (!first) return;
        setSelectedTaskId(first.id);
    }

    function applyLibraryPrompt(value: string, title: string, promptId?: string) {
        const matchedPreset = promptId ? COMMON_WORKFLOWS.find((item) => item.promptIds?.includes(promptId)) : undefined;
        if (matchedPreset) {
            setTaskFamily("common");
            setSelectedTaskId(matchedPreset.id);
        }
        setPrompt(value);
        setPromptMode("library");
        setLibraryPromptTitle(title);
    }

    const promptKey = searchParams.get("promptKey") || "";
    const historyId = searchParams.get("historyId") || "";
    useEffect(() => {
        if (!promptKey || historyId) return;
        let active = true;
        void findPromptByKey(promptKey).then((item) => {
            if (!active || !item) return;
            applyLibraryPrompt(item.prompt, item.title, item.id);
            message.info(`已载入提示词：${item.title}`);
        });
        return () => {
            active = false;
        };
    }, [message, promptKey]);

    useEffect(() => {
        if (!historyId) return;
        let active = true;
        void getGenerationHistory(historyId)
            .then((record) => {
                if (!active || !record) return;
                const task = getTaskDefinition(record.taskId);
                if (task) {
                    setSelectedTaskId(task.id);
                    setTaskFamily(task.family);
                }
                setPrompt(record.prompt || "");
                setPromptMode("direct");
                setLibraryPromptTitle("历史记录");
                setReferences(record.references || []);
                if (record.model && record.taskFamily !== "alibaba") updateConfig("imageModel", record.model);
                message.info("已载入历史记录，可直接再次生成");
            })
            .catch(() => {
                if (active) message.warning("历史记录已不存在或无法读取");
            });
        return () => {
            active = false;
        };
    }, [historyId, message, updateConfig]);

    useEffect(() => {
        const intent = readLaunchIntent(window.location.search);
        if (intent.taskId) {
            const task = getTaskDefinition(intent.taskId);
            if (task) {
                setSelectedTaskId(task.id);
                setTaskFamily(task.family);
            }
        }
    }, []);

    useEffect(() => {
        const assetId = readLaunchIntent(window.location.search).assetId;
        if (!assetId) return;
        const asset = assets.find((item) => item.id === assetId);
        if (!asset) return;
        if (asset.kind === "text") {
            setPrompt(asset.data.content);
            setPromptMode("library");
            setLibraryPromptTitle(asset.title);
        } else if (asset.kind === "image") {
            setReferences([{ id: asset.id, name: asset.title, type: asset.data.mimeType, dataUrl: asset.data.dataUrl, storageKey: asset.data.storageKey }]);
        }
    }, [assets]);

    async function addFiles(files: FileList | null) {
        const images = Array.from(files || []).filter((file) => file.type.startsWith("image/"));
        if (!images.length) return;
        const loaded = await Promise.all(
            images.map(async (file) => {
                const stored = await uploadImage(file);
                return { id: `${file.name}-${Date.now()}`, name: file.name, type: stored.mimeType, dataUrl: stored.url, storageKey: stored.storageKey, width: stored.width, height: stored.height, bytes: stored.bytes };
            }),
        );
        setReferences((current) => [...current, ...loaded]);
        loaded.forEach((image) =>
            addAsset({
                kind: "image",
                title: image.name,
                coverUrl: image.dataUrl,
                tags: ["上传素材"],
                origin: "uploaded",
                source: "工作台上传",
                data: { dataUrl: image.dataUrl, storageKey: image.storageKey, width: image.width, height: image.height, bytes: image.bytes, mimeType: image.type },
            }),
        );
        message.success(`已添加 ${loaded.length} 张参考图`);
    }

    async function analyzeReferences() {
        if (!references.length) {
            message.info("请先上传至少一张商品参考图");
            return;
        }
        const visionModel = effective.textModel || effective.model;
        if (!demoMode && serverExecution) {
            message.info("服务器版图片分析会和视觉模型配置一起上线；当前可以直接输入补充要求生成");
            return;
        }
        if (!demoMode && !isAiConfigReady(effective, visionModel)) {
            openConfig(true);
            message.warning("请在设置中配置视觉模型 Key");
            return;
        }
        setAnalyzing(true);
        try {
            if (demoMode) {
                setPrompt("演示分析：保留牛仔面料纹理、版型与五金细节，生成适合电商展示的专业商品图。");
            } else {
                const content = [
                    ...references.map((image) => ({ type: "image_url" as const, image_url: { url: image.dataUrl } })),
                    { type: "text" as const, text: "分析这些牛仔服装参考图，提炼版型、面料、颜色、工艺细节和适合电商展示的画面要求，只输出一段可直接用于生图的中文提示词。" },
                ];
                const result = await requestImageQuestion({ ...effective, model: visionModel, textModel: visionModel }, [{ role: "user", content }], () => undefined);
                setPrompt(result);
            }
            setPromptMode("workflow");
            setLibraryPromptTitle("");
            message.success("已根据参考图生成提示词");
        } catch (error) {
            message.error(error instanceof Error ? error.message : "图片分析失败");
        } finally {
            setAnalyzing(false);
        }
    }

    async function generate() {
        if (!references.length && !prompt.trim()) {
            message.info("先上传商品图，或写一句你想要的画面");
            return;
        }
        const selectedModel = effective.imageModel || effective.model;
        const ready = serverExecution || (selectedTask?.family === "alibaba" ? viapiHasCredential(effective) : isAiConfigReady(effective, selectedModel));
        if (!demoMode && !ready) {
            openConfig(true);
            message.warning(selectedTask?.family === "alibaba" ? "请在设置中配置阿里视觉 AccessKey" : "真实生成需要先在设置中配置模型 Key");
            return;
        }
        // VIAPI image-processing actions return one derived image per input.
        // Do not let the general generation-count preference turn a single
        // processing action into an invalid multi-output request.
        const count = selectedTask?.family === "alibaba" ? 1 : Math.min(4, Math.max(1, Number(config.count) || 1));
        setRunning(true);
        setResults(Array.from({ length: count }, (_, index) => ({ id: `${Date.now()}-${index}`, title: `${executionPreset.name} ${index + 1}`, url: "", status: "pending" })));
        try {
            const adapter = demoMode
                ? createDemoModelAdapter(SAMPLE_RESULTS)
                : serverExecution
                  ? createServerTaskAdapter({ taskId: selectedTask?.id || "free-generation" })
                  : selectedTask?.family === "alibaba"
                    ? createViapiActionAdapter(selectedTask.actionId as ViapiActionId)
                    : createImageApiAdapter({ ...effective, model: effective.imageModel || effective.model, imageModel: effective.imageModel || effective.model });
            const execution = await executeWorkflow({
                preset: executionPreset,
                // The server adapter receives this already-composed prompt in
                // direct mode; local adapters use the same final prompt. This
                // keeps workflow instructions identical across runtimes.
                prompt: finalPrompt,
                promptMode: "direct",
                references,
                adapter,
                count,
                size: ratio,
                quality: effective.quality,
                background: effective.background,
                onProgress: setWorkflowProgress,
            });
            if (execution.status !== "success") throw new Error(execution.error || "生成失败");
            setResults(execution.images.map((item, index) => ({ id: item.id, title: `${executionPreset.name} ${index + 1}`, url: item.dataUrl, status: "success" })));
            if (!demoMode) {
                await recordImageGeneration({
                    title: executionPreset.name,
                    prompt: execution.prompt,
                    taskId: selectedTask?.id,
                    taskFamily: selectedTask?.family,
                    provider: adapter.id.split(":")[0],
                    model: selectedTask?.family === "alibaba" ? undefined : selectedModel,
                    status: "success",
                    images: execution.images,
                    references,
                });
            }
            message.success(demoMode ? "演示任务完成，未调用外部模型" : "生成完成");
        } catch (error) {
            const text = error instanceof Error ? error.message : "生成失败";
            setResults((current) => current.map((item) => ({ ...item, status: "failed", error: text })));
            message.error(text);
        } finally {
            setRunning(false);
            setWorkflowProgress(null);
        }
    }

    function downloadResult(item: Result) {
        if (!item.url) return;
        const anchor = document.createElement("a");
        anchor.href = item.url;
        anchor.download = `${executionPreset.short}-${item.id}.png`;
        anchor.target = "_blank";
        anchor.click();
    }

    function retryResult() {
        void generate();
    }

    async function saveResult(item: Result) {
        if (item.status !== "success" || !item.url) return;
        if (demoMode) {
            message.info("演示结果不会写入我的资产");
            return;
        }
        if (savedResultIds.includes(item.id)) return;
        try {
            const persistence = createAssetResultPersistence({ addAsset, title: () => item.title, tags: [executionPreset.short, "工作台"], source: "生图工作台", metadata: { source: "workbench", taskId: selectedTask?.id, prompt: finalPrompt } });
            await persistence.persist({ images: [{ id: item.id, dataUrl: item.url }] });
            setSavedResultIds((current) => [...current, item.id]);
            message.success("已保存到我的资产");
        } catch (error) {
            message.error(error instanceof Error ? error.message : "保存失败");
        }
    }

    return (
        <main className="h-full overflow-y-auto bg-[#f5f6f7] text-[#18212a] dark:bg-[#111417] dark:text-stone-100">
            <div className="mx-auto max-w-[1480px] px-6 pb-16 pt-8">
                <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#67747d]">
                            <span className="size-2 rounded-full bg-[#c57f43]" />
                            DENIM STUDIO / WORKBENCH
                        </div>
                        <h1 className="font-[Georgia] text-4xl tracking-tight">今天要把哪件商品变成成片？</h1>
                        <p className="mt-2 max-w-xl text-sm text-[#67747d] dark:text-stone-400">上传一张或一组商品图，选择一个功能。模型会在后台理解商品并完成电商场景生成。</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <Tag color={demoMode ? "gold" : "green"} className="m-0 rounded-full px-3 py-1">
                            {demoMode ? "演示模式 · 不消耗 Key" : serverExecution ? "服务器队列生成" : "真实生成"}
                        </Tag>
                        <Button onClick={() => setDemoMode((value) => !value)}>{demoMode ? "切换真实" : "切换演示"}</Button>
                        <Button icon={<LayoutGrid className="size-4" />} onClick={() => navigate("/batch")}>
                            批量任务
                        </Button>
                    </div>
                </div>

                <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
                    <section className="min-w-0 rounded-[18px] border border-[#dfe4e7] bg-white p-5 shadow-[0_14px_40px_rgba(42,55,64,.06)] dark:border-stone-800 dark:bg-[#191e22]">
                        <div className="mb-5 flex items-center justify-between">
                            <div>
                                <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9a6b43]">01 / 选择功能</div>
                                <h2 className="mt-1 text-lg font-semibold">电商图像任务</h2>
                            </div>
                            <Button type="text" icon={<ArrowUpRight className="size-4" />} onClick={() => navigate("/tasks")}>
                                管理任务
                            </Button>
                        </div>
                        <div className="mb-4 flex flex-wrap gap-2 border-b border-[#e7ebed] pb-3 dark:border-stone-800">
                            {(Object.keys(TASK_FAMILY_LABELS) as TaskFamily[]).map((family) => (
                                <button
                                    key={family}
                                    type="button"
                                    onClick={() => selectTaskFamily(family)}
                                    className={`rounded-full border px-3 py-1.5 text-xs transition ${taskFamily === family ? "border-[#bd7841] bg-[#bd7841] text-white" : "border-[#d9e0e3] text-[#67747d] hover:border-[#bd7841]"}`}
                                >
                                    {TASK_FAMILY_LABELS[family]}
                                </button>
                            ))}
                        </div>
                        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                            {visibleTasks.map((item) => (
                                <div
                                    key={item.id}
                                    onClick={() => {
                                        setSelectedTaskId(item.id);
                                        if (item.family === "common") {
                                            setPromptMode("workflow");
                                        } else {
                                            setPromptMode("direct");
                                        }
                                        setLibraryPromptTitle("");
                                    }}
                                    onKeyDown={(event) => {
                                        if (event.key === "Enter" || event.key === " ") {
                                            event.preventDefault();
                                            event.currentTarget.click();
                                        }
                                    }}
                                    role="button"
                                    tabIndex={0}
                                    className={`group rounded-xl border p-3 text-left transition ${selectedTaskId === item.id ? "border-[#be7b42] bg-[#fff8f1] shadow-[0_0_0_2px_rgba(190,123,66,.12)] dark:bg-[#2b211a]" : "border-[#e5e8ea] hover:border-[#b6c0c5] dark:border-stone-700"}`}
                                >
                                    <div className="mb-4 flex items-center justify-between">
                                        <span className="flex size-9 items-center justify-center rounded-lg" style={{ background: item.color }}>
                                            <Sparkles className="size-4 text-[#34424b]" />
                                        </span>
                                        <div className="flex items-center gap-1">
                                            <Tooltip title={pinnedTaskIds.includes(item.id) ? "取消常用" : "设为常用"}>
                                                <button
                                                    type="button"
                                                    aria-label={pinnedTaskIds.includes(item.id) ? "取消常用" : "设为常用"}
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        togglePinnedTask(item.id);
                                                    }}
                                                    className="grid size-7 place-items-center rounded-md text-[#9aa4aa] transition hover:bg-black/5 hover:text-[#bd7640] dark:hover:bg-white/10"
                                                >
                                                    <Pin className="size-3.5" fill={pinnedTaskIds.includes(item.id) ? "currentColor" : "none"} />
                                                </button>
                                            </Tooltip>
                                            {selectedTaskId === item.id ? <CheckCircle2 className="size-4 text-[#bd7640]" /> : <ChevronRight className="size-4 text-[#9aa4aa] transition group-hover:translate-x-0.5" />}
                                        </div>
                                    </div>
                                    <div className="font-medium">{item.title}</div>
                                    <div className="mt-1 text-xs leading-5 text-[#7a858c]">{item.description}</div>
                                </div>
                            ))}
                        </div>

                        <div className="mt-7 grid gap-5 lg:grid-cols-[minmax(260px,.78fr)_minmax(0,1.22fr)]">
                            <div>
                                <div className="mb-2 flex items-center justify-between">
                                    <div>
                                        <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9a6b43]">02 / 输入素材</div>
                                        <h2 className="mt-1 text-lg font-semibold">商品参考图</h2>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Button type="text" size="small" loading={analyzing} icon={<Sparkles className="size-3.5" />} onClick={() => void analyzeReferences()}>
                                            AI 分析图片
                                        </Button>
                                        <Tooltip title="支持正面、背面、细节和灵感图">
                                            <CircleDashed className="size-4 text-[#9aa4aa]" />
                                        </Tooltip>
                                    </div>
                                </div>
                                <div
                                    onClick={() => fileRef.current?.click()}
                                    className="mt-3 flex min-h-[190px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#c8d0d4] bg-[#f8fafb] px-5 text-center transition hover:border-[#bd7b43] hover:bg-[#fffaf5] dark:border-stone-700 dark:bg-[#14181b]"
                                >
                                    <Upload className="mb-3 size-6 text-[#b37545]" />
                                    <div className="text-sm font-medium">拖入图片，或点击上传</div>
                                    <div className="mt-1 text-xs text-[#89949a]">支持 JPG / PNG / WEBP，可一次选择多张</div>
                                    <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(event) => void addFiles(event.target.files)} />
                                </div>
                                {references.length ? (
                                    <div className="mt-3 grid grid-cols-4 gap-2">
                                        {references.map((image) => (
                                            <div key={image.id} className="group relative aspect-square overflow-hidden rounded-lg border border-[#e4e8ea]">
                                                <img src={image.dataUrl} alt={image.name} className="h-full w-full object-cover" />
                                                <button
                                                    type="button"
                                                    onClick={() => setReferences((items) => items.filter((item) => item.id !== image.id))}
                                                    className="absolute right-1 top-1 hidden size-6 items-center justify-center rounded-full bg-black/60 text-white group-hover:flex"
                                                >
                                                    <X className="size-3" />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                            <div>
                                <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9a6b43]">03 / 生成要求</div>
                                <div className="flex items-center justify-between gap-3">
                                    <h2 className="mt-1 text-lg font-semibold">
                                        生成要求 <span className="text-sm font-normal text-[#8b969b]">（可选）</span>
                                    </h2>
                                    <Button type="text" size="small" icon={<WandSparkles className="size-3.5" />} onClick={() => setPromptDialogOpen(true)}>
                                        从提示词库选择
                                    </Button>
                                </div>
                                {libraryPromptTitle ? <div className="mt-2 text-xs text-[#a26a3b]">已使用提示词库：{libraryPromptTitle}</div> : null}
                                {serverExecution && !demoMode ? (
                                    <div className="mt-3 flex items-center justify-between rounded-lg border border-[#e4e9eb] bg-[#f8fafb] px-3 py-2 text-xs text-[#67747d] dark:border-stone-700 dark:bg-[#14181b]">
                                        <span>执行方式</span>
                                        <span className="font-medium text-[#34424b] dark:text-stone-200">服务器队列 · 模型由服务器配置</span>
                                    </div>
                                ) : selectedTask?.family === "alibaba" ? (
                                    <div className="mt-3 flex items-center justify-between rounded-lg border border-[#e4e9eb] bg-[#f8fafb] px-3 py-2 text-xs text-[#67747d] dark:border-stone-700 dark:bg-[#14181b]">
                                        <span>处理服务</span>
                                        <span className="font-medium text-[#34424b] dark:text-stone-200">阿里视觉智能开放平台</span>
                                    </div>
                                ) : (
                                    <div className="mt-3 flex items-center gap-3">
                                        <span className="shrink-0 text-xs text-[#7b878e]">图像模型</span>
                                        <ModelPicker config={config} value={config.imageModel} onChange={(model) => updateConfig("imageModel", model)} capability="image" fullWidth />
                                    </div>
                                )}
                                <Input.TextArea
                                    value={prompt}
                                    onChange={(event) => {
                                        setPrompt(event.target.value);
                                        setPromptMode("workflow");
                                        setLibraryPromptTitle("");
                                    }}
                                    placeholder="例如：深灰水泥背景，突出赤耳和后袋走线，画面留出左侧文案空间"
                                    className="!mt-3 !min-h-[142px] !rounded-xl !border-[#dce2e5] !bg-[#fbfcfc] !p-4 dark:!border-stone-700 dark:!bg-[#14181b]"
                                />
                                <div className="mt-3 flex flex-wrap items-center gap-2">
                                    <span className="text-xs text-[#7b878e]">输出比例</span>
                                    {["1:1", "3:4", "4:5", "9:16"].map((value) => (
                                        <button
                                            key={value}
                                            type="button"
                                            onClick={() => setRatio(value)}
                                            className={`rounded-full border px-3 py-1 text-xs ${ratio === value ? "border-[#bd7841] bg-[#bd7841] text-white" : "border-[#d9e0e3] text-[#67747d]"}`}
                                        >
                                            {value}
                                        </button>
                                    ))}
                                    <span className="ml-auto text-xs text-[#89949a]">高级参数已折叠</span>
                                </div>
                                <div className="mt-5 flex items-center justify-between gap-3">
                                    <div className="text-xs text-[#8a959b]">
                                        <span className="font-medium text-[#53616a]">当前功能：</span>
                                        {selectedTask?.title || executionPreset.name}
                                        <br />
                                        <span className="font-medium text-[#53616a]">模型理解：</span>自动补全商品事实与提示词
                                    </div>
                                    <Button type="primary" size="large" icon={<WandSparkles className="size-4" />} loading={running} onClick={() => void generate()} className="!h-11 !rounded-lg !bg-[#bd7841] hover:!bg-[#a96635]">
                                        {running ? "正在生成" : "开始生成"}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </section>

                    <aside className="rounded-[18px] border border-[#dfe4e7] bg-[#edf1f2] p-5 dark:border-stone-800 dark:bg-[#1a2024]">
                        <div className="flex items-center justify-between">
                            <div>
                                <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[#7b878e]">LIVE OUTPUT</div>
                                <h2 className="mt-1 text-lg font-semibold">生成结果</h2>
                            </div>
                            <Tag className="m-0 rounded-full">{results.length || "—"}</Tag>
                        </div>
                        {running ? (
                            <div className="mt-5 rounded-xl border border-[#d8e0e4] bg-white p-4 dark:border-stone-700 dark:bg-[#20272c]">
                                <div className="mb-2 flex items-center justify-between text-xs">
                                    <span>{workflowProgress?.message || "正在整理商品细节并生成画面"}</span>
                                    <span className="text-[#bd7841]">{workflowProgress ? `第 ${workflowProgress.attempt}/${workflowProgress.maxAttempts} 次` : "处理中"}</span>
                                </div>
                                <Progress percent={64} showInfo={false} strokeColor="#bd7841" railColor="#e9edef" status="active" />
                            </div>
                        ) : null}
                        <div className="mt-4 grid gap-3">
                            {results.length ? (
                                results.map((item) => (
                                    <div key={item.id} className="overflow-hidden rounded-xl border border-[#d9e0e3] bg-white dark:border-stone-700 dark:bg-[#20272c]">
                                        {item.status === "pending" ? (
                                            <div className="flex aspect-[4/3] items-center justify-center bg-[#e5eaec] text-xs text-[#7d8990] dark:bg-[#171c20]">生成中…</div>
                                        ) : item.status === "failed" ? (
                                            <div className="flex aspect-[4/3] items-center justify-center p-4 text-center text-xs text-red-500">{item.error}</div>
                                        ) : (
                                            <img src={item.url} alt={item.title} className="aspect-[4/3] w-full object-cover" />
                                        )}
                                        <div className="flex items-center justify-between gap-2 p-3">
                                            <span className="truncate text-xs font-medium">{item.title}</span>
                                            {item.status === "success" ? (
                                                <div className="flex items-center gap-1">
                                                    <Tooltip title="保存到我的资产">
                                                        <Button
                                                            type="text"
                                                            size="small"
                                                            disabled={savedResultIds.includes(item.id)}
                                                            icon={savedResultIds.includes(item.id) ? <CheckCircle2 className="size-3.5" /> : <FolderPlus className="size-3.5" />}
                                                            onClick={() => void saveResult(item)}
                                                        />
                                                    </Tooltip>
                                                    <Tooltip title="下载">
                                                        <Button type="text" size="small" icon={<Download className="size-3.5" />} onClick={() => downloadResult(item)} />
                                                    </Tooltip>
                                                </div>
                                            ) : item.status === "failed" ? (
                                                <Button type="text" size="small" icon={<RotateCcw className="size-3.5" />} onClick={retryResult} />
                                            ) : null}
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<span className="text-xs text-[#849096]">生成结果会出现在这里</span>} className="!my-16" />
                            )}
                        </div>
                        {results.some((item) => item.status === "success") ? (
                            <Button block className="!mt-4 !rounded-lg" icon={<Download className="size-4" />} onClick={() => results.filter((item) => item.status === "success").forEach(downloadResult)}>
                                下载本次结果
                            </Button>
                        ) : null}
                    </aside>
                </div>
            </div>
            <PromptSelectDialog open={promptDialogOpen} onOpenChange={setPromptDialogOpen} onSelect={(value, item) => applyLibraryPrompt(value, item?.title || "提示词库预设", item?.id)} />
        </main>
    );
}
