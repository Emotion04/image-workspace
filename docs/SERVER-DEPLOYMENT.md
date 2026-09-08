# 服务器部署与排错

本文用于把 Denim Studio 部署到一台服务器，让同事通过浏览器访问。服务器运行 `apps/server`，浏览器只提交任务；真正的模型请求、Key、队列和图片保存都在服务器完成。

## 先理解当前版本

- 服务器和 Electron 不是两套业务代码：任务、工作流和模型 Adapter 来自共享核心。
- 当前是一个共享工作区：所有访问同一个地址的人共享服务器任务和生成媒体；浏览器本地的提示词收藏和“我的资产”仍保存在各自浏览器。
- 当前使用 SQLite + 本地 `data/` 目录，不需要数据库服务器或 OSS。
- 当前是单进程队列，默认同时执行 2 个任务；服务器重启后，排队中的任务会恢复，已经运行的任务会标记失败并可手动重试。
- 服务器内置共享账号访问保护（HTTP Basic Auth）：同事首次打开网页输入账号和密码，浏览器在后续请求中自动携带。网页、配置、任务、图片和详细健康状态都受保护，只有 `/healthz` 公开返回 `{"ok":true}`。没有个人账号、角色或独立工作区。
- 公网必须通过 HTTPS 域名访问；`3001` 只供本机反向代理使用。未配置访问密码时程序拒绝启动。模型 Key 只保留在服务器，共享访问密码与模型 Key 是不同的东西。

## 选择部署方式

| 方式           | 适合什么时候               | 优点                         | 代价                                 |
| -------------- | -------------------------- | ---------------------------- | ------------------------------------ |
| Node 直接运行  | 第一次上线、排错和验证模型 | 日志直接、改配置快           | 需要自己管理 Node 版本和进程         |
| Docker Compose | 验证稳定后长期运行         | 环境固定、命令少、升级可重复 | 初次需要理解镜像、容器、端口和数据卷 |

两种方式使用同一个 `apps/server`，不是两套实现。建议先用 Node 验证目标服务器，再在同一台机器上用 Docker Compose 并行验收；Compose 通过后再把域名切过去。若服务器团队已经熟悉 Docker，也可以直接从 Compose 开始。

## 前置条件

### 直接运行 Node

- 最低 Node.js 22.13；部署与 CI 以 `.nvmrc` 中的 Node 22 系列为基线，使用该系列维护版本。现有服务器的 22.23.2 可以继续使用；不需要为了本次修复切换大版本；
- Git、npm；
- 能让外部访问服务器端口，或使用 Nginx/Caddy 反向代理；
- 至少配置一个图像模型渠道。

### Docker Compose

只需要 Docker Engine/Compose 和一个保存数据的 Docker volume；不需要在宿主机安装 Electron、Vite 或前端开发工具。

## 获取代码和配置

在服务器上：

```bash
git clone <你的仓库地址> denim-studio
cd denim-studio
cp .env.server.example .env.server
```

编辑 `.env.server`。它只存在于服务器，已被 Git 忽略；不要把真实 Key 写入仓库、镜像、日志、截图或 GitHub Actions。

### 共享访问账号（必填）

```dotenv
DENIM_ACCESS_USERNAME=studio
DENIM_ACCESS_PASSWORD=2026
DENIM_ALLOW_UNAUTHENTICATED=false
```

当前共享工作区使用简单访问码 `2026`，直接写入服务器 `.env.server` 即可。Linux 下可用 `chmod 600 .env.server` 限制文件读取，运行服务的账号必须仍有读取权限。

浏览器会弹出自己的账号密码框，不需要同事填写模型 Key。修改密码后重启服务，旧密码立即失效，需要重新认证；Basic Auth 的记忆/退出行为由浏览器管理，没有单独的退出按钮。它适合当前共享工作区；需要单人撤销访问或个人资产隔离时再引入个人账号。

