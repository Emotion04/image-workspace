const { SECRET_KEY, readEncrypted, writeEncrypted } = require("./secure-secrets.cjs");

// Older versions stored the first-party DashScope key without a marker. Treat
// that channel as native-only during the compatibility migration as well.
const LEGACY_NATIVE_CHANNEL_IDS = new Set(["dashscope"]);
const cachedVaults = new WeakMap();
const vaultLoads = new WeakMap();
const stagedChannelKeys = new WeakMap();

/**
 * Keeps desktop credentials in Electron safeStorage. Renderer code can ask
 * whether a credential exists, but never receives a native channel's value.
 */
async function saveNativeChannelCredential(app, safeStorage, input) {
    const channelId = validateChannelId(input?.channelId);
    const apiKey = String(input?.apiKey || "").trim();
    if (!apiKey) throw new Error("API Key 不能为空");
    const vault = await readVault(app, safeStorage);
    vault.channelKeys[channelId] = apiKey;
    vault.nativeChannelIds[channelId] = true;
    await writeVault(app, safeStorage, vault);
    stagedChannelKeys.get(app)?.delete(channelId);
    return true;
}

/** Keep a draft channel key in memory while setup tests and discovers models. */
async function stageNativeChannelCredential(app, _safeStorage, input) {
    const channelId = validateChannelId(input?.channelId);
    const apiKey = String(input?.apiKey || "").trim();
    let staged = stagedChannelKeys.get(app);
    if (!staged) {
        staged = new Map();
        stagedChannelKeys.set(app, staged);
    }
    if (apiKey) staged.set(channelId, apiKey);
    else staged.delete(channelId);
    return true;
}

function discardStagedNativeChannelCredential(app, _safeStorage, input) {
    const channelId = validateChannelId(input?.channelId);
    stagedChannelKeys.get(app)?.delete(channelId);
    return true;
}

async function saveViapiCredential(app, safeStorage, input) {
    const accessKeyId = String(input?.accessKeyId || "").trim();
    const accessKeySecret = String(input?.accessKeySecret || "").trim();
    if (!accessKeyId || !accessKeySecret) throw new Error("阿里视觉 AccessKey ID 和 Secret 不能为空");
    const vault = await readVault(app, safeStorage);
    vault.viapi = { accessKeyId, accessKeySecret, regionId: normalizeRegionId(input?.regionId) };
    await writeVault(app, safeStorage, vault);
    return true;
}

async function removeViapiCredential(app, safeStorage) {
    const vault = await readVault(app, safeStorage);
    delete vault.viapi;
    await writeVault(app, safeStorage, vault);
    return true;
}

async function readViapiCredential(app, safeStorage) {
    const vault = await readVault(app, safeStorage);
    return vault.viapi ? { ...vault.viapi } : null;
}

async function removeNativeChannelCredential(app, safeStorage, input) {
    const channelId = validateChannelId(input?.channelId);
    const vault = await readVault(app, safeStorage);
    delete vault.channelKeys[channelId];
    delete vault.nativeChannelIds[channelId];
    await writeVault(app, safeStorage, vault);
    return true;
}

async function getCredentialStatus(app, safeStorage) {
    const vault = await readVault(app, safeStorage);
    return {
        ...Object.fromEntries(Object.entries(vault.channelKeys).map(([channelId, value]) => [channelId, Boolean(String(value || "").trim())])),
        viapi: Boolean(vault.viapi?.accessKeyId && vault.viapi?.accessKeySecret),
    };
}

async function migrateNativeChannelCredentials(app, safeStorage, input) {
    const channelIds = Array.isArray(input?.channelIds) ? input.channelIds.map(validateChannelId) : [];
    if (!channelIds.length) return getCredentialStatus(app, safeStorage);
    const vault = await readVault(app, safeStorage);
    channelIds.forEach((channelId) => {
        vault.nativeChannelIds[channelId] = true;
    });
    await writeVault(app, safeStorage, vault);
    return getCredentialStatus(app, safeStorage);
}

async function readNativeChannelCredential(app, safeStorage, channelId, options = {}) {
    const id = validateChannelId(channelId);
    if (options.includeStaged) {
        const staged = stagedChannelKeys.get(app)?.get(id);
        if (staged) return staged;
    }
    const vault = await readVault(app, safeStorage);
    return String(vault.channelKeys[id] || "").trim();
}

async function readChannelCredential(app, safeStorage, channelId, options = {}) {
    const vault = await readVault(app, safeStorage);
    const id = validateChannelId(channelId);
    if (options.includeStaged) {
        const staged = stagedChannelKeys.get(app)?.get(id);
        if (staged) return staged;
    }
    return String(vault.channelKeys[id] || (id === "default" ? vault.apiKey : "") || "").trim();
}

