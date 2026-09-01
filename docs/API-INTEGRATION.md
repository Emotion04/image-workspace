# API Integration

Denim Studio keeps provider-specific HTTP details behind the existing `ModelAdapter` and workflow executor. The workbench and batch pages do not call a provider API directly.

## DashScope / 通义

Implementation references: [image model selection](https://platform.qianwenai.com/docs/developer-guides/getting-started/image-models), [Qwen image editing API](https://platform.qianwenai.com/docs/api-reference/image-generation/qwen-image-editing), [Wan image generation/editing API](https://platform.qianwenai.com/docs/api-reference/image-generation/wan27-image-gen-edit/create-task), and [vision understanding](https://platform.qianwenai.com/docs/developer-guides/multimodal/vision).

The settings panel contains a preconfigured `DashScope / 通义` channel. Enter the API key in that channel and choose one of the bundled models:

- `qwen-image-3.0-pro` / `qwen-image-3.0`: text-to-image and image editing.
- `wan2.7-image-pro` / `wan2.7-image`: multi-reference image generation and editing.
- `qwen3-vl-flash` / `qwen3-vl-plus` / `qwen-vl-max` / `qwen-vl-plus`: visual understanding and automatic prompt drafting.

Image generation and editing use the native DashScope endpoint:

`/api/v1/services/aigc/multimodal-generation/generation`

The adapter sends `input.messages[].content[]` entries containing `text` and `image`, validates model-specific reference/output limits, and normalizes the provider response to `ModelImage[]`. DashScope image URLs expire after 24 hours, so the persistence layer immediately copies successful results into the local image store when a workflow saves them.

Vision analysis uses the same native transport and turns uploaded local images into data URLs before sending them. This supports the “upload an image and let the model draft the prompt” workflow without exposing a second provider implementation to the UI.

## OpenAI-compatible providers

Existing OpenAI and Gemini adapters remain unchanged. They continue to use their current request formats and can coexist with the DashScope channel. A model value is stored as `channelId::modelId`, so changing a model also selects the correct endpoint and API key.

## Secret handling

Never commit an API key, put it in a request fixture, or paste it into a GitHub Actions variable that is not required. Desktop builds persist channel keys through Electron `safeStorage`; the renderer persistence layer stores only redacted channel records.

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
```

## Protocol decision

DashScope is the provider platform; HTTP and the DashScope SDK are two clients for the same provider. The desktop app standard is native DashScope HTTP behind the `ModelAdapter` seam. This keeps model names and new request parameters available without waiting for a client release, avoids shipping a Python runtime, and preserves compatibility with other providers. The official SDK may be used inside a future main-process worker when it provides meaningful task or streaming helpers, but it is never required for a model to be supported. Any SDK usage must keep an HTTP fallback for new models and provider-specific parameters.

The transport owns endpoint selection, request shaping, model limits, timeout/cancellation, retry classification, polling when an asynchronous endpoint is selected, URL expiry handling, and response normalization. Pages and batch workflows do not call DashScope or an SDK directly.

## Extending a provider

Add a transport module under `src/services/api/`, then route it from the shared image/vision service or a concrete `ModelAdapter`. Keep model limits, request shaping, polling, retry classification, and response normalization inside that module. Do not add provider branches to workbench pages or batch loops.
