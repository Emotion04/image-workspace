# Denim Studio 服务器部署

## 这台服务器做什么

服务器不是另一套网页，也不是 Electron 的远程拷贝。它运行同一份 `packages/core` 中的任务定义、工作流执行器和模型能力表，并额外承担浏览器做不了的事情：保存模型 Key、排队执行任务、持久化任务记录和图片。

当前第一版是一个共享工作区：所有使用同一个部署地址的人共享服务器任务历史和生成结果。浏览器里的“我的资产”和提示词收藏仍是各自浏览器本地数据，后续需要账号隔离或团队资产库时再增加，不在现在虚构用户系统。

| 运行目标        | 真实模型调用             | 数据位置          |
| --------------- | ------------------------ | ----------------- |
| Electron 桌面版 | Electron 主进程 IPC      | 当前电脑          |
| 自建服务器网页  | `apps/server` 任务队列   | 服务器 `data/` 卷 |
| Vercel          | 不调用真实模型，只作预览 | 浏览器演示数据    |

## 前置条件

- Node.js 22.13 或更高版本；服务器内置 SQLite 使用 Node 22 的 `node:sqlite`（启动命令已统一带上 `--experimental-sqlite`）。
- 推荐 Docker。它把网页静态文件、服务器 API 和共享核心打进一个镜像，不需要服务器安装 npm、Electron 或前端开发工具。
- 模型 Key 只放在服务器的 `.env.server` 或部署平台密钥配置中，绝不提交到 GitHub、Vercel 或镜像层。

## 配置模型

从 [`.env.server.example`](../.env.server.example) 创建仅存在于服务器的 `.env.server`。DashScope、OpenAI-compatible、阿里视觉可以分别配置；只配置一个图像模型时不需要设置 `SERVER_DEFAULT_PROVIDER`。

```bash
cp .env.server.example .env.server
```

最少需要一组生图渠道：

```dotenv
DASHSCOPE_API_KEY=你的真实 Key
DASHSCOPE_IMAGE_MODEL=wan2.7-image
```

或：

```dotenv
OPENAI_COMPATIBLE_API_KEY=你的真实 Key
OPENAI_COMPATIBLE_BASE_URL=https://你的中转站
OPENAI_COMPATIBLE_IMAGE_MODEL=gpt-image-2
OPENAI_COMPATIBLE_WIRE_API=images
```

`images` 使用 `/images/generations` 与 `/images/edits`；`responses` 使用 `/responses` 的 `image_generation` tool。它们是同一工作台模型的两种协议，不是两个用户功能。阿里视觉功能只在设置了 `VIAPI_ACCESS_KEY_ID` 和 `VIAPI_ACCESS_KEY_SECRET` 后可运行。

## Docker 部署

在仓库根目录执行：

```bash
docker build -t denim-studio:latest .
docker volume create denim-studio-data
docker run -d --name denim-studio --restart unless-stopped \
  --env-file .env.server \
  --mount source=denim-studio-data,target=/app/data \
  -p 3001:3001 denim-studio:latest
```

先确认服务：

```bash
curl http://127.0.0.1:3001/api/health
```

返回 `ok: true` 即表示服务器、SQLite、队列入口正常。此检查不调用模型，也不收费。

`/app/data` 是持久化边界，包含 `denim-studio.sqlite` 与 `media/`。升级镜像、重建容器时必须保留这个 Docker volume；不要把它放进 Git 仓库。

## 绑定域名

用 Nginx 或 Caddy 把 HTTPS 域名反向代理到 `127.0.0.1:3001`。以 Nginx 为例：

```nginx
server {
    listen 443 ssl http2;
    server_name denim.example.com;

    client_max_body_size 48m;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

浏览器网页和 `/api` 由同一个域名提供，因此模型请求不会遇到 CORS，也不会把 Key 发到浏览器。服务器会覆盖网页的 `/config.js`，自动打开 `server` 执行模式；同一个 Vite 构建部署到 Vercel 时仍是 `preview` 模式。

## 本机开发验证

先做一次构建，再启动服务器：

```powershell
npm ci --legacy-peer-deps
Copy-Item .env.server.example .env.server
# 在 .env.server 中填写一个测试渠道的 Key；该文件已被 gitignore 忽略。
npm run server:prepare
npm run server:start
```

打开 `http://localhost:3001/api/health`，再打开 `http://localhost:3001`。网页顶部会显示“服务器队列生成”；真实任务会提交给服务器，而不是由浏览器直连模型。

开发中的无费用验证：

```powershell
npm run typecheck
npm run test:contracts
npm run test:server
```

`test:server` 用 fake Adapter 测试“提交、排队、SQLite、图片保存、查询、媒体访问”全过程，不会请求任何外部模型。真实 Key 测试只在手动 smoke check 时进行。

## 升级与回滚

每次完整功能修改后，GitHub Actions 负责 Windows/macOS 构建；服务器镜像只在准备部署服务器功能时构建。推荐流程：

1. 本地运行类型检查和无费用测试。
2. 推送到 GitHub，确认 CI 通过。
3. 在服务器拉取指定 commit 或镜像版本，重新构建镜像。
4. 复用原来的 `denim-studio-data` volume 重建容器。
5. 检查 `/api/health` 和一次手动真实任务。

任务表不会自动把“运行中”的模型调用当作可恢复任务。服务器意外重启时，运行中的任务会标记为失败并可在接口上重试，避免不确定地重复收费。队列中的未开始任务会在启动后恢复。
