# API Integration

Denim Studio keeps provider-specific HTTP details behind the existing `ModelAdapter` and workflow executor. The workbench and batch pages do not call a provider API directly.

## DashScope / 通义

Implementation references: [image model selection](https://platform.qianwenai.com/docs/developer-guides/getting-started/image-models), [DashScope model list](https://docs.modelstudio.console.alibabacloud.com/en/model-studio/list-models), [Qwen image editing API](https://platform.qianwenai.com/docs/api-reference/image-generation/qwen-image-editing), [Wan image generation/editing API](https://platform.qianwenai.com/docs/api-reference/image-generation/wan27-image-gen-edit/create-task), and [vision understanding](https://platform.qianwenai.com/docs/developer-guides/multimodal/vision).

The settings panel contains a preconfigured `DashScope / 通义` channel. Enter the API key in that channel and choose one of the bundled models:

- `qwen-image-3.0-pro` / `qwen-image-3.0`: text-to-image and image editing.
- `wan2.7-image-pro` / `wan2.7-image`: multi-reference image generation and editing.
- `qwen3-vl-flash` / `qwen3-vl-plus` / `qwen-vl-max` / `qwen-vl-plus`: visual understanding and automatic prompt drafting.

The model selector can query DashScope `GET /api/v1/models` twice with `capabilities=IG` and `capabilities=VU` (plus `supports=inference`) and accepts the returned image and visual-understanding model IDs. The catalog metadata is registered in the shared capability Module, so a newly released image model can be selected before a code release adds a hand-written profile. Model Studio's model-list response includes input/output modalities and feature metadata; it still does not describe every image-specific limit, so confirmed profiles remain conservative and provider errors remain authoritative.

In the packaged Electron app, the DashScope transport sends the request body through `preload.cjs` to `main.cjs`; the main process reads the encrypted channel credential and performs the network request. A direct browser/Vite page cannot call the official DashScope domain because its model catalog and image routes do not provide the required CORS response; the renderer now returns a clear `BROWSER_RUNTIME_UNSUPPORTED` diagnostic instead of issuing repeated requests. Browser preview can use a CORS-enabled server proxy or demo mode. OpenAI-compatible image and model-catalog operations use the same named IPC seam; text/vision streaming remains a compatibility path until a streaming gateway is added.

Use `npm run dev` for a browser-only UI preview. Use `npm run electron:dev` when testing a real local DashScope or OpenAI-compatible channel; the window still loads the Vite page, but provider calls go through the Electron main process. A Vercel deployment behaves like the browser preview and requires a server-side proxy before real model calls are enabled.

The native request path is asynchronous (`ipcRenderer.invoke` / `ipcMain.handle` plus `fetch` and `AbortController`). Waiting for the provider does not block Electron's event loop. Keep CPU-heavy image encoding, decoding, composition, and preview work in the renderer or a Worker; do not move those operations into the main process merely to isolate credentials. Large data URLs are copied across the IPC structured-clone seam, so the current implementation intentionally keeps the reference-image count and size bounded by the existing image workflow.

Image generation and editing use the native DashScope endpoint:

`/api/v1/services/aigc/multimodal-generation/generation`

The adapter sends `input.messages[].content[]` entries containing `text` and `image`, validates model-specific reference/output limits, and normalizes the provider response to `ModelImage[]`. DashScope image URLs expire after 24 hours, so the persistence layer immediately copies successful results into the local image store when a workflow saves them.

Vision analysis uses the same native transport and turns uploaded local images into data URLs before sending them. This supports the “upload an image and let the model draft the prompt” workflow without exposing a second provider implementation to the UI.

The transport keeps a single capability registry in `src/services/api/dashscope-capabilities.ts`. It owns known model operations, reference/output limits, supported request modes, and conservative default parameters. An unknown model is intentionally permissive: the provider can receive model-specific options through `providerParameters` instead of the app rejecting a newly released model before it reaches the API.

The shared `ModelAdapter`/workflow contract carries `requestMode` and `providerParameters`. This means a later model-specific control (for example `enable_sequential`, `thinking_mode`, `bbox_list`, or a newly documented parameter) can be added at the workflow/settings layer without teaching every page how DashScope works. Reserved controls such as output count and size remain owned by the transport so a free-form option cannot bypass the app's safety limits.

Image requests default to the synchronous endpoint. Callers that need a long-running task can select `mode: "async"`; the transport switches to the asynchronous image endpoint, sends `X-DashScope-Async: enable`, polls `/api/v1/tasks/{task_id}`, best-effort cancels a pending provider task when the user aborts, supports cancellation/timeouts, and normalizes `SUCCEEDED`, `FAILED`, `CANCELED`, and `UNKNOWN` states. DashScope URLs are copied into local storage immediately after a successful workflow because they expire.

## OpenAI-compatible providers

The image2 relay is configured as an OpenAI-compatible channel. The workbench can select either wire protocol without creating a second user-facing feature:

- `Images API`: `POST /v1/images/generations` for text-to-image; `POST /v1/images/edits` when references or a mask are present.
- `Responses image_generation`: `POST /v1/responses` with an `image_generation` tool. The adapter makes one call per requested output and normalizes the returned image data.

In the packaged Electron app, `models.list`, `image.generate`, `image.edit`, and `responses.image` go through the named `ai:openai-request` IPC operation. The main process resolves the channel credential from the vault, validates the operation and endpoint, performs the request with Node `fetch`, and returns only the provider response. This bypasses the CORS failure seen when a Vite page calls a relay such as `https://yundu.lol` directly. The renderer fallback remains for browser-compatible providers and local development, but a Vercel preview must be treated as demo/no-model mode unless a server proxy is deployed.

The channel editor's `Test connection` action is optional and calls `GET /v1/models`; `Save` remains available even when a user chooses not to test. A draft key is staged only in the Electron main-process heap, never included in a model IPC request. It remains available solely for provider model discovery while the editor is open, is discarded on failure or close, and becomes durable only after `Save`. DashScope uses the analogous `/api/v1/models` catalog test. Failed tests show a structured diagnostic (runtime, safe endpoint, status, provider code, request ID, and response excerpt when available) and copy it to the clipboard automatically without including credentials. Native provider IPC uses an explicit `{ requestId, status, data }` result envelope for transport failures so Electron Error serialization cannot discard the diagnostic metadata.

## Secret handling

This is a personal-use local desktop application, so credential handling stays proportional to that scope. Never hardcode or commit a real API key, place it in fixtures, logs, screenshots, build artifacts, or GitHub Actions configuration, and never print it in diagnostics. Desktop builds persist channel keys through Electron `safeStorage`; the renderer persistence layer stores only redacted DashScope records, while OpenAI-compatible channels remain in the existing compatibility store until their text/streaming paths migrate. OpenAI-compatible image and model operations still resolve credentials in the Electron main process, so the packaged image path does not expose the key through request IPC. The direct OpenAI/Gemini text and plugin paths remain compatibility transports and will migrate to typed main-process streaming adapters incrementally.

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

The named-operation Model Gateway Interface is now partially live for desktop image work: `image.generate`, `image.edit`, `responses.image`, and `models.list` are implemented for OpenAI-compatible channels, while DashScope and VIAPI have their own typed transports. The next increment is `vision.analyze` and streaming text. This must not become a generic authenticated HTTP tunnel: the main process must bind `channelId` to the provider format, base URL, credential, and permitted operation.

## Runtime placement

The repository intentionally keeps one browser-compatible renderer source and three runtime placements:

| Runtime | Provider calls | Credentials | Purpose |
| --- | --- | --- | --- |
| Vercel/browser preview | Demo mode or a future server proxy | Never in the page bundle | UI preview and smoke checks |
| Electron desktop | Named preload/main IPC operations | Electron `safeStorage` | Real personal-use generation and VIAPI |
| Server (future) | The same Gateway/Adapter contract in an API process | Server environment/secret store | Multi-user web use and queued jobs |

Electron code is isolated under `electron/` and is not imported by Vite. A future server should be added as an `apps/server` target or a Vercel server function only when real server use starts; it should implement the existing Gateway contract rather than copy page logic. Until then, do not perform a workspace migration merely to remove development-only Electron dependencies from the root install.

`DashScopeError` preserves the provider status, error code, request ID, and retryability. The shared workflow executor uses that classification so authentication, validation, and unsupported-operation errors are not retried, while rate limits, transient service failures, network errors, and task timeouts can be retried.

## Extending a provider

Add a transport module under `src/services/api/`, then route it from the shared image/vision service or a concrete `ModelAdapter`. Keep model limits, request shaping, polling, retry classification, and response normalization inside that module. Do not add provider branches to workbench pages or batch loops.
