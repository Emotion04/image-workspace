# Vercel 网页预览

Vercel 版本用于查看界面、交互和演示模式。它不是服务器，也不运行 Electron 主进程，因此默认不调用真实模型、不使用本地凭据、不提供阿里云 VIAPI。

## 部署方式

把 GitHub 仓库连接到 Vercel 即可。仓库中的 vercel.json 已配置：

- 使用 npm lockfile 安装依赖；
- 执行 npm run build；
- 发布 dist/；
- 将页面路由回退到 index.html。

建议把 main 作为唯一源分支。若需要固定的演示版本，可以创建临时 preview/web 分支，但它只是一个部署指针，不是第二套代码；更新预览前合并最新 main。

## 预览中的模型行为

- Vercel 页面不保存 DashScope、image2 或 VIAPI Key；
- 官方模型域名和很多中转站不保证浏览器 CORS，页面不会反复尝试直连；
- 没有服务器代理时，真实模型操作应显示演示/不可用状态；
- 需要浏览器真实生图时，把同一份 renderer 构建部署到 apps/server，由服务器注入 /config.js，并通过服务器任务接口调用模型；
- 服务器网页和 Vercel 预览不是同一运行环境，详见 SERVER-DEPLOYMENT.md。

## 与 Electron 的边界

Electron-builder 只打包 dist/**/\* 和 electron/**/\*。vercel.json、.github/、docs/ 和预览配置不会进入桌面安装包，也不会因为部署 Vercel 而增加桌面运行时逻辑。

## 预览验收

```bash
npm ci --legacy-peer-deps
npm run build
npm run start
```

检查首页、任务卡片、提示词选择、演示队列和结果预览即可。不要用 Vercel 预览验证真实 Key、Electron IPC、VIAPI 或服务器队列；这些应在 Electron 或自建服务器环境验收。
