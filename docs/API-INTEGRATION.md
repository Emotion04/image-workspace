# 模型与视觉 API 接入说明

本文说明 Denim Studio 如何接入图像模型、视觉理解模型和阿里云视觉智能平台（VIAPI）。它面向开发和排错，不是供应商完整 API 手册；具体参数以供应商当前文档和代码中的 Adapter 为准。

## 先记住三条

1. 页面只描述“要做什么”，不直接拼供应商 URL、请求头或重试逻辑。
2. `ModelAdapter` 是统一接口；协议差异、模型限制、轮询、取消、错误分类和结果下载都留在 Adapter/transport 内。
3. 真实 Key 只放 Electron 主进程或服务器环境。浏览器/Vercel 预览不保存也不发送真实 Key。

## DashScope / 通义

### 当前支持的配置

设置页的 `DashScope / 通义` 渠道可以选择下列内置模型，也可以通过模型目录发现供应商新模型：

- 图像生成/编辑：`qwen-image-3.0-pro`、`qwen-image-3.0`、`wan2.7-image-pro`、`wan2.7-image`。
- 视觉理解和自动提示词：`qwen3-vl-flash`、`qwen3-vl-plus`、`qwen-vl-max`、`qwen-vl-plus`。

模型目录请求使用 DashScope 的 `/api/v1/models`，分别查询图像生成和视觉理解能力。目录信息用于补充选择列表，不能替代代码中已经确认的模型限制；未知模型仍允许通过 `providerParameters` 透传，避免新模型必须等待前端发布才能试用。

参考资料：

