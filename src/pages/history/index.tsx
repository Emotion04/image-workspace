import { Download, FolderPlus, RefreshCw, Trash2 } from "lucide-react";
import { App, Button, Empty, Image, Popconfirm, Tag } from "antd";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { clearGenerationHistory, listGenerationHistory, removeGenerationHistory, type GenerationHistoryRecord } from "@/services/generation-history";
import { uploadImage } from "@/services/image-storage";
import { useAssetStore } from "@/stores/use-asset-store";
import { workbenchPath } from "@/domain/tasks/launch-intent";

export default function HistoryPage() {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const addAsset = useAssetStore((state) => state.addAsset);
    const [records, setRecords] = useState<GenerationHistoryRecord[]>([]);
    const [loading, setLoading] = useState(true);

    const refresh = useCallback(async () => {
        setLoading(true);
        try {
            setRecords(await listGenerationHistory("image"));
        } catch (error) {
            message.error(error instanceof Error ? error.message : "读取历史记录失败");
        } finally {
            setLoading(false);
        }
    }, [message]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    const saveImage = async (record: GenerationHistoryRecord, image: GenerationHistoryRecord["images"][number], index: number) => {
        if (!image.dataUrl) return;
        const stored = await uploadImage(image.dataUrl);
        addAsset({
            kind: "image",
            title: `${record.title} ${index + 1}`,
            coverUrl: stored.url,
            tags: ["历史记录", record.taskFamily || "生图"],
            origin: "generated",
            source: "生成历史",
            lineage: { taskId: record.taskId, provider: record.provider, model: record.model },
            data: { dataUrl: stored.url, storageKey: stored.storageKey, width: stored.width, height: stored.height, bytes: stored.bytes, mimeType: stored.mimeType },
        });
        message.success("已保存到我的资产");
    };

    const download = (record: GenerationHistoryRecord, image: GenerationHistoryRecord["images"][number], index: number) => {
        if (!image.dataUrl) return;
        const anchor = document.createElement("a");
        anchor.href = image.dataUrl;
        anchor.download = `${record.title || "生成结果"}-${index + 1}.png`;
        anchor.click();
    };

    const clearAll = async () => {
        await clearGenerationHistory("image");
        await refresh();
        message.success("已清理生成历史");
    };

    return (
        <main className="h-full overflow-y-auto bg-[#f5f6f7] px-6 py-8 text-[#18212a] dark:bg-[#111417] dark:text-stone-100">
            <div className="mx-auto max-w-[1320px] pb-16">
                <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#67747d]">DENIM STUDIO / HISTORY</div>
                        <h1 className="font-[Georgia] text-4xl tracking-tight">历史记录</h1>
                        <p className="mt-2 text-sm text-[#67747d]">生成结果先保存在本机历史中。确认可用后，再保存到我的资产。</p>
                    </div>
                    <div className="flex gap-2">
                        <Button icon={<RefreshCw className="size-4" />} loading={loading} onClick={() => void refresh()}>刷新</Button>
                        <Popconfirm title="清空全部生成历史？" description="历史中的图片也会被删除，已保存到资产的图片不受影响。" onConfirm={() => void clearAll()} okText="清空" cancelText="取消">
                            <Button danger icon={<Trash2 className="size-4" />} disabled={!records.length}>清空历史</Button>
                        </Popconfirm>
                    </div>
                </div>
                {!records.length && !loading ? <Empty description="暂无生成记录" className="py-24" /> : null}
                <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                    {records.map((record) => (
                        <article key={record.id} className="overflow-hidden rounded-2xl border border-[#dfe4e7] bg-white dark:border-stone-800 dark:bg-[#191e22]">
                            <div className="grid grid-cols-2 gap-1 bg-[#e7ecee] p-1 dark:bg-stone-900">
                                {record.images.map((image, index) => (
                                    <Image key={image.id} src={image.dataUrl} alt={`${record.title} ${index + 1}`} preview className="aspect-square !w-full object-cover" />
                                ))}
                            </div>
                            <div className="p-4">
                                <div className="flex items-start justify-between gap-3">
                                    <h2 className="truncate text-sm font-semibold">{record.title || "未命名生成"}</h2>
                                    <Tag color={record.status === "success" ? "green" : "red"}>{record.status === "success" ? "成功" : record.status === "partial" ? "部分成功" : "失败"}</Tag>
                                </div>
                                <div className="mt-2 flex flex-wrap gap-1.5 text-xs text-stone-500"><span>{record.provider || "模型"}</span><span>·</span><span>{record.model || ""}</span><span>·</span><span>{new Date(record.createdAt).toLocaleString()}</span></div>
                                <p className="mt-3 line-clamp-3 whitespace-pre-wrap text-xs leading-5 text-stone-600 dark:text-stone-300">{record.prompt}</p>
                                <div className="mt-4 flex flex-wrap gap-2">
                                    {record.images.map((image, index) => (
                                        <span key={image.id} className="flex gap-1">
                                            <Button size="small" icon={<FolderPlus className="size-3.5" />} onClick={() => void saveImage(record, image, index)}>保存</Button>
                                            <Button size="small" icon={<Download className="size-3.5" />} onClick={() => download(record, image, index)}>下载</Button>
                                        </span>
                                    ))}
                                    <Button size="small" type="link" onClick={() => navigate(workbenchPath({ taskId: record.taskId, historyId: record.id }))}>再次使用</Button>
                                    <Button size="small" danger type="text" icon={<Trash2 className="size-3.5" />} onClick={() => void removeGenerationHistory([record.id]).then(refresh)} />
                                </div>
                            </div>
                        </article>
                    ))}
                </div>
            </div>
        </main>
    );
}
