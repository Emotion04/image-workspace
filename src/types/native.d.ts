export {};

declare global {
    interface Window {
        denimNative?: {
            pickImages: () => Promise<string[]>;
            pickExportDirectory: () => Promise<string | null>;
            getDefaultExportDirectory: () => Promise<string | null>;
            writeFile: (filePath: string, data: string) => Promise<string>;
            openPath: (target: string) => Promise<string>;
            readSecret: (key: string) => Promise<string | null>;
            writeSecret: (key: string, value: string) => Promise<void>;
        };
    }
}
