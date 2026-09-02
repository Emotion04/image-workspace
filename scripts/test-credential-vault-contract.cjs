const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
    getCredentialStatus,
    loadLegacyRendererCredentials,
    migrateNativeChannelCredentials,
    readNativeChannelCredential,
    removeNativeChannelCredential,
    saveLegacyRendererCredentials,
    saveNativeChannelCredential,
} = require("../electron/credential-vault.cjs");

function createSafeStorage() {
    return {
        isEncryptionAvailable: () => true,
        encryptString: (value) => Buffer.from(`encrypted:${value}`, "utf8"),
        decryptString: (value) => value.toString("utf8").replace(/^encrypted:/, ""),
    };
}

test("CredentialVault keeps native credentials out of renderer-compatible reads", async (t) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "denim-vault-test-"));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const app = { getPath: () => directory };
    const safeStorage = createSafeStorage();

    await saveNativeChannelCredential(app, safeStorage, { channelId: "native-dashscope", apiKey: "dashscope-secret" });
    await saveLegacyRendererCredentials(app, safeStorage, {
        apiKey: "legacy-default-secret",
        channelKeys: { default: "openai-secret", "native-dashscope": "must-not-overwrite-native" },
    });

    assert.equal(await readNativeChannelCredential(app, safeStorage, "native-dashscope"), "dashscope-secret");
    assert.deepEqual(await loadLegacyRendererCredentials(app, safeStorage), {
        apiKey: "legacy-default-secret",
        channelKeys: { default: "openai-secret" },
    });
    assert.equal((await getCredentialStatus(app, safeStorage))["native-dashscope"], true);
    assert.equal((await getCredentialStatus(app, safeStorage)).default, true);
    assert.equal((await getCredentialStatus(app, safeStorage)).viapi, false);

    await removeNativeChannelCredential(app, safeStorage, { channelId: "native-dashscope" });
    assert.equal(await readNativeChannelCredential(app, safeStorage, "native-dashscope"), "");
});

test("Preload does not expose generic secret read/write operations", async () => {
    const preload = await fs.readFile(path.join(__dirname, "..", "electron", "preload.cjs"), "utf8");
    assert.equal(preload.includes("readSecret"), false);
    assert.equal(preload.includes("writeSecret"), false);
    assert.equal(preload.includes("secure:read"), false);
    assert.equal(preload.includes("secure:write"), false);
});

test("CredentialVault can migrate an existing channel to native-only without reading its value", async (t) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "denim-vault-migration-"));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const app = { getPath: () => directory };
    const safeStorage = createSafeStorage();

    await saveLegacyRendererCredentials(app, safeStorage, { channelKeys: { "custom-dashscope": "existing-key" } });
    const status = await migrateNativeChannelCredentials(app, safeStorage, { channelIds: ["custom-dashscope"] });
    assert.equal(status["custom-dashscope"], true);
    assert.equal(status.viapi, false);
    assert.equal(await readNativeChannelCredential(app, safeStorage, "custom-dashscope"), "existing-key");
    assert.deepEqual(await loadLegacyRendererCredentials(app, safeStorage), { apiKey: "", channelKeys: {} });
});