认证弹窗的文字由浏览器绘制，不能像普通网页一样自定义；服务器会把认证域名设为 `Denim Studio - Hint: 2016 + 10 = ?`，主流浏览器会将它显示在弹窗内作为访问码提示。

`DENIM_ALLOW_UNAUTHENTICATED=true` 仅用于已有访问保护的内网开发，公网不得启用。密码缺失或仅由空白字符组成时会直接给出配置错误，不会悄悄开放接口。

### 配置文件如何加载

启动程序自动从项目根目录读取 `.env.server`，不依赖当前工作目录或 `--env-file-if-exists`。系统、面板或 Docker 已注入的同名变量优先；如果面板保留了旧的空值或错误值，要移除或修正它，再重启进程，仅修改文件不会覆盖注入值。

可通过环境变量 `DENIM_ENV_FILE=/绝对路径/配置文件` 指定外部文件。默认文件不存在时允许完全使用系统环境变量；显式指定的文件缺失、文件不可读会报错。程序不会输出文件内容或 Key。Node 直接部署请将 `DENIM_DATA_DIR` 改成可写的持久化绝对路径，例如 `/srv/denim-data`；`/app/data` 是 Docker 内的默认目录。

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

示例配置让服务监听 `127.0.0.1:3001`，供本机反向代理访问。开发或排错时保持终端打开，日志最容易查看。生产环境可使用 systemd、PM2 或服务器面板保持进程运行。面板入口可直接设置为 `apps/server/dist/index.js`，无需额外 Node 实验参数。

先做不收费的健康检查：

```bash
curl http://127.0.0.1:3001/healthz
```

看到 `"ok":true` 只表示进程已完成初始化并响应 HTTP，不证明模型、静态构建或数据写入一定可用。访问 HTTPS 域名，输入共享账号密码后查看工作台，再手动提交一张测试图验证任务和下载。查询详细配置状态可执行 `curl --user studio https://你的域名/api/health`，curl 会提示输入密码，避免把密码写进命令历史；该接口也不收费。

## 方式二：Docker Compose（推荐长期运行）

仓库已经提供 `compose.yaml`。它固定了镜像构建、端口、环境变量、自动重启、健康检查和数据卷，不会复制任何业务代码。先确保服务器根目录有 `.env.server`，再执行：

```bash
docker compose build
docker compose up -d
```

检查状态和日志：

```bash
curl http://127.0.0.1:3001/healthz
docker compose ps
docker compose logs --tail 200 denim-studio
```

看到容器状态为 `healthy` 且健康接口返回 `"ok":true` 后，再访问 HTTPS 域名。Compose 自动创建 `denim-studio-data` 数据卷，实际名称通常带 Compose 项目前缀。容器内部监听 `0.0.0.0`，宿主机端口只绑定 `127.0.0.1`；这是同机 Nginx/Caddy 的默认配置。

更新和回滚：

```bash
git pull
docker compose build
docker compose up -d
```

回滚时切换到上一版本代码或镜像，再执行 `docker compose build && docker compose up -d`。不要删除 Compose volume。

临时停止服务可以执行 `docker compose down`；不要加 `-v`，因为 `-v` 会删除任务数据库和历史图片所在的数据卷。

`/app/data` 是必须保留的数据边界，包含 SQLite 文件和 `media/` 图片。不要把数据 volume 映射到仓库目录，也不要把 `.env.server` 复制进镜像层。

### 不使用 Compose 时的等价命令

如果服务器没有 Compose，也可以直接运行 Docker；这只是备用启动方式：

```bash
docker build -t denim-studio:<版本> .
docker volume create denim-studio-data
docker run -d --name denim-studio --restart unless-stopped \
  --env-file .env.server \
  --mount source=denim-studio-data,target=/app/data \
  -e HOST=0.0.0.0 \
  -p 127.0.0.1:3001:3001 \
  denim-studio:<版本>
```

直接运行 Docker 时，仍然必须保留同一个数据卷和 `.env.server`。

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
        proxy_set_header Authorization $http_authorization;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

