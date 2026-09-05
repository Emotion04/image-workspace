# 服务器部署与排错

本文用于把 Denim Studio 部署到一台服务器，让同事通过浏览器访问。服务器运行 `apps/server`，浏览器只提交任务；真正的模型请求、Key、队列和图片保存都在服务器完成。

## 先理解当前版本

- 服务器和 Electron 不是两套业务代码：任务、工作流和模型 Adapter 来自共享核心。
- 当前是一个共享工作区：所有访问同一个地址的人共享服务器任务和生成媒体；浏览器本地的提示词收藏和“我的资产”仍保存在各自浏览器。
- 当前使用 SQLite + 本地 `data/` 目录，不需要数据库服务器或 OSS。
- 当前是单进程队列，默认同时执行 2 个任务；服务器重启后，排队中的任务会恢复，已经运行的任务会标记失败并可手动重试。

## 选择部署方式

| 方式          | 适合什么时候               | 优点                 | 代价                                 |
| ------------- | -------------------------- | -------------------- | ------------------------------------ |
| Node 直接运行 | 第一次上线、排错和验证模型 | 日志直接、改配置快   | 需要自己管理 Node 版本和进程         |
| Docker        | 验证稳定后长期运行         | 环境固定、升级可重复 | 初次需要理解镜像、容器、端口和数据卷 |

两种方式使用同一个 `apps/server`，不是两套实现。建议先用 Node 验证目标服务器，再在同一台机器上用 Docker 并行验收；Docker 通过后再把域名切过去。若服务器团队已经熟悉 Docker，也可以直接从 Docker 开始。

## 前置条件

### 直接运行 Node

- Node.js 22.13 或更高版本；
- Git、npm；
- 能让外部访问服务器端口，或使用 Nginx/Caddy 反向代理；
- 至少配置一个图像模型渠道。

### Docker

只需要 Docker Engine/桌面版和一个保存数据的 Docker volume；不需要在宿主机安装 Electron、Vite 或前端开发工具。

## 获取代码和配置

在服务器上：

```bash
git clone <你的仓库地址> denim-studio
cd denim-studio
cp .env.server.example .env.server
```

编辑 `.env.server`。它只存在于服务器，已被 Git 忽略；不要把真实 Key 写入仓库、镜像、日志、截图或 GitHub Actions。

### DashScope / 通义

```dotenv
DASHSCOPE_API_KEY=你的真实Key
DASHSCOPE_IMAGE_MODEL=wan2.7-image
```

### OpenAI-compatible 中转站

```dotenv
OPENAI_COMPATIBLE_API_KEY=你的真实Key
OPENAI_COMPATIBLE_BASE_URL=https://你的中转站地址
OPENAI_COMPATIBLE_IMAGE_MODEL=gpt-image-2
OPENAI_COMPATIBLE_WIRE_API=images
```

`images` 会根据是否有参考图使用 `/images/generations` 或 `/images/edits`；`responses` 使用 `/responses` 的 `image_generation` tool。两者是同一工作台的协议选择。

### 阿里云视觉智能平台（可选）

```dotenv
VIAPI_REGION_ID=cn-shanghai
VIAPI_ACCESS_KEY_ID=你的AccessKey ID
VIAPI_ACCESS_KEY_SECRET=你的AccessKey Secret
```

VIAPI 只用于服饰/商品/人体分割、智能裁剪、超分辨率和去水印等能力，不是通用生图模型。当前服务器没有 OSS 要求，单图同步处理先使用 SDK 流式输入。

## 方式一：Node 直接运行（推荐首次验证）

```bash
npm ci --legacy-peer-deps
npm run server:prepare
npm run server:start
```

启动命令会读取 `.env.server`，服务监听 `0.0.0.0:3001`。开发或排错时保持终端打开，日志最容易查看。生产环境可使用 systemd、PM2 或服务器面板保持进程运行，但这些属于服务器运维层，不改变项目代码。

先做不收费的健康检查：

```bash
curl http://127.0.0.1:3001/api/health
```

看到 `"ok":true` 表示 HTTP、SQLite、队列入口和静态文件服务已启动；它不会调用模型，也不会产生费用。然后访问 `http://服务器地址:3001`，提交一张测试图，检查任务状态和结果下载。