/**
 * Compatibility bridge for direct renderer transports that have not migrated
 * to the main-process ProviderGateway yet. Native-only channels are excluded.
 */
async function loadLegacyRendererCredentials(app, safeStorage) {
    const vault = await readVault(app, safeStorage);
    const channelKeys = Object.fromEntries(Object.entries(vault.channelKeys).filter(([channelId]) => !isNativeOnlyChannel(vault, channelId)));
    return {
        apiKey: isNativeOnlyChannel(vault, "default") ? "" : vault.apiKey,
        channelKeys,
    };
}

async function saveLegacyRendererCredentials(app, safeStorage, input) {
    const value = input && typeof input === "object" ? input : {};
    const vault = await readVault(app, safeStorage);
    const apiKey = String(value.apiKey || "").trim();
    if (apiKey && !isNativeOnlyChannel(vault, "default")) vault.apiKey = apiKey;
    const channelKeys = value.channelKeys && typeof value.channelKeys === "object" ? value.channelKeys : {};
    for (const [rawChannelId, rawKey] of Object.entries(channelKeys)) {
        const channelId = validateChannelId(rawChannelId);
        const key = String(rawKey || "").trim();
        if (key && !isNativeOnlyChannel(vault, channelId)) vault.channelKeys[channelId] = key;
    }
    await writeVault(app, safeStorage, vault);
    return true;
}

async function readVault(app, safeStorage) {
    const cachedVault = cachedVaults.get(app);
    if (cachedVault) return cachedVault;
    const pendingLoad = vaultLoads.get(app);
    if (pendingLoad) return pendingLoad;
    const vaultLoad = (async () => {
        const raw = await readEncrypted(app, SECRET_KEY, safeStorage);
        if (!raw) return emptyVault();
        try {
            const value = JSON.parse(raw);
            return normalizeVault(value);
        } catch {
            return emptyVault();
        }
    })();
    vaultLoads.set(app, vaultLoad);
    try {
        const loaded = await vaultLoad;
        cachedVaults.set(app, loaded);
        return loaded;
    } finally {
        vaultLoads.delete(app);
    }
}

async function writeVault(app, safeStorage, vault) {
    const normalized = normalizeVault(vault);
    cachedVaults.set(app, normalized);
    return writeEncrypted(app, SECRET_KEY, JSON.stringify(normalized), safeStorage);
}

function emptyVault() {
    return { apiKey: "", channelKeys: {}, nativeChannelIds: {} };
}

function normalizeVault(value) {
    const record = value && typeof value === "object" ? value : {};
    const channelKeys = record.channelKeys && typeof record.channelKeys === "object" ? record.channelKeys : {};
    const nativeChannelIds = record.nativeChannelIds && typeof record.nativeChannelIds === "object" ? record.nativeChannelIds : {};
    const viapi = record.viapi && typeof record.viapi === "object" ? record.viapi : null;
    return {
        apiKey: typeof record.apiKey === "string" ? record.apiKey : "",
        channelKeys: Object.fromEntries(Object.entries(channelKeys).filter(([channelId, key]) => isValidChannelId(channelId) && typeof key === "string")),
        nativeChannelIds: Object.fromEntries(Object.entries(nativeChannelIds).filter(([channelId, enabled]) => isValidChannelId(channelId) && enabled === true)),
        ...(viapi && typeof viapi.accessKeyId === "string" && typeof viapi.accessKeySecret === "string" && viapi.accessKeyId.trim() && viapi.accessKeySecret.trim()
            ? { viapi: { accessKeyId: viapi.accessKeyId.trim(), accessKeySecret: viapi.accessKeySecret.trim(), regionId: normalizeRegionId(viapi.regionId) } }
            : {}),
    };
}

function normalizeRegionId(value) {
    const regionId = String(value || "cn-shanghai").trim();
    return /^[a-z0-9-]{1,64}$/i.test(regionId) ? regionId : "cn-shanghai";
}

function isNativeOnlyChannel(vault, channelId) {
    return LEGACY_NATIVE_CHANNEL_IDS.has(channelId) || vault.nativeChannelIds[channelId] === true;
}

function validateChannelId(value) {
    const channelId = String(value || "").trim();
    if (!isValidChannelId(channelId)) throw new Error("渠道标识无效");
    return channelId;
}

function isValidChannelId(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
}

module.exports = {
    getCredentialStatus,
    loadLegacyRendererCredentials,
    migrateNativeChannelCredentials,
    readNativeChannelCredential,
    readChannelCredential,
    readViapiCredential,
    removeNativeChannelCredential,
    stageNativeChannelCredential,
    discardStagedNativeChannelCredential,
    saveLegacyRendererCredentials,
    saveNativeChannelCredential,
    saveViapiCredential,
    removeViapiCredential,
};