网页和 `/api` 通过同一个域名提供，因此浏览器不会跨域请求模型供应商。服务器自动注入不含 Key 的 `/config.js`，浏览器使用 `server` 执行模式；同一份 Vite 构建部署到 Vercel 时仍然是预览模式。反向代理必须保留 Host 和 Authorization；HTTPS 证书沿用服务器已有配置。

Nginx 应把整个站点转发给应用，不要把仓库根目录作为静态网站根目录，否则可能绕过保护或暴露配置文件。`DENIM_STATIC_DIR` 只能指向前端 `dist`。同时在防火墙关闭公网 `3001`，不要只保护首页而漏掉 `/api` 和 `/api/media`。

### 已公网部署的旧版如何升级

1. 更新前先由服务器管理员开启 Nginx Basic Auth，覆盖整个域名，或临时限制为内网可访问。仅隐藏网址或禁止搜索引擎收录不能保护付费接口。
2. 保留现有数据和 `.env.server`，补入共享账号和访问码 `2026`，确认 `DENIM_ALLOW_UNAUTHENTICATED=false`。Node 部署设置 `HOST=127.0.0.1`。
3. 拉取代码，执行 `npm ci --legacy-peer-deps`、`npm run server:prepare`，再通过原来的面板/进程管理器重启；不要同时启动第二个队列实例。Compose 则重新构建并启动。
4. 无密码访问域名首页、`/api/tasks` 和任意 `/api/media/...` 必须返回 401；`/healthz` 返回 200；携带账号密码后 `/api/health` 返回 200。验证后再手动测一张生成图。
5. 内置保护验收通过后，可移除临时 Nginx Basic Auth，避免两层认证使用不同密码导致无法登录；保留 HTTPS 和本机端口绑定。

普通爬虫不会从应用的配置接口读到模型 Key，但旧版公开付费接口允许它在不知道 Key 的情况下消耗额度。是否曾泄露文件还取决于线上 Nginx 配置和过去的部署产物，本地代码检查不能代替线上检查。可查看供应商用量；仅在发现泄露或异常调用时更换相关 Key。

## 常见排错顺序

### 健康检查失败

1. 查看 Node 终端或 `docker logs`；
2. 确认端口没有被占用：`netstat -ano | findstr 3001`（Windows）或 `ss -ltnp | grep 3001`（Linux）；
3. 确认服务器实际使用 Node 22.13+，优先使用当前 Node 22 维护版本；
4. 确认 `npm run server:prepare` 已生成 `dist` 和 `apps/server/dist`；
5. 确认 Docker 启动时端口映射和 `.env.server` 路径正确。

### 页面能打开但任务无法完成

1. 登录后看 `/api/health` 的 provider 状态；
2. 检查 Key、模型名和中转站基础地址，不要在地址后重复 `/v1`；
3. 从服务器本机测试外网 HTTPS，而不是只在自己电脑的浏览器测试；
4. 查看任务详情中的错误、Request ID 和重试状态；
5. 确认没有把浏览器 Vercel 预览地址当成服务器地址。

### 页面没有提示访问密码

`npm run dev` 的 `3000` 端口只运行网页开发服务，不经过 `apps/server` 的访问保护；Electron 和 Vercel 演示同样不经过它。只有更新后的 `npm run server:start` 服务会要求认证。浏览器已记住 Basic Auth 凭据时也不会重复弹窗，可用无痕窗口或不带凭据的 curl 验证首页应返回 401。线上旧版、直接由 Nginx 提供的静态首页，以及显式开启 `DENIM_ALLOW_UNAUTHENTICATED` 都需分别检查。

只限本机、VPN 或受控内网访问时，可以显式关闭内置认证；不知道网址不等于不能从公网访问。以后如改为“访问码 + 记住设备”，应由服务器签发和验证有期限的会话，不能仅靠浏览器里的“已经解锁”标记；该交互目前尚未实现。

### 本地存储无法估算容量

