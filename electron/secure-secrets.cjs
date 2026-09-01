const fs = require("node:fs/promises");
const path = require("node:path");

const SECRET_KEY = "denim-studio:ai-secrets";

function secretFilePath(app, key) {
    return path.join(app.getPath("userData"), `${String(key).replace(/[^a-z0-9_-]/gi, "_")}.secret`);
}

async function readEncrypted(app, key, safeStorage) {
    if (!safeStorage.isEncryptionAvailable()) return null;
    try {
        const encrypted = await fs.readFile(secretFilePath(app, key), "utf8");
        return safeStorage.decryptString(Buffer.from(encrypted, "base64"));
    } catch {
        return null;
    }
}

async function writeEncrypted(app, key, value, safeStorage) {
    if (!safeStorage.isEncryptionAvailable()) return false;
    const filePath = secretFilePath(app, key);
    const encrypted = safeStorage.encryptString(String(value));
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, encrypted.toString("base64"), "utf8");
    return true;
}

module.exports = { SECRET_KEY, secretFilePath, readEncrypted, writeEncrypted };
