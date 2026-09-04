# Architecture Roadmap

## Current decision

Denim Studio remains a local-first Electron desktop application. The renderer owns prompt composition, workflow semantics, canvas interaction, reference-image preparation, previews, and local asset persistence. The Electron main process owns native dialogs, encrypted credentials, and provider network transport where the native bridge is available.

The native path is asynchronous. `ipcRenderer.invoke`, `ipcMain.handle`, `fetch`, `AbortController`, and asynchronous file I/O do not block Electron's event loop. CPU-heavy image encoding, decoding, composition, and preview work should remain in the renderer or a Worker.

## Multi-runtime deployment contract

“部署到服务器后和本地完全一样”不是运行时层面的承诺。它应该表现为相同的产品行为：相同的任务输入语义、提示词组合规则、模型适配结果、错误分类、重试策略和历史/资产保存意图。实现这些行为的运行环境不同：

| Target | Runtime responsibilities | Deliberate boundary |
| --- | --- | --- |
| Electron desktop | Native IPC, local encrypted credentials, local files, real provider calls | No renderer-owned native APIs or secret reads |
| Server API/worker | Authenticated HTTP, server secret store, queue, durable database/object storage, provider calls | No Electron imports, window globals, or local desktop paths |
| Vercel preview | Static Vite assets and demo/local UI state | No Electron main process, VIAPI, or real provider key |

The desktop and server Implementations must consume the same typed workflow, task, ModelAdapter, Gateway, and persistence Interfaces. They may use different storage and scheduling Implementations. Vercel remains a preview until a separately deployed server proxy is connected; it is not a hidden server runtime.

Current status: the Electron path is usable for the implemented native operations, the Vercel target is a browser preview, and `apps/server` now provides the first HTTP entrypoint, SQLite task store, persistent queue, local media store, and provider Gateway. Cross-runtime parity remains a contract and test target: server and Electron deliberately use different runtime Implementations behind the same core Interfaces.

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
- Added `packages/core` as the shared runtime-neutral package for model adapters, task definitions, workflow execution, server task contracts, and DashScope model capabilities.
- Added `apps/server` with HTTP health/task/media routes, SQLite persistence, restart-aware queue recovery, local fixture-backed integration tests, and server Adapters for DashScope, OpenAI-compatible image protocols, and VIAPI.
- Added `Dockerfile`, `.env.server.example`, and [`docs/SERVER-DEPLOYMENT.md`](SERVER-DEPLOYMENT.md) for a single-container server deployment. The server injects `/config.js` so browser clients submit tasks to the server instead of attempting direct provider calls.

Non-DashScope renderer transports still use a temporary compatibility credential bridge so existing OpenAI/Gemini channels continue working after restart. It is intentionally not part of the target security Interface and must not gain new callers.

## Deliberately deferred

- Cross-page/global rate limiting, budget enforcement, and provider fairness.
- A multi-process remote worker pool and object storage. The first server queue is deliberately in-process with SQLite-backed task records; queued tasks recover after restart, while running tasks become explicit failures for manual retry.

Server deployment is now a working first slice, introduced as a staged migration rather than a second copy of the application. Production hardening (authentication, worker isolation, object storage, rate limiting) remains separate work and is not required for the current shared internal workspace.

The current DashScope asynchronous polling, cancellation, retry, and timeout behavior is sufficient while the application remains open. Revisit the TaskManager when users need work to continue after closing the window, recovery after a crash/restart, or shared scheduling across multiple windows. Revisit global rate limiting when batch, image, canvas, and video workloads compete for the same provider quota.

## Next migration

Continue migrating all runtime-specific calls behind named-operation Model Gateway Modules. The server Gateway and Electron main-process Gateway both accept typed generation intent, never an API key, arbitrary URL, or arbitrary headers. Each runtime binds provider format, base URL, credential, and permitted operation, then delegates to a provider Adapter. VIAPI already follows this shape; OpenAI-compatible image and vision calls are the next desktop migration.

Migrate the providers in this order:

1. DashScope model catalog and image/vision calls (the existing native path is the pilot).
2. OpenAI-compatible image and vision calls.
3. Gemini image and vision calls, including a narrow progress/streaming Interface.
4. Video and audio calls.
5. Custom model scripts. They currently execute `new Function` in the renderer and receive `apiKey`; they must either move to a constrained main-process Adapter or remain explicitly marked as a trusted/direct-network exception.

## Test policy

The Interface is the test surface. Contract and integration tests use fake Adapters or a local fixture server and never call billable provider endpoints. Live DashScope smoke tests remain explicit manual release checks. GitHub Actions validates typecheck, contract tests, and Windows/macOS package structure; it does not need provider keys for those checks.

## Definition of done for a multi-runtime change

1. Domain Modules and Interfaces contain no runtime-specific imports.
2. Electron and server Implementations call the shared workflow/Gateway contract instead of page code or provider-name branches.
3. Browser/Vercel behavior is explicit: demo mode or a configured server proxy, never an accidental direct credential call.
4. Contract tests cover success, provider errors, retry/cancellation semantics, and persistence intent without billable requests.
5. The changed-file formatting check, typecheck, web build, and relevant desktop/server smoke checks pass in CI.
