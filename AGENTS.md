# Denim Studio Engineering Rules

`CONTEXT.md` is the durable project context. Read it before changing product terminology, deployment topology, provider integration, or runtime seams; update it when a load-bearing decision changes.

## Domain Modules

- `src/services/api/prompts.ts` is the single prompt-catalog Module. It owns built-in prompts, remote prompt sources, filtering, pagination, stable prompt keys, caching, and refresh events.
- Prompt consumers must import the shared `Prompt` Interface and catalog functions. Do not create page-local prompt arrays, fetchers, category lists, or prompt identity formats.
- `src/components/prompts/use-prompt-list.ts` and `src/components/prompts/prompt-select-dialog.tsx` are the shared query and selection Modules. Canvas, workbench, home, and dialogs should reuse them.
- Prompt favorites belong to `src/stores/use-prompt-favorites-store.ts`. They are reusable instructions and must not be silently stored as text records in My Assets.
- My Assets is the durable media and manually saved content collection. Generated images enter it only through an explicit save action or a documented workflow.
- A workflow definition is an executable recipe: it may reference prompt entries, but also defines input policy, stages, output defaults, and validation expectations. It is not just an alternate name for a prompt string. Legacy `ExpertPreset` names remain compatibility aliases only.
- `src/domain/workflows/expert-workflow-executor.ts` is the shared workflow orchestrator (new callers use `executeWorkflow`). Workbench and batch must call it instead of importing provider APIs directly.
- `src/domain/generation/model-adapter.ts` is the provider Adapter Interface. A concrete Adapter may implement synchronous calls, polling, multi-step generation, streaming, or provider-specific error handling behind its single `run` method.
- `src/domain/tasks/task-registry.ts` is the single user-facing task taxonomy. Keep `common`, `alibaba`, and `generation` task definitions there; a provider is an implementation detail of a task, not a second page-level taxonomy. The old `ExpertPreset` name is a compatibility alias only.
- `src/services/generation-history.ts` is the shared history boundary. Generation output is persisted there first; My Assets receives generated media only after an explicit save action. History cleanup must delete only history-owned media and never delete asset-referenced files.
- Provider HTTP transports live under `src/services/api/` (for example `dashscope.ts`). Keep endpoint paths, request/response schemas, model capability limits, URL expiry handling, and provider error mapping inside the transport. Pages and batch loops must consume `ModelAdapter` or the shared API service instead of branching on provider names.
- DashScope model knowledge lives in `src/services/api/dashscope-capabilities.ts`. Add or update a model profile there; do not add another model-name conditional in a page, batch loop, or adapter. Unknown models should remain pass-through capable through `providerParameters` until their documented limits are confirmed.
- DashScope model discovery uses the provider's `/models` catalog when available. Catalog metadata can enrich the shared registry, but it must not replace confirmed per-model limits because the catalog does not describe every image-specific constraint.
- DashScope image transport supports synchronous and asynchronous task modes. Keep task polling, cancellation, timeout, response normalization, and `DashScopeError` classification inside the transport; callers must not poll `/tasks` themselves.
- DashScope protocol decision: the desktop runtime uses native DashScope HTTP behind the provider transport. The official Python/Node SDKs are optional main-process or worker adapters only; they must not be required for model support, and any SDK path keeps an HTTP fallback for newly released models and provider-specific parameters.
- In a packaged Electron shell, DashScope requests must use `preload.cjs`/`main.cjs` IPC. The IPC payload may contain `channelId`, endpoint path, and request body, but never an API key; browser-only development may use the renderer HTTP fallback.
- `electron/credential-vault.cjs` owns encrypted desktop credentials. The native credential Interface exposes status, save, and removal, but never a generic secret-read operation. `loadLegacyRendererCredentials` is a temporary, non-DashScope compatibility bridge only; do not add callers, and remove it when the typed main-process Adapter migration is complete.
- Do not add a generic authenticated HTTP IPC tunnel. A ProviderGateway Interface must use named operations and resolve the credential, provider format, and permitted endpoint together in the main process.

## DRY and Locality

- Apply the deletion test before adding a helper: a shared Module is justified when deleting it would make the same knowledge reappear in multiple callers.
- Keep one source of truth for domain data and behavior. Consumers should depend on a small Interface and should not know cache, persistence, or provider details.
- Prefer a deep Module with high Leverage and Locality over several shallow pass-through wrappers.
- A Seam is the place where behavior can change without editing every caller. Add an Adapter when a second implementation or provider actually exists; one adapter is only a hypothetical seam.
- The Interface is the test surface. Keep it stable, typed, and explicit about errors, ordering, persistence, and refresh behavior.
- When changing a cross-page concept, audit all `src/` imports and update the shared Module first. Do not patch individual pages until the shared Interface is correct.

## UI Integration

