# Denim Studio Engineering Rules

## Domain Modules

- `src/services/api/prompts.ts` is the single prompt-catalog Module. It owns built-in prompts, remote prompt sources, filtering, pagination, stable prompt keys, caching, and refresh events.
- Prompt consumers must import the shared `Prompt` Interface and catalog functions. Do not create page-local prompt arrays, fetchers, category lists, or prompt identity formats.
- `src/components/prompts/use-prompt-list.ts` and `src/components/prompts/prompt-select-dialog.tsx` are the shared query and selection Modules. Canvas, workbench, home, and dialogs should reuse them.
- Prompt favorites belong to `src/stores/use-prompt-favorites-store.ts`. They are reusable instructions and must not be silently stored as text records in My Assets.
- My Assets is the durable media and manually saved content collection. Generated images enter it only through an explicit save action or a documented workflow.
- An expert preset is an executable workflow recipe: it may reference prompt entries, but also defines input policy, stages, output defaults, and validation expectations. It is not just an alternate name for a prompt string.
- `src/domain/workflows/expert-workflow-executor.ts` is the shared workflow orchestrator. Workbench and batch must call it instead of importing provider APIs directly.
- `src/domain/generation/model-adapter.ts` is the provider Adapter Interface. A concrete Adapter may implement synchronous calls, polling, multi-step generation, streaming, or provider-specific error handling behind its single `run` method.
- Provider HTTP transports live under `src/services/api/` (for example `dashscope.ts`). Keep endpoint paths, request/response schemas, model capability limits, URL expiry handling, and provider error mapping inside the transport. Pages and batch loops must consume `ModelAdapter` or the shared API service instead of branching on provider names.
- DashScope model knowledge lives in `src/services/api/dashscope-capabilities.ts`. Add or update a model profile there; do not add another model-name conditional in a page, batch loop, or adapter. Unknown models should remain pass-through capable through `providerParameters` until their documented limits are confirmed.
- DashScope model discovery uses the provider's `/models` catalog when available. Catalog metadata can enrich the shared registry, but it must not replace confirmed per-model limits because the catalog does not describe every image-specific constraint.
- DashScope image transport supports synchronous and asynchronous task modes. Keep task polling, cancellation, timeout, response normalization, and `DashScopeError` classification inside the transport; callers must not poll `/tasks` themselves.
- DashScope protocol decision: the desktop runtime uses native DashScope HTTP behind the provider transport. The official Python/Node SDKs are optional main-process or worker adapters only; they must not be required for model support, and any SDK path keeps an HTTP fallback for newly released models and provider-specific parameters.
- In a packaged Electron shell, DashScope requests must use `preload.cjs`/`main.cjs` IPC. The IPC payload may contain `channelId`, endpoint path, and request body, but never an API key; browser-only development may use the renderer HTTP fallback.

## DRY and Locality

- Apply the deletion test before adding a helper: a shared Module is justified when deleting it would make the same knowledge reappear in multiple callers.
- Keep one source of truth for domain data and behavior. Consumers should depend on a small Interface and should not know cache, persistence, or provider details.
- Prefer a deep Module with high Leverage and Locality over several shallow pass-through wrappers.
- A Seam is the place where behavior can change without editing every caller. Add an Adapter when a second implementation or provider actually exists; one adapter is only a hypothetical seam.
- The Interface is the test surface. Keep it stable, typed, and explicit about errors, ordering, persistence, and refresh behavior.
- When changing a cross-page concept, audit all `src/` imports and update the shared Module first. Do not patch individual pages until the shared Interface is correct.

## UI Integration

- Use stable prompt keys (`sourceId:id`) for navigation and deep links; never rely on array indexes.
- Catalog refreshes must invalidate every consumer through the shared catalog update event.
- Keep user-facing actions semantically distinct: `使用` applies a prompt to the workbench, `收藏` saves a prompt favorite, and `保存到我的资产` persists generated media.

## Desktop Packaging

- Keep renderer code browser-compatible. Native filesystem, secrets, dialogs, and external paths belong behind `electron/preload.cjs` and `electron/main.cjs` IPC handlers.
- Use `path.join` and Electron `app.getPath()` for all local paths; never concatenate Windows drive letters or backslashes in shared code.
- The Electron production build uses relative Vite assets (`--base ./`) and selects Hash routing for `file://` so Windows and macOS deep links behave the same.
- Renderer dependencies are compiled into `dist`; `scripts/electron-before-build.cjs` tells electron-builder not to copy the development `node_modules` tree. Remove that hook before adding a native Node runtime dependency.
- Every desktop change must pass `npm run typecheck`, `npm run build -- --base ./`, and the Windows/macOS GitHub Actions matrix before release. Signing and notarization are optional build credentials, not runtime requirements.
