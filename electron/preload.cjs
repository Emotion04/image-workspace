const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("denimNative", {
    pickImages: () => ipcRenderer.invoke("fs:pick-images"),
    pickExportDirectory: () => ipcRenderer.invoke("fs:pick-export-directory"),
    getDefaultExportDirectory: () => ipcRenderer.invoke("fs:default-export-directory"),
    writeFile: (filePath, data) => ipcRenderer.invoke("fs:write-file", { filePath, data }),
    openPath: (target) => ipcRenderer.invoke("shell:open-path", target),
    getCredentialStatus: () => ipcRenderer.invoke("credentials:status"),
    migrateNativeCredentials: (channelIds) => ipcRenderer.invoke("credentials:migrate-native", { channelIds }),
    saveNativeCredential: (channelId, apiKey) => ipcRenderer.invoke("credentials:save-native", { channelId, apiKey }),
    removeNativeCredential: (channelId) => ipcRenderer.invoke("credentials:remove-native", { channelId }),
    loadLegacyRendererCredentials: () => ipcRenderer.invoke("credentials:load-legacy-renderer"),
    saveLegacyRendererCredentials: (secrets) => ipcRenderer.invoke("credentials:save-legacy-renderer", secrets),
    saveViapiCredential: (credential) => ipcRenderer.invoke("credentials:save-viapi", credential),
    removeViapiCredential: () => ipcRenderer.invoke("credentials:remove-viapi"),
    dashscopeRequest: (request) => ipcRenderer.invoke("ai:dashscope-request", request),
    dashscopeCancel: (requestId) => ipcRenderer.invoke("ai:dashscope-cancel", requestId),
    viapiRequest: (request) => ipcRenderer.invoke("ai:viapi-request", request),
    viapiCancel: (requestId) => ipcRenderer.invoke("ai:viapi-cancel", requestId),
});