配置页面的本地存储指当前浏览器的 IndexedDB，服务器自己的任务数据库与图片文件仍保存在 `DENIM_DATA_DIR`。`navigator.storage` 在非安全上下文或部分浏览器环境下不可用；普通 HTTP 的服务器 IP 地址可能出现这一情况，而 localhost 可被浏览器视为安全上下文。现在页面会继续统计可读内容，把无法获取的配额显示为不可用；优先通过 HTTPS 域名访问。

### 任务完成但图片打不开

检查 `/app/data`（Docker）或 `DENIM_DATA_DIR`（Node）是否可写，且媒体 URL 使用当前服务器域名。模型临时 URL 会过期，服务器成功后会立即下载到本地媒体目录。

### Docker 与 Node 结果不同

先比较四项：Node 版本、环境变量、端口映射、数据目录挂载。业务代码相同，差异通常来自容器没有读取 `.env.server`，或没有挂载 `/app/data`。用同一张图片和同一个任务请求做对照，不要一边改代码一边比较。

### SQLite 警告和锁文件变化

当前已经使用 Node 内置 `node:sqlite`。Node 22.13 起不再需要 `--experimental-sqlite`，启动命令已移除该参数；部分版本仍会显示实验性警告，它不等于启动失败。暂不迁移 `better-sqlite3`，避免新增原生模块安装和编译依赖。[Node 22.13 发布说明](https://nodejs.org/en/blog/release/v22.13.0)

日常依赖安装用 `npm ci --legacy-peer-deps`。部署目录通常无需再执行 `prune`；确需只保留生产依赖时，构建完成后执行 `npm prune --omit=dev --legacy-peer-deps --package-lock=false`，Docker 构建已采用此命令。不要把部署工具归一化造成的锁文件差异混入功能提交。裁剪后再次构建前需重新 `npm ci` 安装开发工具。

## 本机无费用验证

```powershell
npm run typecheck
npm run test:contracts
npm run test:server
```

`test:server` 使用 fake Adapter 验证提交、排队、SQLite、图片保存、查询和媒体访问，同时验证访问保护、跨站请求拒绝、配置文件加载和变量优先级，不请求任何外部模型。真实生图只在服务器上线后的手动 smoke test 中进行，可能消耗额度。

## 更新建议

1. 完成功能并通过 GitHub Actions 的类型检查、契约测试和网页/桌面构建。
2. 在服务器保留当前运行版本和数据卷备份。
3. 拉取指定 commit，重新运行 `server:prepare`，或构建一个带版本号的 Docker 镜像。
4. 先用 `/api/health` 和一张测试图验收，再让同事使用。
5. 出问题时回到上一版本代码/镜像；不要删除数据目录来“修复”问题。

服务器目前不需要多进程 Worker、独立数据库服务器或对象存储。只有并发量、任务时长、跨设备资产或可靠性需求真实增长时，才增加这些组件。

# 服务器数据与访问边界

服务器的访问密码由入口在每次请求时校验。浏览器通常会在首次通过认证后自动复用凭据，所以同事不需要反复输入；校验只是一次本地字符串比较，相比图片生成请求几乎没有可感知的开销。它保护网页、任务 API、配置脚本和媒体文件，避免知道 URL 的人直接调用你的模型 Key。

服务器模式下，以下内容属于共享工作区，并保存在服务器的 `DENIM_DATA_DIR`（默认 `data/`）中：

- 服务器 `.env.server` 中的模型配置和 Key；
- 任务队列、任务状态和历史记录；
- 服务器生成的媒体文件（`media/`）。

当前“我的资产”和“提示词收藏”仍是浏览器端 IndexedDB/localStorage 数据，每位同事的浏览器各自独立，不会自动汇总到服务器。生成结果先进入服务器历史；点击“保存到我的资产”后才进入当前浏览器的资产集合。若以后需要团队共用资产库，再新增服务端资产接口和权限边界，不要把浏览器存储直接当作共享数据库。
