# 桌面版打包与发布

本文说明 Windows/macOS 桌面包如何生成、在哪里下载，以及遇到构建错误时先查什么。日常开发不要求每次本地打包；完成一轮功能后推送 GitHub，由 Actions 做跨平台构建。

## 产物和运行目标

| 目标                | 产物                         | 说明                     |
| ------------------- | ---------------------------- | ------------------------ |
| Windows x64         | NSIS 安装版、portable 绿色版 | 可交给同事安装或直接运行 |
| macOS Intel         | DMG、ZIP                     | 在 Intel Mac 上使用      |
| macOS Apple Silicon | DMG、ZIP                     | 在 M 系列 Mac 上使用     |

macOS 包不能在 Windows 本机生成；Windows 包、macOS 两种架构和运行时结构由 GitHub Actions 矩阵分别构建。未签名的 macOS 包首次打开时，在 Finder 中右键选择“打开”；正式公开分发再配置签名和公证。

## 本地 Windows 打包

完整安装依赖并检查：

```powershell
npm ci --legacy-peer-deps
npm run typecheck
```

生成 Windows 安装版和绿色版：

```powershell
npm run electron:build:win
```

产物在 release/：

- Denim-Studio-<版本>-x64-setup.exe：NSIS 安装版；
- Denim-Studio-<版本>-x64-portable.exe：绿色版；
- \*.blockmap：增量更新相关文件。

### 加速本地验证

不需要安装包时，使用解包目录构建：

```powershell
npm run build -- --base ./
npx electron-builder --win --x64 --dir --publish never
node scripts/test-packaged-runtime.cjs release/win-unpacked/resources
```

--dir 只生成 release/win-unpacked/，适合验证 Electron 主进程、阿里云 SDK 和页面能否启动。安装版/绿色版留到准备交付时再生成。Electron、NSIS 和 portable 工具会使用本机缓存，通常无需删除缓存或重复下载。

构建前关闭 Vite、Electron 和已经打开的 Denim Studio，避免 Windows 文件锁。

## GitHub Actions（推荐日常方式）

工作流文件是 .github/workflows/build-desktop.yml：

- 推送 main 或 master：构建 Windows、macOS Intel、macOS arm64，并上传测试 artifact；
- 手动运行 workflow_dispatch：按需重新构建；
- 推送 v\* 标签：在同一矩阵基础上创建正式 GitHub Release；
- 普通分支构建不会创建 Release，因此不会产生大量正式版本；
- quality.yml 负责较轻的类型检查、契约测试和网页构建，避免与桌面矩阵重复打包。

日常发布流程：

1. 完成功能，确认没有把 Key 放进代码、日志、截图或配置；
2. 推送完整修改，等待 Actions 的三平台构建；
3. 从 Actions 的 Artifacts 下载测试包，或检查 Release 页面；
4. 重大更新时同步版本号、VERSION 和 CHANGELOG.md；
5. 创建并推送标签，例如：

```bash
git tag v0.2.0
git push origin v0.2.0
```

如果当前 commit 已经构建成功但没有 Release，可以直接下载 artifact 手动上传到 GitHub Releases；推送标签则会重新构建一套可复现的正式包。

## 打包时为什么会包含额外依赖

Electron-builder 只把 dist/**/\* 和 electron/**/\* 放进应用主体。主进程需要的阿里云 SDK 及其运行时传递依赖通过 build.extraResources 显式复制到 resources/node_modules，避免开发环境的整个 node_modules 被塞进安装包。

如果以后新增主进程依赖：

1. 检查它是否需要在打包后运行；
2. 把它及必要的传递依赖加入 extraResources；
3. 更新打包后的模块加载路径；
4. 在 Windows/macOS Actions 中验证“应用能启动并能解析依赖”。

不要为了省体积再次排除主进程运行时依赖。过去出现的 @tootallnate/once 缺失，就是运行时依赖没有进入包内。

## 常见问题

### Windows EPERM: operation not permitted, rename ...win-unpacked.tmp...

通常是正在运行的应用、Vite、杀毒软件或旧临时目录占用文件：

1. 关闭 Denim Studio、npm run dev 和 npm run electron:dev；
2. 确认没有残留的 Denim Studio.exe 进程；
3. 只删除明确的 release/win-unpacked.tmp 后重试；
4. 仍失败时推送 GitHub，让全新 runner 构建。

### macOS 报“不是文件”或签名相关错误

不要把空的 CSC_LINK、CSC_KEY_PASSWORD 传给 electron-builder。未配置签名时应关闭自动签名发现；正式签名需要在 GitHub Secrets 配置：

- CSC_LINK
- CSC_KEY_PASSWORD
- APPLE_ID
- APPLE_APP_SPECIFIC_PASSWORD
- APPLE_TEAM_ID

### macOS 构建成功但校验找不到应用

不同架构的解包目录可能是 release/mac 或 release/mac-arm64。CI 应查找实际的 .app 并用 file 检查二进制架构，不要把某一个目录名写死。

### 打包后页面空白

确认构建使用相对资源路径：

```powershell
npm run build -- --base ./
```

同时保持桌面端的 Hash 路由；不要改回 /assets/... 这类绝对路径。

### 为什么本地没有 macOS 包

macOS DMG、签名和公证必须在 macOS 环境完成。Windows 只能构建 Windows 包，跨平台包交给 GitHub Actions。

## 发布前最小检查

```powershell
npm ci --legacy-peer-deps
npm run typecheck
npm run test:contracts
npm run test:server
npm run build -- --base ./
```

桌面 CI 还会检查：

- Windows/macOS 应用目录中存在可启动二进制和 Contents/Resources/app.asar；
- 目标架构与 runner 一致；
- 阿里云 SDK 等主进程运行时依赖可解析；
- 测试不需要真实模型 Key，也不会产生供应商费用。

真实模型 smoke test 是发布后的手动检查，可能消耗额度。桌面包和服务器部署的边界见 SERVER-DEPLOYMENT.md。
