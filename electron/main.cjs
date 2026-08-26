const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");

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
ipcMain.handle("secure:read", async (_event, key) => {
    if (!safeStorage.isEncryptionAvailable()) return null;
    try {
        const filePath = path.join(app.getPath("userData"), `${key.replace(/[^a-z0-9_-]/gi, "_")}.secret`);
        const encrypted = await fs.readFile(filePath, "utf8");
        return safeStorage.decryptString(Buffer.from(encrypted, "base64"));
    } catch {
        return null;
    }
});
ipcMain.handle("secure:write", async (_event, { key, value }) => {
    if (!safeStorage.isEncryptionAvailable()) return;
    const filePath = path.join(app.getPath("userData"), `${key.replace(/[^a-z0-9_-]/gi, "_")}.secret`);
    const encrypted = safeStorage.encryptString(String(value));
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, encrypted.toString("base64"), "utf8");
});

app.whenReady().then(() => {
    createWindow();
    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});
app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});
