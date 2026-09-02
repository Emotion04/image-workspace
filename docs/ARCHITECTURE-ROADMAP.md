# Architecture Roadmap

## Current decision

Denim Studio remains a local-first Electron desktop application. The renderer owns prompt composition, workflow semantics, canvas interaction, reference-image preparation, previews, and local asset persistence. The Electron main process owns native dialogs, encrypted credentials, and provider network transport where the native bridge is available.

The native path is asynchronous. `ipcRenderer.invoke`, `ipcMain.handle`, `fetch`, `AbortController`, and asynchronous file I/O do not block Electron's event loop. CPU-heavy image encoding, decoding, composition, and preview work should remain in the renderer or a Worker.

## Completed in this iteration

- Added `electron/credential-vault.cjs` as the desktop credential Module.
- Removed generic `readSecret` and `writeSecret` from preload.
- DashScope credentials are native-only and are exposed to the renderer only as configured/not-configured status.
- Existing encrypted credentials are migrated without requiring the user to enter them again.
- Configuration export is always redacted, including API keys and WebDAV passwords.
- Added zero-cost contract tests and runs them in the desktop GitHub Actions matrix.
- Added a single task registry for common workflows, Alibaba VIAPI capabilities, and free image generation. Every launcher uses the same task IDs and deep-link contract.
- Added local generation history. Successful results are copied into history first and only enter My Assets after an explicit save action.
- Added the Alibaba VIAPI main-process SDK Adapter for clothing/product/body segmentation, image resizing, super-resolution, and watermark removal.
- Added OpenAI-compatible Images API and Responses `image_generation` as protocol options on a model channel rather than separate user-facing features.

Non-DashScope renderer transports still use a temporary compatibility credential bridge so existing OpenAI/Gemini channels continue working after restart. It is intentionally not part of the target security Interface and must not gain new callers.

## Deliberately deferred

- A durable main-process TaskManager with restart recovery.
- Cross-page/global rate limiting, budget enforcement, and provider fairness.
- A server or remote worker pool.

The current DashScope asynchronous polling, cancellation, retry, and timeout behavior is sufficient while the application remains open. Revisit the TaskManager when users need work to continue after closing the window, recovery after a crash/restart, or shared scheduling across multiple windows. Revisit global rate limiting when batch, image, canvas, and video workloads compete for the same provider quota.

## Next migration

Introduce a named-operation Model Gateway Module in the main process. Its Interface should accept a channel ID and typed generation intent, never an API key, arbitrary URL, or arbitrary headers. The main process binds the channel's provider format, base URL, credential, and permitted operation, then delegates to a provider Adapter. VIAPI already follows this shape; OpenAI-compatible image and vision calls are the next migration.

Migrate the providers in this order:

1. DashScope model catalog and image/vision calls (the existing native path is the pilot).
2. OpenAI-compatible image and vision calls.
3. Gemini image and vision calls, including a narrow progress/streaming Interface.
4. Video and audio calls.
5. Custom model scripts. They currently execute `new Function` in the renderer and receive `apiKey`; they must either move to a constrained main-process Adapter or remain explicitly marked as a trusted/direct-network exception.

## Test policy

The Interface is the test surface. Contract and integration tests use fake Adapters or a local fixture server and never call billable provider endpoints. Live DashScope smoke tests remain explicit manual release checks. GitHub Actions validates typecheck, contract tests, and Windows/macOS package structure; it does not need provider keys for those checks.
