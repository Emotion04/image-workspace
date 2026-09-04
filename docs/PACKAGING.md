# Denim Studio 打包流程

## 快速结论

- 日常 Windows 打包：`npm run electron:build:win`
- macOS Intel：`npm run electron:build:mac:x64`
- macOS Apple Silicon：`npm run electron:build:mac:arm64`
- Windows/macOS 全平台：手动运行 `.github/workflows/build-desktop.yml`，或推送 `v*` 版本标签自动运行

## 为什么第一次慢

第一次运行会下载 Electron、NSIS 和 portable 打包工具，后续会复用本机或 GitHub runner 的缓存。

主进程现在包含阿里云视觉 SDK，不能排除运行时依赖。`package.json` 的 `build.extraResources` 只复制 SDK 及其传递依赖到 `resources/node_modules`，`scripts/electron-before-build.cjs` 返回 `false` 让 electron-builder 跳过完整开发依赖树扫描。`electron/viapi.cjs` 在开发环境读取项目依赖，在打包环境读取 `resources/node_modules`。

## 本地 Windows

```powershell
npm ci --legacy-peer-deps
npm run typecheck
npm run electron:build:win
```

### 加速本地调试

不需要每次都生成安装包。最快的桌面回归方式是在新终端执行：

```powershell
# 已经安装过依赖时不要重复 npm ci
npm run build -- --base ./
npx electron-builder --win --x64 --dir --publish never
node scripts/test-packaged-runtime.cjs release/win-unpacked/resources
```

`--dir` 只生成 `release/win-unpacked/`，适合启动并验证 Electron 运行时；需要给别人安装时再执行 `npm run electron:build:win` 生成 NSIS 和 portable。Electron、NSIS 和 portable 工具会使用本机缓存，通常不必清理 `release/` 或重新下载。关闭正在运行的桌面程序后再构建，避免 Windows 文件锁；日常完整修改仍可直接 push，交给 GitHub Actions 三平台矩阵构建。

产物位于 `release/`：

- `Denim-Studio-<version>-x64-setup.exe`：NSIS 安装版
- `Denim-Studio-<version>-x64-portable.exe`：绿色版
- `*.blockmap`：增量更新所需文件

打包脚本已经包含 `npm run build -- --base ./`，桌面端必须使用相对资源路径。

## macOS

Windows 不负责生成正式 macOS DMG。请在真实 macOS 或 GitHub Actions 上执行：

```bash
npm ci --legacy-peer-deps
npm run typecheck
npm run electron:build:mac:x64       # Intel
npm run electron:build:mac:arm64    # Apple Silicon
```

未签名应用首次打开时，在 Finder 中右键选择“打开”。CI 对未签名构建不会设置空的签名环境变量，而是显式关闭自动签名发现；不要把空的 `CSC_LINK` 传给 electron-builder，否则空路径可能被解析为工作目录并导致“不是文件”错误。正式分发需要在 macOS runner 配置：

- `CSC_LINK`
- `CSC_KEY_PASSWORD`
- `APPLE_ID`
- `APPLE_APP_SPECIFIC_PASSWORD`
- `APPLE_TEAM_ID`

## GitHub Actions

`.github/workflows/build-desktop.yml` 的矩阵包括：

- Windows x64：`windows-latest`
- macOS Intel：`macos-15-intel`
- macOS arm64：`macos-15`

`build-desktop.yml` 的每个 runner 都会执行依赖安装（含阿里 SDK）、类型检查、无费用契约测试、桌面生产构建、产物结构校验、实际加载阿里 SDK 及 artifact 上传。推送 `main`/`master` 会自动编译三平台测试包并上传 artifact；`quality.yml` 只在 Pull Request 做轻量检查，避免重复构建。`workflow_dispatch` 用于手动验证，推送 `v*` 标签会在同一矩阵基础上自动创建 GitHub Release。

macOS 解包目录由 electron-builder 按默认架构决定：x64 通常是 `release/mac`，arm64 通常是 `release/mac-arm64`。CI 不依赖固定目录，而是自动寻找 `.app` 并用 `file` 校验二进制架构；这能避免只修改功能或升级 electron-builder 后出现“构建成功但验证失败”的假故障。

建议发布步骤：

1. 更新 `package.json` 的 `version`、`VERSION` 和 `CHANGELOG.md`，保持版本一致。
2. 提交并推送到 GitHub；无需等待本地 Electron 编译，Actions 会自动编译并校验测试包。
3. 如果 Actions 报错，根据对应 runner 的日志修改后再次推送。
4. 重大更新时创建并推送版本标签，例如 `git tag v0.16.1; git push origin v0.16.1`，由 Actions 自动打包并发布。
5. 在 Actions 和 Release 页面检查三平台产物。

若当前 `main` 构建已经完成但尚未创建 Release，有两个选择：从该 workflow run 的 Artifacts 下载文件，在 GitHub 的 Releases 页面手动创建版本并上传；或者在对应 commit 创建 `v*` 标签。后者会重新构建三平台，然后自动生成可复现的 Release，适合作为正式发布方式。

## 常见问题

### Windows `EPERM` 文件锁

通常是正在运行的 Vite/Electron、杀毒软件或旧的 `release/win-unpacked.tmp` 占用文件。

1. 关闭 `npm run dev`、`npm run electron:dev` 和已打开的桌面程序。
2. 不要在 Vite 运行时执行 `npm ci`；如果 `lightningcss*.node` 被锁，先停止 Vite，再执行 `npm ci --legacy-peer-deps`。
3. 只清理明确的打包临时目录后重试：`release/win-unpacked.tmp`。
4. 仍失败时直接使用 GitHub Actions；全新 runner 不会继承本机锁文件。

### 构建后页面空白

确认打包命令包含 `--base ./`，并确认桌面端使用 Hash 路由。不要改回绝对资源路径 `/assets/...`。

### 为什么本地没有 macOS 包

Electron-builder 的 macOS DMG、签名和公证必须在 macOS 环境完成。Windows 只能验证 Windows 包；跨平台验证交给 GitHub Actions 矩阵。

## 发布前检查

```bash
npm ci --legacy-peer-deps
npm run typecheck
npm run build -- --base ./
```

然后至少检查：

- Windows 安装版能启动并进入工作台。
- Windows portable 能启动并读取配置。
- macOS 两种架构的 `.app` 内存在 `Contents/MacOS/Denim Studio` 和 `Contents/Resources/app.asar`，且二进制架构与目标一致。
- 真实模式的 Key 只通过设置写入，不出现在构建日志和仓库文件中。
