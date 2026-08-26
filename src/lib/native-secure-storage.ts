const SECRET_KEY = "denim-studio:ai-secrets";

export type StoredSecrets = {
    apiKey?: string;
    channelKeys?: Record<string, string>;
};

export async function loadStoredSecrets(): Promise<StoredSecrets | null> {
    try {
        const raw = await window.denimNative?.readSecret(SECRET_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as StoredSecrets;
        return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
        return null;
    }
}

export async function saveStoredSecrets(secrets: StoredSecrets) {
    try {
        await window.denimNative?.writeSecret(SECRET_KEY, JSON.stringify(secrets));
    } catch {
        // Browser mode and locked-down environments simply keep credentials in memory.
    }
}
