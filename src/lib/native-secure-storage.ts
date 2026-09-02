export type StoredSecrets = {
    apiKey?: string;
    channelKeys?: Record<string, string>;
};

export async function loadStoredSecrets(): Promise<StoredSecrets | null> {
    try {
        const secrets = await window.denimNative?.loadLegacyRendererCredentials();
        return secrets && typeof secrets === "object" ? secrets : null;
    } catch {
        return null;
    }
}

export async function saveStoredSecrets(secrets: StoredSecrets) {
    try {
        await window.denimNative?.saveLegacyRendererCredentials(secrets);
    } catch {
        // Browser mode and locked-down environments simply keep credentials in memory.
    }
}

export async function loadNativeCredentialStatus(): Promise<Record<string, boolean>> {
    try {
        return (await window.denimNative?.getCredentialStatus()) || {};
    } catch {
        return {};
    }
}

export async function migrateNativeChannelCredentials(channelIds: string[]): Promise<Record<string, boolean>> {
    try {
        return (await window.denimNative?.migrateNativeCredentials(channelIds)) || {};
    } catch {
        return {};
    }
}

export async function saveNativeChannelCredential(channelId: string, apiKey: string) {
    try {
        return Boolean(await window.denimNative?.saveNativeCredential(channelId, apiKey));
    } catch {
        return false;
    }
}

export async function removeNativeChannelCredential(channelId: string) {
    try {
        return Boolean(await window.denimNative?.removeNativeCredential(channelId));
    } catch {
        return false;
    }
}

export async function saveNativeViapiCredential(credential: { accessKeyId: string; accessKeySecret: string; regionId?: string }) {
    try {
        return Boolean(await window.denimNative?.saveViapiCredential(credential));
    } catch {
        return false;
    }
}

export async function removeNativeViapiCredential() {
    try {
        return Boolean(await window.denimNative?.removeViapiCredential());
    } catch {
        return false;
    }
}

export function isNativeDesktopShell() {
    return typeof window !== "undefined" && Boolean(window.denimNative);
}
