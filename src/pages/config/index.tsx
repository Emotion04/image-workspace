import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { AppConfigPanel } from "@/components/layout/app-config-modal";
import { Button, Card, Input, InputNumber, Space, Typography } from "antd";
import { FolderOpen } from "lucide-react";
import { useConfigStore } from "@/stores/use-config-store";

export default function ConfigPage() {
    const { t } = useTranslation();
    const config = useConfigStore((state) => state.config);
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const pickExportDirectory = async () => {
        const selected = await window.denimNative?.pickExportDirectory();
        if (selected) updateConfig("exportDirectory", selected);
    };
    useEffect(() => {
        if (config.exportDirectory || !window.denimNative?.getDefaultExportDirectory) return;
        void window.denimNative.getDefaultExportDirectory().then((directory) => {
            if (directory) updateConfig("exportDirectory", directory);
        });
    }, [config.exportDirectory, updateConfig]);

    return (
        <main className="h-full overflow-y-auto bg-background">
            <div className="mx-auto max-w-6xl px-6 py-6">
                <div className="mb-5">
                    <h1 className="text-xl font-semibold text-stone-950 dark:text-stone-100">{t("config.title")}</h1>
                    <p className="mt-1 text-sm text-stone-500">{t("config.description")}</p>
                </div>
                <Card className="mb-5" title="工作台与批量任务" extra={<Typography.Text type="secondary">本机设置</Typography.Text>}>
                    <div className="grid gap-5 md:grid-cols-3">
                        <label className="grid gap-2 text-sm">
                            <span>最大并发</span>
                            <InputNumber min={1} max={4} value={Number(config.batchConcurrency) || 2} onChange={(value) => updateConfig("batchConcurrency", String(value || 2))} />
                        </label>
                        <label className="grid gap-2 text-sm">
                            <span>单批最大任务数</span>
                            <InputNumber min={1} max={100} value={Number(config.batchMaxItems) || 20} onChange={(value) => updateConfig("batchMaxItems", String(value || 20))} />
                        </label>
                        <label className="grid gap-2 text-sm">
                            <span>预算提醒（可选）</span>
                            <Input value={config.budgetAlert} onChange={(event) => updateConfig("budgetAlert", event.target.value)} placeholder="例如 100" suffix="元" />
                        </label>
                    </div>
                    <div className="mt-5 grid gap-2 text-sm">
                        <span>默认导出目录</span>
                        <Space.Compact className="w-full">
                            <Input value={config.exportDirectory} onChange={(event) => updateConfig("exportDirectory", event.target.value)} placeholder="Electron 中默认使用 图片/Denim Studio" />
                            <Button icon={<FolderOpen className="size-4" />} onClick={() => void pickExportDirectory()}>
                                选择
                            </Button>
                        </Space.Compact>
                        <Typography.Text type="secondary">导出目录默认创建在 Windows 图片文件夹下的 Denim Studio；也可以改成项目目录，方便排错和携带。</Typography.Text>
                    </div>
                </Card>
                <AppConfigPanel />
            </div>
        </main>
    );
}
