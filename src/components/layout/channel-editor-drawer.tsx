import { App, Button, Drawer, Input, Segmented, Select, Space } from "antd";
import { ListPlus, Trash2, Wifi } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { defaultBaseUrlForApiFormat, guessCapability, normalizeChannelModels, type ApiCallFormat, type ChannelModel, type ModelCapability, type ModelChannel, type OpenAiWireApi } from "@/stores/use-config-store";
import { ModelScriptEditor } from "./model-script-editor";
import { ModelSelectModal } from "./model-select-modal";
import { testChannelConnection } from "@/services/api/image";

type ScriptTarget = { name: string; capability: ModelCapability; value: string };

export function ChannelEditorDrawer({ open, channel, onSave, onClose }: { open: boolean; channel: ModelChannel | null; onSave: (channel: ModelChannel) => void; onClose: () => void }) {
    const { message } = App.useApp();
    const { t } = useTranslation();
    const [draft, setDraft] = useState<ModelChannel | null>(channel);
    const [selectOpen, setSelectOpen] = useState(false);
    const [scriptTarget, setScriptTarget] = useState<ScriptTarget | null>(null);
    const [testing, setTesting] = useState(false);
    const [testedSignature, setTestedSignature] = useState("");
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
            setTestedSignature("");
        }
    }, [open, channel]);

    if (!draft) return null;

    const patch = (value: Partial<ModelChannel>) => setDraft((current) => (current ? { ...current, ...value } : current));
    const signature = JSON.stringify({ apiFormat: draft.apiFormat, baseUrl: draft.baseUrl.trim(), apiKey: draft.apiKey, wireApi: draft.wireApi, requestHeaders: draft.requestHeaders });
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
        try {
            const models = await testChannelConnection(draft);
            setTestedSignature(signature);
            message.success(t("config.channelEditor.connectionSucceeded", { count: models.length }));
        } catch (error) {
            setTestedSignature("");
            message.error(error instanceof Error ? error.message : t("config.channelEditor.connectionFailed"));
        } finally {
            setTesting(false);
        }
    };

    const close = () => {
        if (draft.apiFormat === "dashscope" || draft.apiFormat === "openai") void window.denimNative?.discardStagedNativeCredential(draft.id);
        onClose();
    };

    const save = () => {
        if (signature !== testedSignature) {
            message.warning(t("config.channelEditor.testBeforeSave"));
            return;
        }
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
                    <Button type="primary" disabled={signature !== testedSignature} onClick={save}>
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
