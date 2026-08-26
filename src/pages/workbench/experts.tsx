import { ArrowRight, Check, Plus, SlidersHorizontal, Sparkles } from "lucide-react";
import { Button, Tag } from "antd";
import { useNavigate } from "react-router-dom";
import { EXPERT_PRESETS } from "./data";

export default function ExpertsPage() {
    const navigate = useNavigate();
    return (
        <main className="h-full overflow-y-auto bg-[#f5f6f7] text-[#18212a] dark:bg-[#111417] dark:text-stone-100">
            <div className="mx-auto max-w-[1320px] px-6 pb-16 pt-8">
                <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#67747d]">DENIM STUDIO / EXPERTS</div>
                        <h1 className="font-[Georgia] text-4xl tracking-tight">专家预设</h1>
                        <p className="mt-2 max-w-xl text-sm text-[#67747d]">把复杂的提示词、商品约束和输出比例整理成美工可以直接使用的工作流。预设可以补充，不会锁死你的输入方式。</p>
                    </div>
                    <Button icon={<Plus className="size-4" />}>新建专家</Button>
                </div>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {EXPERT_PRESETS.map((preset, index) => (
                        <article key={preset.id} className="group rounded-[16px] border border-[#dfe4e7] bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(42,55,64,.08)] dark:border-stone-800 dark:bg-[#191e22]">
                            <div className="flex items-start justify-between">
                                <div className="flex size-11 items-center justify-center rounded-xl" style={{ background: preset.color }}>
                                    <Sparkles className="size-5 text-[#34424b]" />
                                </div>
                                <Tag className="m-0 rounded-full">{String(index + 1).padStart(2, "0")}</Tag>
                            </div>
                            <h2 className="mt-5 text-xl font-semibold">{preset.name}</h2>
                            <p className="mt-2 min-h-10 text-sm leading-6 text-[#77848b]">{preset.description}</p>
                            <div className="mt-5 rounded-xl bg-[#f7f9fa] p-3 text-xs leading-5 text-[#69777f] dark:bg-[#14181b]">{preset.prompt}</div>
                            <div className="mt-4 flex items-center justify-between">
                                <div className="flex gap-1">
                                    {preset.outputs.map((output) => (
                                        <span key={output} className="rounded-full border border-[#dfe4e7] px-2 py-0.5 text-[11px] text-[#7c8990]">
                                            {output}
                                        </span>
                                    ))}
                                </div>
                                <Button type="text" icon={<SlidersHorizontal className="size-4" />} />
                            </div>
                            <Button block className="!mt-4" icon={<ArrowRight className="size-4" />} onClick={() => navigate("/workbench")}>
                                在工作台使用
                            </Button>
                        </article>
                    ))}
                </div>
                <div className="mt-8 rounded-[16px] border border-[#dfe4e7] bg-[#fffaf5] p-5 dark:border-stone-800 dark:bg-[#261d17]">
                    <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex size-8 items-center justify-center rounded-lg bg-[#f1dfca] text-[#b96f36]">
                            <Check className="size-4" />
                        </div>
                        <div>
                            <h3 className="font-semibold">预设的底层逻辑</h3>
                            <p className="mt-1 text-sm leading-6 text-[#758088]">预设只提供专家提示词和约束；上传图片后的商品识别、提示词补全、模型选择和失败重试由工作台运行时负责。后续可以为不同供应商增加专属适配器。</p>
                        </div>
                    </div>
                </div>
            </div>
        </main>
    );
}
