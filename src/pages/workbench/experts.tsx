import { ArrowRight, Check, Pin, Sparkles } from "lucide-react";
import { Button, Tag } from "antd";
import { useNavigate } from "react-router-dom";
import { TASK_DEFINITIONS, TASK_FAMILY_LABELS, type TaskDefinition } from "@/domain/tasks/task-registry";
import { workbenchPath } from "@/domain/tasks/launch-intent";
import { useTaskPreferencesStore } from "@/stores/use-task-preferences-store";

export default function ExpertsPage() {
    const navigate = useNavigate();
    const pinnedTaskIds = useTaskPreferencesStore((state) => state.pinnedTaskIds);
    const togglePinned = useTaskPreferencesStore((state) => state.togglePinned);
    return (
        <main className="h-full overflow-y-auto bg-[#f5f6f7] text-[#18212a] dark:bg-[#111417] dark:text-stone-100">
            <div className="mx-auto max-w-[1320px] px-6 pb-16 pt-8">
                <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#67747d]">DENIM STUDIO / TASKS</div>
                        <h1 className="font-[Georgia] text-4xl tracking-tight">任务</h1>
                        <p className="mt-2 max-w-xl text-sm text-[#67747d]">把常用的商品图处理流程整理成可重复使用的任务。每个任务都保留输入、阶段、输出和校验规则。</p>
                    </div>
                    <Button onClick={() => navigate("/workbench")}>返回工作台</Button>
                </div>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {TASK_DEFINITIONS.map((task) => (
                        <TaskCard key={task.id} task={task} pinned={pinnedTaskIds.includes(task.id)} onTogglePinned={() => togglePinned(task.id)} onUse={() => navigate(workbenchPath({ taskId: task.id }))} />
                    ))}
                </div>
                <div className="mt-8 rounded-[16px] border border-[#dfe4e7] bg-[#fffaf5] p-5 dark:border-stone-800 dark:bg-[#261d17]">
                    <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex size-8 items-center justify-center rounded-lg bg-[#f1dfca] text-[#b96f36]">
                            <Check className="size-4" />
                        </div>
                        <div>
                            <h3 className="font-semibold">任务的底层逻辑</h3>
                            <p className="mt-1 text-sm leading-6 text-[#758088]">任务是可执行的流程配方，不只是提示词。输入策略、阶段、模型适配器、失败重试和结果保存由共享执行器负责。</p>
                        </div>
                    </div>
                </div>
            </div>
        </main>
    );
}

function TaskCard({ task, pinned, onTogglePinned, onUse }: { task: TaskDefinition; pinned: boolean; onTogglePinned: () => void; onUse: () => void }) {
    return (
        <article className="group rounded-[16px] border border-[#dfe4e7] bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(42,55,64,.08)] dark:border-stone-800 dark:bg-[#191e22]">
                            <div className="flex items-start justify-between">
                                <div className="flex size-11 items-center justify-center rounded-xl" style={{ background: task.color }}>
                                    <Sparkles className="size-5 text-[#34424b]" />
                                </div>
                                <div className="flex items-center gap-2">
                                    <Tag className="m-0 rounded-full">{TASK_FAMILY_LABELS[task.family]}</Tag>
                                    <button type="button" aria-label={pinned ? "取消常用" : "设为常用"} onClick={onTogglePinned} className="grid size-7 place-items-center rounded-md text-[#9aa4aa] hover:bg-black/5 hover:text-[#bd7640] dark:hover:bg-white/10">
                                        <Pin className="size-3.5" fill={pinned ? "currentColor" : "none"} />
                                    </button>
                                </div>
                            </div>
                            <h2 className="mt-5 text-xl font-semibold">{task.title}</h2>
                            <p className="mt-2 min-h-10 text-sm leading-6 text-[#77848b]">{task.description}</p>
                            <div className="mt-5 rounded-xl bg-[#f7f9fa] p-3 text-xs leading-5 text-[#69777f] dark:bg-[#14181b]">{task.implementations.map((implementation) => implementation.label).join(" · ")}</div>
                            <div className="mt-4 flex items-center gap-2 text-xs text-[#7c8990]">
                                <span>{task.supportsBatch ? "支持批量" : "单次处理"}</span>
                                <span>·</span>
                                <span>{task.supportsCanvas ? "支持画布" : "工作台"}</span>
                            </div>
                            <Button block className="!mt-4" icon={<ArrowRight className="size-4" />} onClick={onUse}>
                                在工作台使用
                            </Button>
        </article>
    );
}
