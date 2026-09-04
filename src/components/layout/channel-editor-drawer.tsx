import { Alert, App, Button, Drawer, Input, Segmented, Select, Space } from "antd";
import { Clipboard, ListPlus, Trash2, Wifi } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { defaultBaseUrlForApiFormat, guessCapability, normalizeChannelModels, type ApiCallFormat, type ChannelModel, type ModelCapability, type ModelChannel, type OpenAiWireApi } from "@/stores/use-config-store";
import { ModelScriptEditor } from "./model-script-editor";
import { ModelSelectModal } from "./model-select-modal";
import { testChannelConnection } from "@/services/api/image";
import { copyDiagnosticText, describeConnectionError, type ConnectionDiagnostic } from "@/services/api/connection-diagnostics";
import { StatusIndicator, type StatusIndicatorState } from "@/components/ui/motion/status-indicator";

type ScriptTarget = { name: string; capability: ModelCapability; value: string };

export function ChannelEditorDrawer({ open, channel, onSave, onClose }: { open: boolean; channel: ModelChannel | null; onSave: (channel: ModelChannel) => void; onClose: () => void }) {
    const { message } = App.useApp();
    const { t } = useTranslation();
    const [draft, setDraft] = useState<ModelChannel | null>(channel);
    const [selectOpen, setSelectOpen] = useState(false);
    const [scriptTarget, setScriptTarget] = useState<ScriptTarget | null>(null);
    const [testing, setTesting] = useState(false);
    const [testError, setTestError] = useState<ConnectionDiagnostic | null>(null);
    const [testStatus, setTestStatus] = useState<StatusIndicatorState>("idle");
    const apiFormatOptions: Array<{ label: string; value: ApiCallFormat }> = [
        { label: "OpenAI", value: "openai" },
        { label: "Gemini", value: "gemini" },
        { label: "DashScope / 通义", value: "dashscope" },
    ];
    const openAiWireApiOptions: Array<{ label: string; value: OpenAiWireApi }> = [
        { label: "Images API", value: "images" },
        { label: "Responses image_generation", value: "responses" },
    ];
    const capabilityOptions: Array<{ label: string; value: ModelCapability }> = ["image", "video", "text", "audio"].map((value) => ({ label: t(`config.channelEditor.capabilities.${value}`), value: value as ModelCapability }));

    useEffect(() => {
        if (open && channel) {
            setDraft(channel);
            setTestError(null);
            setTestStatus("idle");
        }
    }, [open, channel]);

    if (!draft) return null;

    const patch = (value: Partial<ModelChannel>) => {
        setDraft((current) => (current ? { ...current, ...value } : current));
        setTestError(null);
        setTestStatus("idle");
    };
    const setModels = (models: ChannelModel[]) => patch({ models });

    const changeApiFormat = (apiFormat: ApiCallFormat) => {
        const baseUrl = !draft.baseUrl.trim() || draft.baseUrl.trim() === defaultBaseUrlForApiFormat(draft.apiFormat) ? defaultBaseUrlForApiFormat(apiFormat) : draft.baseUrl;
        patch({ apiFormat, baseUrl, wireApi: apiFormat === "openai" ? draft.wireApi || "images" : undefined });
    };

    const applySelection = (names: string[], discoveredModels: ChannelModel[] = []) => {
        const map = new Map(draft.models.map((model) => [model.name, model]));
        const discovered = new Map(discoveredModels.map((model) => [model.name, model]));
        setModels(names.map((name) => map.get(name) || discovered.get(name) || { name, capability: guessCapability(name) }));
    };

    const setCapability = (name: string, capability: ModelCapability) => setModels(draft.models.map((model) => (model.name === name ? { ...model, capability } : model)));
    const setScript = (name: string, script: string) => setModels(draft.models.map((model) => (model.name === name ? { ...model, script: script || undefined } : model)));
    const removeModel = (name: string) => setModels(draft.models.filter((model) => model.name !== name));

    const test = async () => {
        setTesting(true);
        setTestError(null);
        setTestStatus("loading");
        try {
            const models = await testChannelConnection(draft);
            setTestStatus("success");
            message.success(t("config.channelEditor.connectionSucceeded", { count: models.length }));
        } catch (error) {
            const diagnostic = describeConnectionError(error, draft);
            setTestError(diagnostic);
            setTestStatus("error");
            const copied = await copyDiagnosticText(diagnostic.clipboardText);
            message.error(`${diagnostic.summary}${copied ? `（${t("config.channelEditor.connectionDetailsCopied")}）` : ""}`);
        } finally {
            setTesting(false);
        }
    };

    const copyTestError = async () => {
        if (!testError) return;
        const copied = await copyDiagnosticText(testError.clipboardText);
        message[copied ? "success" : "error"](t(copied ? "config.channelEditor.connectionDetailsCopied" : "config.channelEditor.connectionCopyFailed"));
    };

    const close = () => {
        if (draft.apiFormat === "dashscope" || draft.apiFormat === "openai") void window.denimNative?.discardStagedNativeCredential(draft.id);
        onClose();
    };

    const save = () => {
        onSave({ ...draft, name: draft.name.trim() || t("config.channels.unnamed"), models: normalizeChannelModels(draft.models) });
        if (draft.apiFormat === "dashscope" || draft.apiFormat === "openai") void window.denimNative?.discardStagedNativeCredential(draft.id);
        onClose();
    };

    return (
        <Drawer
            open={open}
            size={640}
            title={t("config.channelEditor.title")}
            onClose={close}
            styles={{ body: { paddingTop: 16 } }}
            extra={
                <Space>
                    <Button onClick={close}>{t("common.cancel")}</Button>
                    <Button icon={<Wifi className="size-4" />} loading={testing} onClick={() => void test()}>
                        {t("config.channelEditor.testConnection")}
                    </Button>
                    <StatusIndicator state={testing ? "idle" : testStatus} label={testStatus === "success" ? t("config.channelEditor.connectionVerified") : undefined} />
                    <Button type="primary" onClick={save}>
                        {t("common.save")}
                    </Button>
                </Space>
            }
        >
            <div className="grid gap-4 md:grid-cols-2">
                <label className="block">
                    <span className="mb-1 block text-sm font-medium">{t("config.channelEditor.name")}</span>
                    <Input value={draft.name} onChange={(event) => patch({ name: event.target.value })} />
                </label>
                <label className="block">
                    <span className="mb-1 block text-sm font-medium">{t("config.channelEditor.protocol")}</span>
                    <Select className="w-full" value={draft.apiFormat} options={apiFormatOptions} onChange={changeApiFormat} />
                </label>
                {draft.apiFormat === "openai" ? (
                    <label className="block md:col-span-2">
                        <span className="mb-1 block text-sm font-medium">{t("config.channelEditor.imageProtocol")}</span>
                        <Select className="w-full" value={draft.wireApi || "images"} options={openAiWireApiOptions} onChange={(wireApi) => patch({ wireApi })} />
                        <span className="mt-1 block text-xs text-stone-500">{t("config.channelEditor.imageProtocolDescription")}</span>
                    </label>
                ) : null}
                <label className="block md:col-span-2">
                    <span className="mb-1 block text-sm font-medium">{t("config.channelEditor.baseUrl")}</span>
                    <Input value={draft.baseUrl} onChange={(event) => patch({ baseUrl: event.target.value })} placeholder="https://api.example.com" />
                </label>
                <label className="block md:col-span-2">
                    <span className="mb-1 block text-sm font-medium">API Key</span>
                    <Input.Password value={draft.apiKey} onChange={(event) => patch({ apiKey: event.target.value })} placeholder={draft.credentialConfigured ? "已安全保存；留空不变" : "sk-..."} />
                    {draft.credentialConfigured && draft.apiFormat === "dashscope" ? <span className="mt-1 block text-xs text-stone-500">DashScope 密钥仅保存在桌面端加密存储中。</span> : null}
                </label>
            </div>

            {testError ? (
                <Alert
                    className="mt-4"
                    type="error"
                    showIcon
                    title={testError.summary}
                    description={
                        <div className="space-y-2">
                            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md bg-red-50 p-2 text-xs leading-5 text-red-900 dark:bg-red-950/30 dark:text-red-100">{testError.details}</pre>
                            <Button size="small" icon={<Clipboard className="size-3.5" />} onClick={() => void copyTestError()}>
                                {t("config.channelEditor.copyConnectionDetails")}
                            </Button>
                        </div>
                    }
                />
            ) : null}

            <div className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                    <div className="text-sm font-semibold">{t("config.channelEditor.models")}</div>
                    <div className="mt-0.5 text-xs text-stone-500">{t("config.channelEditor.modelDescription", { count: draft.models.length })}</div>
                </div>
                <Button type="primary" icon={<ListPlus className="size-4" />} onClick={() => setSelectOpen(true)}>
                    {t("config.channelEditor.selectModels")}
                </Button>
            </div>

            <div className="space-y-2 rounded-lg border border-stone-200 p-2 dark:border-stone-800">
                {draft.models.length ? (
                    draft.models.map((model) => (
                        <div key={model.name} className="flex flex-wrap items-center gap-3 rounded-md px-2 py-1.5 hover:bg-stone-50 dark:hover:bg-stone-900/40">
                            <span className="min-w-0 flex-1 truncate text-sm" title={model.name}>
                                {model.name}
                            </span>
                            <div className="flex shrink-0 items-center gap-2">
                                <Segmented size="small" value={model.capability} options={capabilityOptions} onChange={(value) => setCapability(model.name, value as ModelCapability)} />
                                <Button size="small" type={model.script ? "primary" : "default"} ghost={Boolean(model.script)} onClick={() => setScriptTarget({ name: model.name, capability: model.capability, value: model.script || "" })}>
                                    {t(model.script ? "config.channelEditor.scriptReady" : "config.channelEditor.script")}
                                </Button>
                                <Button size="small" danger type="text" icon={<Trash2 className="size-3.5" />} onClick={() => removeModel(model.name)} />
                            </div>
                        </div>
                    ))
                ) : (
                    <div className="px-2 py-8 text-center text-sm text-stone-500">{t("config.channelEditor.empty")}</div>
                )}
            </div>

            <ModelSelectModal open={selectOpen} channel={draft} selectedNames={draft.models.map((model) => model.name)} onConfirm={applySelection} onClose={() => setSelectOpen(false)} />

            <ModelScriptEditor
                open={Boolean(scriptTarget)}
                capability={scriptTarget?.capability || "text"}
                modelName={scriptTarget?.name || ""}
                value={scriptTarget?.value || ""}
                onSave={(script) => scriptTarget && setScript(scriptTarget.name, script)}
                onClose={() => setScriptTarget(null)}
            />
        </Drawer>
    );
}
