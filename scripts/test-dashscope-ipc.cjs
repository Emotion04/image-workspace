const { app, safeStorage } = require("electron");
const { requestDashScope } = require("../electron/dashscope-http.cjs");

const BASE_URL = String(process.env.DASHSCOPE_BASE_URL || "https://dashscope.aliyuncs.com/api/v1").replace(/\/+$/, "");
const IMAGE = "https://help-static-aliyun-doc.aliyuncs.com/file-manage-files/zh-CN/20251229/pjeqdf/car.webp";

async function main() {
    const result = await requestDashScope(app, safeStorage, {
        requestId: `smoke-${Date.now()}`,
        channelId: "dashscope",
        baseUrl: BASE_URL,
        path: "/services/aigc/multimodal-generation/generation",
        method: "POST",
        body: {
            model: "qwen3-vl-flash",
            input: { messages: [{ role: "user", content: [{ image: IMAGE }, { text: "只回答图片中的主要物体名称。" }] }] },
            parameters: { result_format: "message", max_tokens: 16, enable_thinking: false },
        },
        timeoutMs: 180000,
    });
    const hasOutput = Boolean(result.data && typeof result.data === "object" && result.data.output);
    console.log(`ipc: ${result.status >= 200 && result.status < 300 && hasOutput ? "success" : "failed"} http=${result.status} output=${hasOutput ? "present" : "missing"}`);
    return result.status >= 200 && result.status < 300 && hasOutput ? 0 : 1;
}

app.whenReady()
    .then(main)
    .then((code) => app.exit(code))
    .catch((error) => {
        console.error(error instanceof Error ? error.message : String(error));
        app.exit(1);
    });