- Theme definitions belong in `src/lib/app-theme-registry.ts`; it is the one source for the selectable theme list, color scheme, canvas mapping, and brand palette. `src/lib/app-theme.ts` derives Ant Design's official theme Tokens and CSS variables from it; do not edit library files under `node_modules`. Pages use semantic tokens such as `primary`, `primary-foreground`, and `brand-subtle`, not local brand hex values. Keep the top navigation neutral black/white across themes, and warning/success/error colors independent. Import reset styles in the CSS base layer so they cannot override utility text colors; verify light/dark contrast and narrow layouts after theme changes.
- Browser storage estimates are optional capabilities. Missing or rejected `navigator.storage.estimate` must not prevent IndexedDB statistics; unknown quota is not zero. Label browser storage separately from server disk storage. Channel configuration status must use the shared credential/status helpers and must not imply a successful provider test.
- Use stable prompt keys (`sourceId:id`) for navigation and deep links; never rely on array indexes.
- Catalog refreshes must invalidate every consumer through the shared catalog update event.
- Keep user-facing actions semantically distinct: `使用` applies a prompt to the workbench, `收藏` saves a prompt favorite, and `保存到我的资产` persists generated media.
- Use `workbenchPath()`/`readLaunchIntent()` for prompt, task, asset, and history deep links. Do not hand-build query strings in individual pages. A history launch must carry `historyId` so the workbench can restore its prompt and references.
- Shared interaction feedback lives under `src/components/ui/motion/`. Use `motionTokens`, the root `MotionConfig`, and semantic components such as `StatusIndicator` for loading/success/error/warning states. Do not create page-local animation timings or duplicate keyframes for the same semantic state; all primitives must honor the user's reduced-motion preference.

## Desktop Packaging

- Keep renderer code browser-compatible. Native filesystem, secrets, dialogs, and external paths belong behind `electron/preload.cjs` and `electron/main.cjs` IPC handlers.
- Use `path.join` and Electron `app.getPath()` for all local paths; never concatenate Windows drive letters or backslashes in shared code.
- The Electron production build uses relative Vite assets (`--base ./`) and selects Hash routing for `file://` so Windows and macOS deep links behave the same.
- Renderer dependencies are compiled into `dist`; native runtime dependencies are copied by the explicit electron-builder `extraResources` allowlist. Revisit that allowlist whenever a new main-process dependency is added, update its packaged-module loader, and verify the packaged app can resolve it on Windows and macOS.
- Every desktop change must pass typecheck, web build, contract tests, and the Windows/macOS GitHub Actions matrix before release. Local checks are optional convenience checks; do not require a local Electron package when the same validation is delegated to CI. Signing and notarization are optional build credentials, not runtime requirements.
- Contract tests must not invoke billable model endpoints. Use fake adapters, local fixtures, or pure Module tests; retain live provider smoke tests as explicit manual release checks.

## Runtime Boundaries and Formatting

- The renderer, Electron desktop shell, server API, and Vercel preview are separate runtime targets. They share domain Interfaces and behavior contracts, not native APIs, credentials, storage engines, or server entrypoints.
- A feature is runtime-neutral when its domain Module can run without `window`, `electron`, filesystem paths, browser-only globals, or server process state. Runtime-specific work belongs behind an Adapter or named Gateway operation.
- “Same behavior” means the same task semantics, prompt/result contracts, error categories, retry rules, and persistence intent. Local filesystem + Electron IPC, server HTTP + queue/storage, and Vercel demo mode may have different Implementations and are not expected to share every capability.
- The server target lives under `apps/server` with its own entrypoint and dependency boundary. Do not copy page logic or add server-only packages to shared domain Modules. The server must consume the same workflow, task, Adapter, and persistence Interfaces, with contract tests covering both desktop and server Implementations.
- The server task queue must persist an execution generation/token so stale callbacks from a canceled attempt cannot overwrite a retry. Persist provider failures as safe structured errors, and delete only media that is no longer referenced by another task. Cover these invariants with fixture-backed contract tests.
- Prettier is the repository formatter; it normalizes layout, quotes, commas, line endings, and other syntax presentation. It does not prove type correctness, runtime behavior, architecture, or provider compatibility. Typecheck, contract tests, integration tests, and package smoke checks cover those concerns.
- New or modified source files must pass `npm run format:check:changed`. The repository currently has an existing formatting baseline, so do not run `npm run format` during feature work or mix a full-repository rewrite with product changes. A one-time formatting baseline may be proposed as a separate commit when the team is ready.
- Documentation changes must update `CONTEXT.md` or the relevant `docs/` decision record when they change a provider, runtime boundary, persistence contract, packaging rule, or canonical term. Documentation guides the work; CI checks make the most important rules executable.

## Personal-Use Security and Release Policy

- Public server deployments must protect pages, task APIs, diagnostics, and media through the shared server access guard. Keep the shared-account model proportional to the internal team; do not add enterprise identity infrastructure or password-generation workflows without a concrete need. Missing or blank access credentials must fail closed; only minimal `/healthz` is anonymous. Require HTTPS at the reverse proxy and keep the application port private.
- Server environment loading belongs in the server configuration Module, resolves the default file relative to the project, and preserves injected environment values. Keep Node requirements, CI, Docker, and deployment instructions aligned. Access-control and configuration contracts must use local fixtures and never invoke paid providers.
- Denim Studio is a personal internal desktop application, not a multi-tenant enterprise service. Keep credential handling pragmatic and proportional; do not turn ordinary feature work into an enterprise threat-modeling project or make a full security migration a release blocker.
- User-entered provider keys may be retained in the local desktop settings. The existing native `safeStorage` vault is preferred where it is already implemented, but it is an implementation aid rather than a reason to delay product work.
- The non-negotiable boundary is that real keys must never be hardcoded, committed, placed in fixtures, logs, screenshots, build artifacts, or GitHub Actions configuration. Diagnostics and tests use placeholders or local credentials only, and must never print a real key.
- Pushes to `main`/`master` and manual runs let GitHub Actions compile and validate the Windows/macOS installers; local Electron packaging is not required for ordinary development. `.github/workflows/quality.yml` keeps pull-request checks lightweight, while `.github/workflows/build-desktop.yml` uploads test artifacts for branch pushes and creates a formal GitHub Release only for a pushed `v*` tag.
