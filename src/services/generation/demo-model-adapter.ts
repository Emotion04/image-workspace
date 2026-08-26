import type { ModelAdapter } from "@/domain/generation/model-adapter";

export function createDemoModelAdapter(samples: Array<{ id: string; url: string }>, delayMs = 900): ModelAdapter {
    return {
        id: "demo-image",
        capabilities: { operations: ["generate", "edit"], maxReferences: 10 },
        run: async ({ count, signal }) => {
            await wait(delayMs, signal);
            return { images: Array.from({ length: count }, (_, index) => ({ id: `${samples[index % samples.length].id}-${Date.now()}-${index}`, dataUrl: samples[index % samples.length].url })) };
        },
        isRetryableError: () => false,
    };
}

function wait(ms: number, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        const timer = globalThis.setTimeout(resolve, ms);
        signal?.addEventListener(
            "abort",
            () => {
                globalThis.clearTimeout(timer);
                reject(new Error("请求已取消"));
            },
            { once: true },
        );
    });
}
