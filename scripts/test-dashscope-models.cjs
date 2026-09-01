const { app, safeStorage } = require("electron");
const { SECRET_KEY, readEncrypted } = require("../electron/secure-secrets.cjs");

const BASE_URL = String(process.env.DASHSCOPE_BASE_URL || "https://dashscope.aliyuncs.com/api/v1").replace(/\/+$/, "");
const SKIP_IMAGE = process.argv.includes("--no-image");
const CATALOG_ONLY = process.argv.includes("--catalog");
const VISION_IMAGE = "https://help-static-aliyun-doc.aliyuncs.com/file-manage-files/zh-CN/20251229/pjeqdf/car.webp";

function parseSecrets(raw) {
    try {
        const parsed = raw ? JSON.parse(raw) : null;
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
        return {};
    }
}

function responseSummary(model, response, payload) {
    const requestId = payload?.request_id || payload?.output?.request_id || "-";
    const code = payload?.code || payload?.error?.code || "";
    const message = String(payload?.message || payload?.msg || payload?.error?.message || "")
        .replace(/[\r\n]+/g, " ")
        .slice(0, 180);
    const details = [`${model}: ${response.ok ? "success" : "failed"}`, `http=${response.status}`, `request_id=${requestId}`];
    if (code) details.push(`code=${code}`);
    if (message) details.push(`message=${message}`);
    if (response.ok) details.push(`output=${payload?.output ? "present" : "missing"}`);
    return details.join(" ");
}

async function callModel(apiKey, model, input, parameters) {
    const response = await fetch(`${BASE_URL}/services/aigc/multimodal-generation/generation`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, input, parameters }),
        signal: AbortSignal.timeout(180000),
    });
    const raw = await response.text();
    let payload = {};
    try {
        payload = raw ? JSON.parse(raw) : {};
    } catch {
        payload = { message: raw.slice(0, 180) };
    }
    console.log(responseSummary(model, response, payload));
    return response.ok && Boolean(payload?.output);
}

async function listModels(apiKey, capability) {
    const url = new URL(`${BASE_URL}/models`);
    url.searchParams.set("capabilities", capability);
    url.searchParams.set("supports", "inference");
    url.searchParams.set("page_no", "1");
    url.searchParams.set("page_size", "100");
    const response = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(60000) });
    const raw = await response.text();
    let payload = {};
    try {
        payload = raw ? JSON.parse(raw) : {};
    } catch {
        payload = { message: raw.slice(0, 180) };
    }
    const models = Array.isArray(payload?.output?.models) ? payload.output.models.map((item) => item?.model).filter(Boolean) : [];
    console.log(`catalog_${capability}: ${response.ok ? "success" : "failed"} http=${response.status} models=${models.length}`);
    if (models.length) console.log(`catalog_${capability}_models=${models.slice(0, 20).join(",")}`);
    return { ok: response.ok && models.length > 0, models };
}

async function main() {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Electron safeStorage is not available on this machine.");
    const secrets = parseSecrets(await readEncrypted(app, SECRET_KEY, safeStorage));
    const apiKey = String(secrets.channelKeys?.dashscope || "").trim();
    if (!apiKey) throw new Error("No encrypted DashScope credential is configured.");

    if (CATALOG_ONLY) {
        const [images, vision] = await Promise.all([listModels(apiKey, "IG"), listModels(apiKey, "VU")]);
        return images.ok && vision.ok ? 0 : 1;
    }

    const results = [];
    results.push(
        await callModel(
            apiKey,
            "qwen3-vl-flash",
            {
                messages: [
                    {
                        role: "user",
                        content: [{ image: VISION_IMAGE }, { text: "请识别这张图片中的主要物体，只用一句中文回答。" }],
                    },
                ],
            },
            { result_format: "message", max_tokens: 32, enable_thinking: false },
        ),
    );

    if (!SKIP_IMAGE) {
        results.push(await callModel(apiKey, "wan2.7-image", { messages: [{ role: "user", content: [{ text: "一张简洁的蓝色牛仔布纹理产品背景，电商摄影，均匀光线，纯色背景。" }] }] }, { size: "1K", n: 1, watermark: false, thinking_mode: false }));
    }

    return results.every(Boolean) ? 0 : 1;
}

app.whenReady()
    .then(main)
    .then((code) => app.exit(code))
    .catch((error) => {
        console.error(error instanceof Error ? error.message : String(error));
        app.exit(1);
    });
