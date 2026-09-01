const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("denimNative", {
    pickImages: () => ipcRenderer.invoke("fs:pick-images"),
    pickExportDirectory: () => ipcRenderer.invoke("fs:pick-export-directory"),
    getDefaultExportDirectory: () => ipcRenderer.invoke("fs:default-export-directory"),
    writeFile: (filePath, data) => ipcRenderer.invoke("fs:write-file", { filePath, data }),
    openPath: (target) => ipcRenderer.invoke("shell:open-path", target),
    readSecret: (key) => ipcRenderer.invoke("secure:read", key),
    writeSecret: (key, value) => ipcRenderer.invoke("secure:write", { key, value }),
    dashscopeRequest: (request) => ipcRenderer.invoke("ai:dashscope-request", request),
    dashscopeCancel: (requestId) => ipcRenderer.invoke("ai:dashscope-cancel", requestId),
});
