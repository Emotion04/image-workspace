const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { requestDashScope, testDashScopeConnection, cancelDashScope } = require("./dashscope-http.cjs");
const { getCredentialStatus, loadLegacyRendererCredentials, migrateNativeChannelCredentials, removeNativeChannelCredential, saveLegacyRendererCredentials, saveNativeChannelCredential, stageNativeChannelCredential, discardStagedNativeChannelCredential, saveViapiCredential, removeViapiCredential } = require("./credential-vault.cjs");
const { requestViapi, cancelViapi } = require("./viapi.cjs");
const { requestOpenAiCompatible, testOpenAiCompatibleConnection, cancelOpenAiCompatible } = require("./openai-compatible.cjs");

const isDev = !app.isPackaged;

function createWindow() {
    const window = new BrowserWindow({
        width: 1480,
        height: 960,
        minWidth: 1100,
        minHeight: 720,
        backgroundColor: "#f5f6f7",
        title: "Denim Studio",
        webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    if (isDev) window.loadURL("http://localhost:3000");
    else window.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}

ipcMain.handle("fs:pick-images", async () => {
    const result = await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"], filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp"] }] });
    return result.canceled ? [] : result.filePaths;
});
ipcMain.handle("fs:pick-export-directory", async () => {
    const result = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle("fs:default-export-directory", async () => {
    const directory = path.join(app.getPath("pictures"), "Denim Studio");
    await fs.mkdir(directory, { recursive: true });
    return directory;
});
ipcMain.handle("fs:write-file", async (_event, { filePath, data }) => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, Buffer.from(data, "base64"));
    return filePath;
});
ipcMain.handle("shell:open-path", async (_event, target) => shell.openPath(target));
ipcMain.handle("credentials:status", async () => getCredentialStatus(app, safeStorage));
ipcMain.handle("credentials:migrate-native", async (_event, payload) => migrateNativeChannelCredentials(app, safeStorage, payload));
ipcMain.handle("credentials:save-native", async (_event, payload) => saveNativeChannelCredential(app, safeStorage, payload));
ipcMain.handle("credentials:stage-native", async (_event, payload) => stageNativeChannelCredential(app, safeStorage, payload));
ipcMain.handle("credentials:discard-staged-native", async (_event, payload) => discardStagedNativeChannelCredential(app, safeStorage, payload));
ipcMain.handle("credentials:remove-native", async (_event, payload) => removeNativeChannelCredential(app, safeStorage, payload));
ipcMain.handle("credentials:load-legacy-renderer", async () => loadLegacyRendererCredentials(app, safeStorage));
ipcMain.handle("credentials:save-legacy-renderer", async (_event, payload) => saveLegacyRendererCredentials(app, safeStorage, payload));
ipcMain.handle("credentials:save-viapi", async (_event, payload) => saveViapiCredential(app, safeStorage, payload));
ipcMain.handle("credentials:remove-viapi", async () => removeViapiCredential(app, safeStorage));
ipcMain.handle("ai:dashscope-request", async (_event, payload) => requestDashScope(app, safeStorage, payload));
ipcMain.handle("ai:dashscope-test-connection", async (_event, payload) => testDashScopeConnection(app, safeStorage, payload));
ipcMain.handle("ai:dashscope-cancel", async (_event, requestId) => cancelDashScope(requestId));
ipcMain.handle("ai:viapi-request", async (_event, payload) => requestViapi(app, safeStorage, payload));
ipcMain.handle("ai:viapi-cancel", async (_event, requestId) => cancelViapi(requestId));
ipcMain.handle("ai:openai-request", async (_event, payload) => requestOpenAiCompatible(app, safeStorage, payload));
ipcMain.handle("ai:openai-test-connection", async (_event, payload) => testOpenAiCompatibleConnection(app, safeStorage, payload));
ipcMain.handle("ai:openai-cancel", async (_event, requestId) => cancelOpenAiCompatible(requestId));

app.whenReady().then(() => {
    createWindow();
    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});
app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});
