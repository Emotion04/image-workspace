# API Integration

Denim Studio keeps provider-specific HTTP details behind the existing `ModelAdapter` and workflow executor. The workbench and batch pages do not call a provider API directly.

## DashScope / 通义

Implementation references: [image model selection](https://platform.qianwenai.com/docs/developer-guides/getting-started/image-models), [DashScope model list](https://docs.modelstudio.console.alibabacloud.com/en/model-studio/list-models), [Qwen image editing API](https://platform.qianwenai.com/docs/api-reference/image-generation/qwen-image-editing), [Wan image generation/editing API](https://platform.qianwenai.com/docs/api-reference/image-generation/wan27-image-gen-edit/create-task), and [vision understanding](https://platform.qianwenai.com/docs/developer-guides/multimodal/vision).

The settings panel contains a preconfigured `DashScope / 通义` channel. Enter the API key in that channel and choose one of the bundled models:

- `qwen-image-3.0-pro` / `qwen-image-3.0`: text-to-image and image editing.
- `wan2.7-image-pro` / `wan2.7-image`: multi-reference image generation and editing.
- `qwen3-vl-flash` / `qwen3-vl-plus` / `qwen-vl-max` / `qwen-vl-plus`: visual understanding and automatic prompt drafting.

The model selector can query DashScope `GET /api/v1/models` twice with `capabilities=IG` and `capabilities=VU` (plus `supports=inference`) and accepts the returned image and visual-understanding model IDs. The catalog metadata is registered in the shared capability Module, so a newly released image model can be selected before a code release adds a hand-written profile. Model Studio's model-list response includes input/output modalities and feature metadata; it still does not describe every image-specific limit, so confirmed profiles remain conservative and provider errors remain authoritative.

In the packaged Electron app, the DashScope transport sends the request body through `preload.cjs` to `main.cjs`; the main process reads the encrypted channel credential and performs the network request. The renderer-side Axios path is retained only for browser/Vite development and environments without the native bridge. Legacy OpenAI/Gemini transports still use their existing path until the same IPC migration is applied to them.

The native request path is asynchronous (`ipcRenderer.invoke` / `ipcMain.handle` plus `fetch` and `AbortController`). Waiting for the provider does not block Electron's event loop. Keep CPU-heavy image encoding, decoding, composition, and preview work in the renderer or a Worker; do not move those operations into the main process merely to isolate credentials. Large data URLs are copied across the IPC structured-clone seam, so the current implementation intentionally keeps the reference-image count and size bounded by the existing image workflow.

Image generation and editing use the native DashScope endpoint:

`/api/v1/services/aigc/multimodal-generation/generation`

The adapter sends `input.messages[].content[]` entries containing `text` and `image`, validates model-specific reference/output limits, and normalizes the provider response to `ModelImage[]`. DashScope image URLs expire after 24 hours, so the persistence layer immediately copies successful results into the local image store when a workflow saves them.

Vision analysis uses the same native transport and turns uploaded local images into data URLs before sending them. This supports the “upload an image and let the model draft the prompt” workflow without exposing a second provider implementation to the UI.

The transport keeps a single capability registry in `src/services/api/dashscope-capabilities.ts`. It owns known model operations, reference/output limits, supported request modes, and conservative default parameters. An unknown model is intentionally permissive: the provider can receive model-specific options through `providerParameters` instead of the app rejecting a newly released model before it reaches the API.

The shared `ModelAdapter`/workflow contract carries `requestMode` and `providerParameters`. This means a later model-specific control (for example `enable_sequential`, `thinking_mode`, `bbox_list`, or a newly documented parameter) can be added at the workflow/settings layer without teaching every page how DashScope works. Reserved controls such as output count and size remain owned by the transport so a free-form option cannot bypass the app's safety limits.

Image requests default to the synchronous endpoint. Callers that need a long-running task can select `mode: "async"`; the transport switches to the asynchronous image endpoint, sends `X-DashScope-Async: enable`, polls `/api/v1/tasks/{task_id}`, best-effort cancels a pending provider task when the user aborts, supports cancellation/timeouts, and normalizes `SUCCEEDED`, `FAILED`, `CANCELED`, and `UNKNOWN` states. DashScope URLs are copied into local storage immediately after a successful workflow because they expire.

## OpenAI-compatible providers

Existing OpenAI and Gemini adapters remain unchanged. They continue to use their current request formats and can coexist with the DashScope channel. A model value is stored as `channelId::modelId`, so changing a model also selects the correct endpoint and API key.

## Secret handling

This is a personal-use local desktop application, so credential handling stays proportional to that scope. Never hardcode or commit a real API key, place it in fixtures, logs, screenshots, build artifacts, or GitHub Actions configuration, and never print it in diagnostics. Desktop builds persist channel keys through Electron `safeStorage`; the renderer persistence layer stores only redacted channel records. The existing vault is preferred where implemented, but an enterprise threat model or a complete IPC migration is not a prerequisite for ordinary feature work. DashScope keys are native-only: renderer code can learn that the channel is configured, but cannot read its value. The current direct OpenAI/Gemini/plugin paths are compatibility transports and will migrate to typed main-process adapters incrementally.

For local development, write a key without putting it in the repository or Vite bundle:

```powershell
$env:DASHSCOPE_API_KEY = "<your-key>"
npm run secrets:write-dashscope
Remove-Item Env:DASHSCOPE_API_KEY
```

The helper merges the key into the `dashscope` channel and stores it in the Electron user-data directory as an encrypted `denim-studio_ai-secrets.secret` file. The exact directory is platform-specific and is printed by the command. Do not commit the environment variable, command output, or secret file.

Run a live smoke test using the encrypted local credential. The default command calls `qwen3-vl-flash` and makes one billable `wan2.7-image` request; use `models:test-dashscope:no-image` when image quota is unavailable:

```powershell
npm run models:test-dashscope
npm run models:test-dashscope:no-image
npm run models:test-dashscope:catalog
npm run models:test-dashscope:ipc
npm run models:test-dashscope:ipc-contract
```

`models:test-dashscope:catalog` checks the official model catalog without generating an image. `models:test-dashscope:ipc` checks the packaged-shell transport with a vision request. `models:test-dashscope:ipc-contract` is local-only and checks the IPC path/method allowlist. The default smoke test also makes one billable `wan2.7-image` request.

`npm run test:contracts` is local-only and has no provider cost. It verifies the CredentialVault contract and DashScope request allowlist with a fake encrypted store; it does not call a model. The release workflow runs these contract tests together with typecheck, desktop builds, and package structure checks without provider credentials or billable calls.

## Protocol decision

DashScope is the provider platform; HTTP and the DashScope SDK are two clients for the same provider. The desktop app standard is native DashScope HTTP behind the `ModelAdapter` seam. This keeps model names and new request parameters available without waiting for a client release, avoids shipping a Python runtime, and preserves compatibility with other providers. The [official Python SDK](https://github.com/dashscope/dashscope-sdk-python) and [official Node SDK](https://github.com/dashscope/dashscope-sdk-nodejs#readme) may be used inside a future main-process worker when they provide meaningful task or streaming helpers, but they are never required for a model to be supported. Any SDK usage must keep an HTTP fallback for new models and provider-specific parameters.

The transport owns endpoint selection, request shaping, model limits, timeout/cancellation, retry classification, polling when an asynchronous endpoint is selected, URL expiry handling, and response normalization. Pages and batch workflows do not call DashScope or an SDK directly.

The next provider migration will introduce a named-operation Model Gateway Interface (`image.generate`, `image.edit`, `vision.analyze`, `models.list`) in the main process. It must not become a generic authenticated HTTP tunnel: the main process must bind `channelId` to the provider format, base URL, credential, and permitted operation.

`DashScopeError` preserves the provider status, error code, request ID, and retryability. The shared workflow executor uses that classification so authentication, validation, and unsupported-operation errors are not retried, while rate limits, transient service failures, network errors, and task timeouts can be retried.

## Extending a provider

Add a transport module under `src/services/api/`, then route it from the shared image/vision service or a concrete `ModelAdapter`. Keep model limits, request shaping, polling, retry classification, and response normalization inside that module. Do not add provider branches to workbench pages or batch loops.