## 方式二：Docker

在仓库根目录构建镜像：

```bash
docker build -t denim-studio:latest .
docker volume create denim-studio-data
```

启动容器：

```bash
docker run -d --name denim-studio --restart unless-stopped \
  --env-file .env.server \
  --mount source=denim-studio-data,target=/app/data \
  -p 3001:3001 \
  denim-studio:latest
```

检查状态和日志：

```bash
curl http://127.0.0.1:3001/api/health
docker ps
docker logs --tail 200 denim-studio
```

`/app/data` 是必须保留的数据边界，包含 SQLite 文件和 `media/` 图片。升级镜像或删除容器时保留 `denim-studio-data`，否则历史任务和图片会丢失。不要把数据 volume 映射到仓库目录，也不要把 `.env.server` 复制进镜像层。

停止、更新和回滚：

```bash
docker stop denim-studio
docker rm denim-studio
docker build -t denim-studio:<版本> .
docker run -d --name denim-studio --restart unless-stopped \
  --env-file .env.server \
  --mount source=denim-studio-data,target=/app/data \
  -p 3001:3001 \
  denim-studio:<版本>
```

如果新镜像有问题，用上一版本镜像重新运行，数据卷不变。

## 绑定域名

推荐让 Nginx 或 Caddy 负责 HTTPS，把域名转发到 `127.0.0.1:3001`。Nginx 最小示例：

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

网页和 `/api` 通过同一个域名提供，因此浏览器不会跨域请求模型供应商，Key 也不会进入页面。服务器自动注入 `/config.js`，浏览器会使用 `server` 执行模式；同一份 Vite 构建部署到 Vercel 时仍然是预览模式。

## 常见排错顺序

### 健康检查失败

1. 查看 Node 终端或 `docker logs`；
2. 确认端口没有被占用：`netstat -ano | findstr 3001`（Windows）或 `ss -ltnp | grep 3001`（Linux）；
3. 确认服务器实际使用 Node 22.13+；
4. 确认 `npm run server:prepare` 已生成 `dist` 和 `apps/server/dist`；
5. 确认 Docker 启动时端口映射和 `.env.server` 路径正确。

### 页面能打开但任务无法完成

1. 先看 `/api/health` 的 provider 状态；
2. 检查 Key、模型名和中转站基础地址，不要在地址后重复 `/v1`；
3. 从服务器本机测试外网 HTTPS，而不是只在自己电脑的浏览器测试；
4. 查看任务详情中的错误、Request ID 和重试状态；
5. 确认没有把浏览器 Vercel 预览地址当成服务器地址。

### 任务完成但图片打不开

检查 `/app/data`（Docker）或 `DENIM_DATA_DIR`（Node）是否可写，且媒体 URL 使用当前服务器域名。模型临时 URL 会过期，服务器成功后会立即下载到本地媒体目录。

### Docker 与 Node 结果不同

先比较四项：Node 版本、环境变量、端口映射、数据目录挂载。业务代码相同，差异通常来自容器没有读取 `.env.server`，或没有挂载 `/app/data`。用同一张图片和同一个任务请求做对照，不要一边改代码一边比较。

## 本机无费用验证

```powershell
npm run typecheck
npm run test:contracts
npm run test:server
```

`test:server` 使用 fake Adapter 验证提交、排队、SQLite、图片保存、查询和媒体访问，不请求任何外部模型。真实生图只在服务器上线后的手动 smoke test 中进行，可能消耗额度。

## 更新建议

1. 完成功能并通过 GitHub Actions 的类型检查、契约测试和网页/桌面构建。
2. 在服务器保留当前运行版本和数据卷备份。
3. 拉取指定 commit，重新运行 `server:prepare`，或构建一个带版本号的 Docker 镜像。
4. 先用 `/api/health` 和一张测试图验收，再让同事使用。
5. 出问题时回到上一版本代码/镜像；不要删除数据目录来“修复”问题。

服务器目前不需要多进程 Worker、独立数据库服务器或对象存储。只有并发量、任务时长、跨设备资产或可靠性需求真实增长时，才增加这些组件。
