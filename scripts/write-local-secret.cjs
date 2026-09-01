const { app, safeStorage } = require("electron");
const { SECRET_KEY, readEncrypted, secretFilePath, writeEncrypted } = require("../electron/secure-secrets.cjs");
const CHANNEL_ID = "dashscope";
const checkOnly = process.argv.includes("--check");
const apiKey = String(process.env.DASHSCOPE_API_KEY || "").trim();

async function main() {
    if (!apiKey && !checkOnly) throw new Error("Set DASHSCOPE_API_KEY for this one-time local operation.");
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Electron safeStorage is not available on this machine.");

    const raw = await readEncrypted(app, SECRET_KEY, safeStorage);
    let current = {};
    try {
        const parsed = raw ? JSON.parse(raw) : {};
        current = parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        current = {};
    }
    const filePath = secretFilePath(app, SECRET_KEY);
    if (checkOnly) {
        const configured = typeof current.channelKeys?.[CHANNEL_ID] === "string" && current.channelKeys[CHANNEL_ID].trim().length > 0;
        console.log(`${configured ? "DashScope credential is present" : "DashScope credential is missing"}: ${filePath}`);
        return;
    }
    const secrets = {
        ...(current && typeof current === "object" ? current : {}),
        channelKeys: {
            ...(current && typeof current.channelKeys === "object" ? current.channelKeys : {}),
            [CHANNEL_ID]: apiKey,
        },
    };
    await writeEncrypted(app, SECRET_KEY, JSON.stringify(secrets), safeStorage);
    console.log(`Stored encrypted ${CHANNEL_ID} credentials in ${filePath}`);
}

app.whenReady()
    .then(main)
    .then(() => app.quit())
    .catch((error) => {
        console.error(error instanceof Error ? error.message : String(error));
        app.exit(1);
    });
