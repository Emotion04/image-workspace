import { saveAs } from "file-saver";

import i18n from "@/i18n";
import { isNativeDesktopShell } from "@/lib/native-secure-storage";
import { useConfigStore, type AiConfig, type WebdavSyncConfig } from "@/stores/use-config-store";
import { usePromptSourceStore, type PromptSourceSchedule } from "@/stores/use-prompt-source-store";
import type { PromptSource } from "@/services/api/prompt-source-presets";

type AppConfigFile = {
    app: "infinite-canvas";
    version: 1;
    exportedAt: string;
    config: AiConfig;
    webdav: WebdavSyncConfig;
    promptSources: {
        sources: PromptSource[];
        schedule: PromptSourceSchedule;
    };
};

export function exportAppConfig() {
    const { config, webdav } = useConfigStore.getState();
    const { sources, schedule } = usePromptSourceStore.getState();
    const data: AppConfigFile = {
        app: "infinite-canvas",
        version: 1,
        exportedAt: new Date().toISOString(),
        config: { ...config, apiKey: "", viapi: { ...config.viapi, accessKeyId: "", accessKeySecret: "", credentialConfigured: false }, channels: config.channels.map((channel) => ({ ...channel, apiKey: "", credentialConfigured: false })) },
        webdav: { ...webdav, password: "" },
        promptSources: { sources, schedule },
    };
    saveAs(new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" }), "infinite-canvas-config.json");
}

export async function importAppConfig(file: File) {
    let data: AppConfigFile;
    try {
        data = JSON.parse(await file.text()) as AppConfigFile;
    } catch {
        throw new Error(i18n.t("config.invalidFile"));
    }
    if (data.app !== "infinite-canvas" || data.version !== 1 || !data.config || !data.webdav || !data.promptSources) throw new Error(i18n.t("config.invalidFile"));
    // On desktop, replaceConfig hands any legacy DashScope key to the native
    // vault and strips it from the renderer state as part of one-time migration.
    useConfigStore.getState().replaceConfig(data.config);
    useConfigStore.setState({ webdav: data.webdav });
    usePromptSourceStore.setState(data.promptSources);
}