- [开发者指南](https://platform.qianwenai.com/docs/developer-guides)
- [图像模型选择](https://platform.qianwenai.com/docs/developer-guides/getting-started/image-models)
- [视觉理解](https://platform.qianwenai.com/docs/developer-guides/multimodal/vision)
- [文生图](https://platform.qianwenai.com/docs/developer-guides/image-generation/text-to-image)
- [图像编辑](https://platform.qianwenai.com/docs/developer-guides/image-generation/image-editing)
- [Wan 图像生成/编辑](https://platform.qianwenai.com/docs/developer-guides/image-generation/wan-image-editing)

### 调用位置

- Electron：渲染进程把已经整理好的请求意图交给 `preload.cjs`/`main.cjs` 的具名 IPC 操作；主进程从凭据库取 Key，再使用原生 HTTP transport 请求 DashScope。
- 服务器：`apps/server` 的 Provider Gateway 调用同一套任务和 Adapter 契约，Key 来自服务器环境变量。
- 浏览器/Vercel：官方域名和多数中转站不保证 CORS，预览默认返回明确的“不支持浏览器直连”诊断；需要真实模型时，部署服务器并让浏览器提交服务器任务。

HTTP 是当前 DashScope 的标准实现，SDK 不是硬依赖。这样新模型或新参数出现时，可以先通过 HTTP 透传；未来若 SDK 提供可靠的轮询/流式能力，可以新增 SDK Adapter，但必须保留 HTTP fallback，页面和批量任务无需改变。

### 图像请求和任务状态

图像生成/编辑使用 DashScope 图像接口，参考图以消息内容中的 `image` 传递，结果统一成 `ModelImage[]`。默认走同步模式；需要长时间执行时设置 `mode: "async"`，由 transport 负责：

- 提交异步任务并轮询 `/api/v1/tasks/{task_id}`；
- 响应 `SUCCEEDED`、`FAILED`、`CANCELED` 和未知状态；
- 处理超时、取消和可重试错误；
- 成功后立即下载临时图片地址，因为供应商返回的 URL 可能过期。

调用者不应自行轮询 `/tasks`，也不应在页面里判断供应商错误码。

### 视觉理解

视觉模型可以读取用户上传图片并自动草拟提示词，再交给图像模型生成。Electron 桌面路径已经复用同一 native transport；服务器首版先完成任务提交和生图/图像处理，视觉自动分析作为后续服务器任务能力接入，不在浏览器端偷偷直连供应商。

## OpenAI-compatible 与 image2

image2 中转站属于 OpenAI-compatible 渠道。工作台选择的是“协议”，不是第二个用户功能：

| 协议选项                     | 用途                                      | 请求路径                                     |
| ---------------------------- | ----------------------------------------- | -------------------------------------------- |
| `Images API`                 | 无参考图时文生图；有参考图时图像编辑      | `/v1/images/generations`、`/v1/images/edits` |
| `Responses image_generation` | 使用 Responses 的 `image_generation` tool | `/v1/responses`                              |

当前适配器会根据是否存在参考图选择 `generations` 或 `edits`；用户不需要手动判断。中转站兼容程度、模型名和可用参数仍以实际响应为准。

自由生图页和画布插件使用 `runImageGeneration` 进入共享工作流：桌面运行时选择本地 Image Adapter，服务器运行时提交 `free-generation` 任务。这样重试、结果规范化和历史保存意图不会在页面中复制。画布主项目的旧编辑链路仍保留兼容，后续迁移必须沿用这个边界。

在 Electron 中，`models.list`、`image.generate`、`image.edit` 和 `responses.image` 走 `ai:openai-request` 具名 IPC 操作。主进程同时绑定渠道、基础地址、凭据和允许的操作，不能演变成任意 URL/任意请求头的通用隧道。这样可以绕过浏览器调用中转站时常见的 CORS 错误。

## 阿里云视觉智能开放平台（VIAPI）

VIAPI 是“图像能力平台”，不是通用生图模型。用户界面把它放在“阿里”任务分类中，当前已接入：

- 服饰分割、商品分割、人体分割；
- 智能裁剪、超分辨率；
- 水印/Logo 擦除。

Electron 由主进程使用阿里云 Node SDK，并通过 IPC 调用；服务器由 `apps/server` 的 VIAPI Adapter 调用。浏览器预览不保存长期 AccessKey，也不提供 VIAPI 直调。

输入可以通过 SDK 流式传递本地图片，因此单张同步处理不强制依赖 OSS。视频、长时间异步任务和长期结果保存需要时，再评估 OSS 或其他对象存储。能力清单、Action 对照和官方入口见：

- [`调研_视觉智能开放平台_能力清单.md`](调研_视觉智能开放平台_能力清单.md)
- [`调研_阿里云视觉智能平台_Electron接入指南.md`](调研_阿里云视觉智能平台_Electron接入指南.md)
- [VIAPI 官方帮助](https://help.aliyun.com/zh/viapi)

两份调研文件记录候选能力和供应商资料；是否进入产品，以任务注册表和 Adapter 的当前代码为准。

## Key、测试和错误诊断

服务器任务失败会保存脱敏的结构化错误（供应商、HTTP 状态、错误码、Request ID、是否可重试），不会保存完整供应商 payload。取消后立即重试使用新的执行代次，旧请求返回时会被忽略；删除已完成任务只会删除没有被其他任务引用的服务器媒体。

### 保存和测试

设置页的“测试连接”是可选操作，不是保存前置条件：

- 测试会调用模型目录接口，不会因为点击测试就生成图片；
- 测试失败时保留运行环境、协议、脱敏端点、HTTP 状态、供应商错误码、Request ID 和安全的响应摘要；
- 诊断会自动复制到剪贴板，摘要中不包含 Key；
- 用户仍然可以直接保存配置，稍后再测试。

### 本地凭据命令

不要把 Key 写进仓库或 Vite 环境变量。桌面本地可以临时设置环境变量，再写入 Electron 用户数据目录的加密凭据库：

```powershell
$env:DASHSCOPE_API_KEY = "<你的 Key>"
npm run secrets:write-dashscope
Remove-Item Env:DASHSCOPE_API_KEY
```

具体保存目录由 Electron 决定，命令会打印路径。输出和凭据文件都不要提交。

### 无费用和真实测试

契约测试只使用 fake Adapter 或本地 fixture，不请求供应商：

```powershell
npm run test:contracts
npm run test:server
```

需要真实验证时再手动运行（可能消耗额度）：

```powershell
npm run models:test-dashscope:catalog       # 只测模型目录
npm run models:test-dashscope:no-image     # 不生成图片
npm run models:test-dashscope              # 包含一次图像请求
npm run models:test-dashscope:ipc          # 测试桌面 IPC + 视觉请求
npm run models:test-dashscope:ipc-contract # 只测 IPC 白名单，不请求模型
```

错误分类由 transport 统一完成。认证失败、参数错误和能力不支持不会盲目重试；限流、临时网络故障、服务端暂时错误和任务超时才会进入有限重试。

## 三个运行环境

| 环境              | 模型调用位置                     | 凭据位置                 | 目标              |
| ----------------- | -------------------------------- | ------------------------ | ----------------- |
| Vercel/浏览器预览 | 演示模式，或未来连接服务器代理   | 页面中永不保存真实 Key   | 看界面和交互      |
| Electron 桌面版   | 主进程具名 IPC                   | Electron `safeStorage`   | 个人/内部真实使用 |
| 自建服务器        | HTTP 任务接口 + Provider Gateway | 服务器环境或密钥管理服务 | 多人共享任务队列  |

三端共用任务、工作流、Adapter 和结果契约，但不共用 Electron API、浏览器存储或服务器文件路径。所谓“表现一致”，指用户任务语义、错误分类、重试规则和保存意图一致，不要求底层实现完全相同。

## 接入新供应商或新协议

1. 在 `src/services/api/` 或 `apps/server/src/providers/` 增加 transport/Adapter。
2. 将端点、请求结构、模型限制、轮询、取消、错误映射和结果规范化全部留在该模块。
3. 从 Provider Gateway 通过具名操作暴露能力，不让页面知道供应商分支。
4. 为成功、错误、重试/取消和持久化意图补充不收费的契约测试。
5. 更新 `CONTEXT.md` 与本文件的当前状态；调研资料只作为链接和候选能力，不复制实现细节。
