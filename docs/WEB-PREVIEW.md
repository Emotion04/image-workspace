# Vercel Web Preview

Denim Studio can be deployed to Vercel as a browser-only preview. The preview is for checking layout and interaction; it does not provide an Electron main process, local native credentials, Alibaba VIAPI, or a server-side model proxy.

## Recommended setup

Keep one source of truth in `main` and connect the repository to a Vercel project. The checked-in `vercel.json` uses the npm lockfile, runs `npm run build`, and serves `dist`. Do not add model keys to Vercel environment variables for this preview. Vercel only runs the web build; GitHub Actions remains responsible for desktop compilation.

If a stable preview URL is needed without treating `main` as production, create a temporary `preview/web` branch and deploy that branch as a Vercel Preview Deployment. It is only a branch pointer, not a second copy of the project; merge the latest `main` into it before refreshing the preview.

## Electron packaging boundary

Vercel configuration is not included in the desktop installer. Electron-builder packages only `dist/**/*` and `electron/**/*`; `vercel.json`, `.github/`, `docs/`, and preview-only settings do not increase the installed application size.
