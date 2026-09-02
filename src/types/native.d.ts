export {};

declare global {
    interface Window {
        denimNative?: {
            pickImages: () => Promise<string[]>;
            pickExportDirectory: () => Promise<string | null>;
            getDefaultExportDirectory: () => Promise<string | null>;
            writeFile: (filePath: string, data: string) => Promise<string>;
            openPath: (target: string) => Promise<string>;
            getCredentialStatus: () => Promise<Record<string, boolean>>;
            migrateNativeCredentials: (channelIds: string[]) => Promise<Record<string, boolean>>;
            saveNativeCredential: (channelId: string, apiKey: string) => Promise<boolean>;
            removeNativeCredential: (channelId: string) => Promise<boolean>;
            loadLegacyRendererCredentials: () => Promise<{ apiKey?: string; channelKeys?: Record<string, string> }>;
            saveLegacyRendererCredentials: (secrets: { apiKey?: string; channelKeys?: Record<string, string> }) => Promise<boolean>;
            saveViapiCredential: (credential: { accessKeyId: string; accessKeySecret: string; regionId?: string }) => Promise<boolean>;
            removeViapiCredential: () => Promise<boolean>;
            dashscopeRequest: (request: {
                requestId: string;
                channelId: string;
                baseUrl: string;
                path: string;
                method: "GET" | "POST";
                body?: unknown;
                asyncRequest?: boolean;
                timeoutMs?: number;
            }) => Promise<{ requestId: string; status: number; data: unknown }>;
            dashscopeCancel: (requestId: string) => Promise<boolean>;
            viapiRequest: (request: {
                requestId: string;
                actionId: string;
                inputDataUrl: string;
                options?: Record<string, unknown>;
                timeoutMs?: number;
            }) => Promise<{ requestId: string; status: number; data: { imageUrl: string; requestId?: string; actionId?: string } }>;
            viapiCancel: (requestId: string) => Promise<boolean>;
        };
    }
}
