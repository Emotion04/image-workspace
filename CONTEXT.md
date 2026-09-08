# Denim Studio 项目上下文

本文件记录项目中不应反复询问用户的长期事实、术语和架构决策。它是产品与工程上下文，不是用户手册；具体工程约束以 `AGENTS.md` 为准。

## 产品

- 产品名：Denim Studio，面向牛仔裤电商的 AI 生图工作站。
- 主要用户：美工、运营。
- 主要平台：淘宝、天猫、抖音、小红书。
- 使用方式：既支持单张图片单次处理，也支持多个素材、一个 SKU 或一组 SKU 的批量处理；不要把流程写死为“一次一个 SKU”。
- 首要能力：白底图、平铺图、正反面图、细节图、模特上身图、皮牌/吊牌设计、详情页素材，以及抠图、修图、改尺寸、超分、水印/Logo 擦除等电商图像处理。
- `任务` 是统一的用户界面术语。`智能体` 不作为这些固定功能的名称；旧的 `ExpertPreset` 只作为历史数据兼容别名，不再新增用户概念。

## 产品基础

- 无限画布基础来自开源项目：[infinite-canvas](https://github.com/basketikun/infinite-canvas)。它已经提供无限画布、节点移动、缩放和基础交互；不要重新实现这些基础能力。
- 画布是可选工作区。简单的单图处理可以直接从工作台开始，不要求先创建项目或 SKU。
- 工作台当前按三类任务组织：`常用功能`、`阿里`、`自由生图`。供应商是实现细节，不额外创建一套页面级分类。

## 已确认的产品决策

- 提示词库和任务是两种不同的东西：提示词是可复用的文字指令；任务是带输入策略、阶段、输出默认值和校验规则的可执行配方。
- 提示词收藏独立保存，不混入“我的资产”的文本记录。资产中的文本必须明确角色 `prompt` 或 `note`。
- 生成结果先进入独立的“历史记录”，只有用户明确点击“保存到我的资产”后才进入资产。历史支持预览、下载、再次使用、删除和清空；清理历史不得删除资产引用的媒体。
- 资产支持上传图片、生成图片、派生图片和导入内容，并支持分类、来源和血缘信息。
- 常用功能支持用户置顶/取消置顶。真正的多步骤组合工作流编辑器暂不作为当前 MVP 的前置条件。
- 演示模式与真实模型调用隔离；演示模式不得消耗 Key，也不得写入真实资产。
- 设置中配置模型渠道和 Key。个人内部使用，安全策略保持务实：真实 Key 不得硬编码、提交到仓库、放进 GitHub/Vercel、日志、fixture、截图或构建产物；不为此引入企业级威胁建模阻塞普通功能开发。

## 供应商与 API

实现细节和本地测试命令集中记录在 [`docs/API-INTEGRATION.md`](docs/API-INTEGRATION.md)；本节只记录长期决策、供应商边界和用户提供的资料入口。

### DashScope / 通义

用户指定的主要平台和资料：

- [开发者指南](https://platform.qianwenai.com/docs/developer-guides)
- [通义模型列表](https://www.qianwenai.com/models?output=image)
- [图像模型选择](https://platform.qianwenai.com/docs/developer-guides/getting-started/image-models)
- [首次 API 调用](https://platform.qianwenai.com/docs/developer-guides/getting-started/first-api-call)
- [视觉理解](https://platform.qianwenai.com/docs/developer-guides/multimodal/vision)
- [文生图](https://platform.qianwenai.com/docs/developer-guides/image-generation/text-to-image)
- [图像编辑](https://platform.qianwenai.com/docs/developer-guides/image-generation/image-editing)
- [Wan 图像编辑](https://platform.qianwenai.com/docs/developer-guides/image-generation/wan-image-editing)
- [模型目录 API](https://docs.modelstudio.console.alibabacloud.com/en/model-studio/list-models)
- [Qwen 图像编辑 API](https://platform.qianwenai.com/docs/api-reference/image-generation/qwen-image-editing)
- [Wan 图像生成/编辑 API](https://platform.qianwenai.com/docs/api-reference/image-generation/wan27-image-gen-edit/create-task)

当前决策：

- DashScope 是供应商平台；桌面端采用原生 DashScope HTTP transport，不强制依赖 Python/Node SDK。SDK 可以作为未来 Adapter，但必须保留 HTTP fallback，以便新模型和新参数无需等待 SDK 更新。
- DashScope 的模型能力集中在 `src/services/api/dashscope-capabilities.ts`；未知模型允许透传 `providerParameters`，不要在页面或批量循环里增加模型名条件。
- DashScope 图像和视觉请求在 Electron 中经 `preload.cjs`/`main.cjs` IPC 执行；主进程持有凭据，renderer 只知道是否已配置。异步任务轮询、取消、超时、错误分类和结果规范化属于 transport。
- 预置模型包括 `qwen-image-3.0-pro`、`qwen-image-3.0`、`wan2.7-image-pro`、`wan2.7-image`，视觉理解包括 `qwen3-vl-flash`、`qwen3-vl-plus`、`qwen-vl-max`、`qwen-vl-plus`。实际可用性以渠道模型目录和供应商响应为准。

### OpenAI-compatible image2 中转站

- `Images API`（`/images/generations`、`/images/edits`）和 `Responses image_generation`（`/responses`）都是图像调用协议选项，不是两个用户功能。
- 工作台模型渠道可以选择 `Images API` 或 `Responses image_generation`；配置字段为 `wireApi`。
- 用户提供的 image2 中转信息：base URL `https://yundu.lol`，模型名 `gpt-5.6-sol`，Responses 协议使用 `image_generation` tool；真实 Key 只写入本机设置，不写入本文件。
- `/images/generations` 用于文生图；`/images/edits` 用于带参考图的编辑/图生图。具体能力由中转站兼容程度决定，失败时显示供应商错误，不在页面复制协议分支。

### 阿里云视觉智能平台（VIAPI）

用户提供并允许探索的资料：

- [视觉智能开放平台](https://vision.aliyun.com)
- [VIAPI 官方帮助入口](https://help.aliyun.com/zh/viapi)
- [人体分割 API](https://help.aliyun.com/zh/viapi/developer-reference/api-q897dp)
- [SDK 总览](https://help.aliyun.com/zh/viapi/developer-reference/the-sdk-overview)
- [Web 前端直调](https://help.aliyun.com/zh/viapi/developer-reference/web-front-end-direct-call)
- 本地调研：[能力清单](docs/调研_视觉智能开放平台_能力清单.md)、[Electron 接入指南](docs/调研_阿里云视觉智能平台_Electron接入指南.md)

当前已接入或规划的电商相关能力：

- 已接入 Adapter：服饰分割、商品分割、人体分割、智能裁剪、超分辨率、水印/Logo 擦除。
- 推荐接入形态：Electron 主进程 Node SDK + IPC；浏览器预览只展示降级状态，不放长期 AccessKey。
- 当前未接入阿里云 OSS。单图同步处理优先使用 SDK 流式/本地输入；视频、异步长任务和长期结果保存再评估 OSS。
- VIAPI 是能力型平台，不能当成通用生图模型；它在用户界面作为“阿里”任务分类，模型配置应注明服务于对应内置能力。

## 架构

- Renderer 负责 React UI、画布交互、提示词组合、任务语义、预览和浏览器本地存储。
- Electron main/preload 负责原生窗口能力、文件选择、凭据、IPC 和需要授权的 provider transport。
- `src/domain/tasks/task-registry.ts` 是唯一用户任务分类；`src/domain/workflows/expert-workflow-executor.ts` 是共享工作流执行器；工作台和批量任务都必须调用它。
- `src/domain/generation/model-adapter.ts` 是 provider Adapter Interface。页面不直接调用供应商 API。
- `src/services/generation-history.ts` 是历史边界；`src/services/generation/result-persistence.ts` 只在显式保存时写入资产。
- `src/services/generation/image-api-adapter.ts` 的 `runImageGeneration` 是自由生图页和插件入口；它把本地 Adapter 与服务器任务 Adapter 统一到共享工作流。画布主项目的旧编辑链路暂时保留兼容，迁移时必须继续通过同一工作流边界，不能复制一套页面级重试逻辑。
- `src/services/api/prompts.ts` 是唯一提示词目录；提示词列表、选择弹窗和收藏 store 应复用共享 Module。
- `src/components/ui/motion/` 是统一的交互反馈层。`motionTokens` 和根级 `MotionConfig` 定义时长、缓动与降动效行为；设置、任务、历史和生图流程应复用语义化反馈组件，不在页面内重复实现动画。
- 可选主题由 `src/lib/app-theme-registry.ts` 统一注册，定义主题名称、浅深色模式、画布映射与品牌配色；`src/lib/app-theme.ts` 从该注册表生成 CSS/Tailwind 变量和 Ant Design 官方 Theme Token，不能直接修改 `node_modules` 中的组件库源码。顶栏始终保持中性黑白，主题只作用于内容区的强调色与选中态。页面不再硬编码琥珀色品牌样式；警告黄、成功绿等状态色保持独立。基础 reset 放入 CSS base 层，防止覆盖组件文字对比色。
- 模型配置状态复用共享凭据判断和 `ChannelStatus`：未配置显示灰色，配置完整显示绿点；绿点不代表已通过供应商测试。服务器实际模型由服务器环境变量配置，浏览器中的本机渠道状态不代表服务器状态。
- “本地存储”统计当前浏览器的 IndexedDB，不代表服务器磁盘。容量估算接口不可用时保留内容统计，未知占用和配额显示不可用；服务器任务和图片继续保存在服务器 SQLite 与媒体目录。
- Provider transport 保持在 `src/services/api/`；桌面端已经通过具名 Model Gateway 操作承载 OpenAI-compatible 的 `image.generate`、`image.edit`、`responses.image`、`models.list`，DashScope/VIAPI 继续使用各自的 typed transport。后续补齐 `vision.analyze` 和流式文本迁移，不能做任意 URL/Header 的通用 IPC 隧道。

## 运行环境与部署

当前先保持单仓库、单 renderer source：

- Vercel：浏览器网页预览，只执行 Vite build，不运行 Electron main，不接入模型 Key，不提供 VIAPI；真实模型调用需要部署服务器代理。
- Electron：Windows/macOS 桌面应用，加载同一 renderer build，并运行 `electron/main.cjs`/`preload.cjs`。
- Server：第一版已实现为 `apps/server`，使用 npm workspaces 中的 `packages/core` 共享任务、工作流、模型能力和 Adapter Interface。服务器自身负责 HTTP、SQLite、任务队列、本地媒体存储和 Provider Gateway；不要把 Electron imports、`window` globals 或服务器路径放进共享 core。后续只有在服务器需求继续扩大时，才拆出独立 providers/storage 包。
- 三端“表现一致”指共享任务语义、提示词/结果契约、错误分类、重试规则和持久化意图；Electron 的本地文件与 IPC、服务器的 HTTP/队列/数据库、Vercel 的演示模式允许使用不同 Implementations。服务器必须消费共享 Interface，不能复制页面逻辑。
- 服务器部署已由用户确认完成，使用共享工作区。公网访问采用前端锁定页 + 服务器签发 HttpOnly 会话 Cookie，保护任务、配置和媒体；静态前端壳与不含密钥的运行时配置可公开加载，只有 `/healthz` 和认证入口匿名。当前内部共享访问码为 `2026`，通过服务器 `.env.server` 配置；未配置或为空白则拒绝启动。HTTPS 与公网端口隔离由反向代理负责，暂不引入个人账号、角色和租户系统。
- 服务器启动自行按项目路径读取 `.env.server`，系统注入变量优先，可用 `DENIM_ENV_FILE` 指定外部文件；不依赖面板工作目录或 Node 环境文件命令行参数。Node 22 是部署/CI 基线，最低 22.13；现有 `node:sqlite` 保留，移除不再必要的实验启动参数。
- 当前根 `package.json` 同时包含 Web、Electron、VIAPI 和服务器构建依赖，Vercel 安装会偏重，但 electron-builder 的 `files` 白名单只把 `dist/**/*` 和 `electron/**/*` 放入安装包；服务器 Docker 镜像单独运行 Node 22，长期运行可使用仓库根目录的 `compose.yaml` 固定端口、环境变量和数据卷。Vercel 配置、文档和 GitHub 文件不会进入安装包。
- 未来 workspace 拆分的触发条件：服务器开始真实开发，或 Vercel 安装时间/依赖维护成本明显影响开发。不要为假设需求做一次性大迁移。

## 构建与发布

- `.github/workflows/quality.yml`：Pull Request 或手动触发，运行 typecheck、无费用 contract tests 和网页 build。
- `.github/workflows/build-desktop.yml`：推送 `main`/`master`、手动触发或推送 `v*` 标签时运行 Windows x64、macOS Intel、macOS arm64 矩阵；普通分支构建只上传测试 artifact，只有 `v*` 标签创建正式 GitHub Release。
- 日常完整修改完成后直接 push，桌面包交给 GitHub Actions 编译；本地 Electron 打包是可选的调试手段，不是日常门槛。
- 正式发布：更新版本号和变更记录，push 完整修改，然后 `git tag v0.2.0`、`git push origin v0.2.0`。
- 不把真实模型调用放进 CI。`npm run test:contracts` 使用本地 fake/fixture，无 provider 费用；真实 DashScope/image2 smoke test 是手动检查，可能消耗额度。

## 工程约束执行

- Prettier 负责代码排版和语法呈现的一致性，不替代 TypeScript 类型检查、契约测试、运行时集成测试或跨平台打包检查。
- 仓库保留既有格式基线，不在功能提交中执行全仓 `npm run format`。新增或修改的源码由 `npm run format:check:changed` 和 GitHub Actions 检查；未来如需一次性统一旧文件格式，单独提交基线变更。
- 服务器功能已经按 runtime-neutral Gateway/Adapter Interface、服务器实现和 fixture-backed integration tests 落地；后续不能把服务器当成 Electron 的远程副本，只能继续复用 shared core contract。
- 服务器队列使用 `executionId` 防止取消后立即重试时的旧执行结果覆盖新执行；任务错误以脱敏结构保存（供应商、状态、错误码、Request ID、可重试性），媒体删除会保护仍被其他任务引用的文件。提交或结果持久化失败时会清理本次临时媒体，避免孤儿文件。

## 当前下一步

目标服务器已部署，先按 [`docs/SERVER-DEPLOYMENT.md`](docs/SERVER-DEPLOYMENT.md) 完成共享访问保护升级及线上验收。Docker 可在独立测试数据目录/数据卷中验证，不让两个队列进程同时操作同一份 SQLite 数据；GitHub Actions 持续完成三平台桌面基线构建。后续功能先写共享 core 和服务器契约，再接入 Electron/浏览器 UI，不进行一次性大爆炸迁移。

## 统一术语

| 概念                     | 统一术语              | 说明                                 |
| ------------------------ | --------------------- | ------------------------------------ |
| 面向用户的可复用操作     | 任务                  | 包含常用、阿里和自由生图             |
| 可复用的文字指令         | 提示词 / prompt       | 收藏独立于资产保存                   |
| 用户明确保存前的生成结果 | 历史记录              | 先在本地保存，清理时保护资产引用     |
| 持久保存的媒体和内容     | 我的资产              | 通过保存、导入或上传进入             |
| 供应商实现               | Adapter               | 隐藏在 ModelAdapter/Gateway 接口之后 |
| 桌面端原生执行           | Electron 主进程 + IPC | Renderer 保持浏览器兼容              |
