const { contextBridge, ipcRenderer } = require("electron");

function invokeProvider(channel, request) {
    return ipcRenderer.invoke(channel, request).catch((error) => {
        const value = error && typeof error === "object" ? error : {};
        const message = error instanceof Error ? error.message : String(error || "Provider IPC 请求失败");
        const code = typeof value.code === "string" && value.code.trim() ? value.code : inferProviderErrorCode(message);
        const requestId = String(request?.requestId || "");
        return {
            requestId,
            status: 0,
            data: { code, message, request_id: requestId, error: { code, message } },
        };
    });
}

function inferProviderErrorCode(message) {
    if (/api\s*key|密钥|credential|认证|鉴权/i.test(message)) return "AUTH_REQUIRED";
    if (/timeout|timed out|超时/i.test(message)) return "TIMEOUT";
    if (/network|fetch failed|econn|etimedout|enotfound|网络请求失败/i.test(message)) return "NETWORK_ERROR";
    return "IPC_ERROR";
}

contextBridge.exposeInMainWorld("denimNative", {
    pickImages: () => ipcRenderer.invoke("fs:pick-images"),
    pickExportDirectory: () => ipcRenderer.invoke("fs:pick-export-directory"),
    getDefaultExportDirectory: () => ipcRenderer.invoke("fs:default-export-directory"),
    writeFile: (filePath, data) => ipcRenderer.invoke("fs:write-file", { filePath, data }),
    openPath: (target) => ipcRenderer.invoke("shell:open-path", target),
    getCredentialStatus: () => ipcRenderer.invoke("credentials:status"),
    migrateNativeCredentials: (channelIds) => ipcRenderer.invoke("credentials:migrate-native", { channelIds }),
    saveNativeCredential: (channelId, apiKey) => ipcRenderer.invoke("credentials:save-native", { channelId, apiKey }),
    stageNativeCredential: (channelId, apiKey) => ipcRenderer.invoke("credentials:stage-native", { channelId, apiKey }),
    discardStagedNativeCredential: (channelId) => ipcRenderer.invoke("credentials:discard-staged-native", { channelId }),
    removeNativeCredential: (channelId) => ipcRenderer.invoke("credentials:remove-native", { channelId }),
    loadLegacyRendererCredentials: () => ipcRenderer.invoke("credentials:load-legacy-renderer"),
    saveLegacyRendererCredentials: (secrets) => ipcRenderer.invoke("credentials:save-legacy-renderer", secrets),
    saveViapiCredential: (credential) => ipcRenderer.invoke("credentials:save-viapi", credential),
    removeViapiCredential: () => ipcRenderer.invoke("credentials:remove-viapi"),
    dashscopeRequest: (request) => invokeProvider("ai:dashscope-request", request),
    testDashScopeConnection: (request) => invokeProvider("ai:dashscope-test-connection", request),
    dashscopeCancel: (requestId) => ipcRenderer.invoke("ai:dashscope-cancel", requestId),
    viapiRequest: (request) => ipcRenderer.invoke("ai:viapi-request", request),
    viapiCancel: (requestId) => ipcRenderer.invoke("ai:viapi-cancel", requestId),
    openAiRequest: (request) => invokeProvider("ai:openai-request", request),
    openAiCancel: (requestId) => ipcRenderer.invoke("ai:openai-cancel", requestId),
    testOpenAiConnection: (request) => invokeProvider("ai:openai-test-connection", request),
});
