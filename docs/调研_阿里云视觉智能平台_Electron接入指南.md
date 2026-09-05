# 阿里云视觉智能开放平台（VIAPI）接入参考

## 面向 Denim Studio 的 Electron 与服务器 Adapter

> 资料整理日期：2026-09-01。本文是供应商资料和候选接入方式的调研，不是当前代码的接口契约。
> 官方文档入口：<https://help.aliyun.com/zh/viapi>
>
> 当前产品实现以 `packages/core` 的任务契约、`electron/viapi.cjs` 和 `apps/server/src/providers/viapi-adapter.ts` 为准。本文中的 SDK 片段用于理解官方调用方式，不能直接复制成页面调用或通用 IPC 隧道。

---

## 0. 快速回答（先看这里）

### ① 三份文档分别是什么？有什么区别？

| 文档                                                                                           | 定位              | 面向谁        | 讲什么                                                                    |
| ---------------------------------------------------------------------------------------------- | ----------------- | ------------- | ------------------------------------------------------------------------- |
| [新手指南](https://help.aliyun.com/zh/viapi/getting-started/newbie-guide)                      | 入门/Console 操作 | 新手          | 五步上手：注册账号→实名认证→能力调试→开通能力→创建 AccessKey→启动开发     |
| [SDK 总览](https://help.aliyun.com/zh/viapi/developer-reference/the-sdk-overview)              | 服务端接入        | 后端开发者    | 用 **SDK**（Java/Python/Go/Node.js/PHP/C#）怎么调、前置条件、图片输入约定 |
| [Web 前端直调](https://help.aliyun.com/zh/viapi/developer-reference/web-front-end-direct-call) | 前端直调安全方案  | 纯前端/小程序 | 浏览器 JS 用 **STS 临时凭证 + 自算签名** 直调 API，规避 AccessKey 泄露    |

一句话：**新手指南=怎么开通，SDK 总览=服务端怎么调，Web 直调=带临时凭证的浏览器方案**。Denim Studio 当前不采用浏览器直调长期 AccessKey。

### ② Web 前端直调 vs SDK 调用的区别？

|           | SDK 调用（服务端）                                   | Web 前端直调                                       |
| --------- | ---------------------------------------------------- | -------------------------------------------------- |
| 运行位置  | 后端 / Electron 主进程（Node）                       | 浏览器 JS                                          |
| AccessKey | 放服务端，安全                                       | 必须用 **STS 临时凭证**（不能嵌长期 AK）           |
| 签名      | SDK 自动算                                           | 前端自己引 CryptoJS 算 HMAC-SHA1                   |
| 图片输入  | 公网 URL / base64 / **SDK 流式传本地文件**（免 OSS） | 必须是**上海 OSS URL**（或先经官方临时 bucket 转） |
| 优点      | 安全、省事、支持流式上传                             | 无需后端，页面直发                                 |
| 缺点      | 需服务端（Electron 主进程就是）                      | 需服务端先签发 STS；前端要算签名                   |

### ③ Denim Studio 怎么接入？（详见第 6 节）

开通能力 → 准备 AccessKey → 在主进程或服务器 Adapter 中调用 Node SDK → 通过具名 Gateway/IPC 操作给渲染进程使用。任务定义和供应商动作集中维护，不在页面复制 SDK 调用。

### ④ 用 SDK 有什么优势？

- **自动处理签名/请求/重试/错误**，不用手算 HMAC-SHA1；
- **Advance 流式接口可传本地文件、完全不碰 OSS**；
- 纯 JS、无原生依赖，能打进 Electron 的 app.asar；
- 官方支持 6 种语言，类型/示例齐全。

### ⑤ 必须开通 OSS 吗？

**单张图片同步识别不需要**（公网 URL / base64 / SDK 流式都行）；**视频类、异步任务、生产级 SLA 才建议**开通（详见第 4 节）。

### ⑥ 原理是什么？（详见第 5 节）

RPC 风格 OpenAPI：请求 `{endpoint}/?Action=xxx&Version=2019-12-30&AccessKeyId=...&Signature=...`，图片用 `ImageURL` 参数（URL/base64/流），AccessKey 做 HMAC-SHA1（V1）签名，STS 用于前端直调。

### ⑦ Electron 打包的网页能接入后本地运行吗？

**能。** Electron 主进程就是 Node.js，纯 JS 的 SDK 打进 asar 正常加载，本机联网 HTTPS 调用云端 API 即可。真正要解决的是**分发后 AK 不泄露**（asar 可被解包），详见第 7 节。

---

## 1. 一句话说明

阿里云视觉智能开放平台（VIAPI）是一套提供 14 大类、上百项视觉 AI 能力的 OpenAPI 服务，可完成 OCR 文字识别、人脸人体、图像分割、内容审核、目标检测、视频理解等能力（[新手指南](https://help.aliyun.com/zh/viapi/getting-started/newbie-guide)）。

## 2. 三种接入方式对比

| 维度         | A. SDK 调用（服务端）                                                                                                                                                        | B. Web 前端直调                                                                                                                                       | C. 纯 HTTP（签名调用）                                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **原理**     | 官方 SDK 封装签名/请求/流式上传，主进程或后端调                                                                                                                              | 浏览器 JS 拿 STS 临时凭证自己算 HMAC-SHA1 签名，直接请求 API endpoint                                                                                 | 任何语言手写签名（V1/HMAC-SHA1 或 V3），发 HTTP 请求                                                           |
| **优点**     | 支持 6 种语言（[SDK总览](https://help.aliyun.com/zh/viapi/developer-reference/the-sdk-overview)）；Advance 接口流式传本地文件、完全不碰 OSS；纯 JS 无原生模块，可进 app.asar | 无需自建后端，页面直发；官方给完整 JS 示例 + WebDemo（[Web前端直调](https://help.aliyun.com/zh/viapi/developer-reference/web-front-end-direct-call)） | 语言不受限，任何环境都能调（[SDK总览](https://help.aliyun.com/zh/viapi/developer-reference/the-sdk-overview)） |
| **缺点**     | 无统一包，按类目安装 npm 包；需要按官方 Action 准备 Client、Request、方法和 endpoint                                                                                         | 必须服务端先签发 STS；文件需上海 OSS URL；前端引 CryptoJS 算签名                                                                                      | 需自实现签名、URL 处理、Nonce 防重放、错误处理，工作量大                                                       |
| **适用场景** | 有后端/桌面主进程的常规接入                                                                                                                                                  | 纯前端、小程序、无后端轻量场景                                                                                                                        | SDK 未覆盖的语言、深度定制                                                                                     |
| **安全风险** | AK 放主进程相对安全，但打包后 app.asar 无加密可解包，分发仍有风险                                                                                                            | **最高**，必须用 STS 临时凭证，不能嵌长期 AK                                                                                                          | 同 A/B，取决于 AK 存哪                                                                                         |

**关键原文**：「推荐在服务端进行接入，在客户端直接接入 AccessKey ID 和 AccessKey Secret 有泄漏风险，可以使用 STS 授权用户调用服务。」（[Web前端直调](https://help.aliyun.com/zh/viapi/developer-reference/web-front-end-direct-call)）

## 3. 针对 Electron 项目的推荐方案

**推荐：主进程用 Node SDK，渲染进程经 IPC 调用（方案 A）。**

1. **Electron 主进程就是 Node.js**，SDK 纯 JS 无原生依赖，打进 asar 正常加载；
2. 这是**官方明确推荐的安全形态**（"推荐在服务端进行接入"）——对 Electron 而言主进程即"服务端"；
3. **渲染进程零密钥**：主进程持 AccessKey、`ipcMain.handle` 暴露接口，渲染进程 `ipcRenderer.invoke` 调用。

**不推荐 B（Web 前端直调 + STS）**：需要额外独立后端签发 STS；且官方口径存在分歧（帮助文档给出 STS 方案，但社区官方群曾称"不支持 STS 临时令牌机制"——未确认）。Electron 场景走主进程代理即可绕开。

## 4. 是否必须开通 OSS —— 分场景

**结论：不是必须，取决于输入方式与业务形态（[文件URL处理](https://help.aliyun.com/document_detail/155645.html)）。**

| 场景                                     | 是否需要 OSS       | 说明                                                                                                  |
| ---------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------- |
| 单张图片同步识别/处理（OCR、抠图、检测） | **不需要**         | 官方对 ImageURL 是"推荐上海 OSS 链接"而非"必须"；公网 URL 直调、人脸类 base64、SDK 流式传本地文件都行 |
| 本地文件、非上海 OSS 文件                | 不需要（两种途径） | 方式一：SDK `xxxAdvanceRequest` 流式传入（不碰 OSS）；方式二：`viapi-utils` 上传到上海 OSS 换 URL     |
| 生产环境、要下载速度和 SLA               | **建议开通**       | 上海 OSS 链接被平台自动转内网下载，**不产生 OSS 流量费**                                              |
| 视频类、异步/批量任务                    | **基本必须**       | 视频输入要可访问 URL；异步/分割结果图片返回 30 分钟有效临时地址，长期保存需自行转存                   |

**注意**：base64 是官方"不推荐生产使用"的方式（不保证 SLA、并发受限）；平台不会自动写你的 OSS，结果图片要自己下载转存。

## 5. 调用原理

```
你的应用
  渲染进程 UI ──(IPC ipcRenderer.invoke)──▶ Electron主进程(持AccessKey, Node SDK)
                                              │ HTTPS
                                              ▼
                 图片输入（三选一）
   ① 公网URL / ② 上海OSS URL（平台自动转内网下载，免流量费）/ ③ base64或SDK流式上传
                                              ▼
  {endpoint}/?Action=识别能力&Version=2019-12-30&AccessKeyId=...&
  SignatureMethod=HMAC-SHA1&SignatureVersion=1.0&SignatureNonce=随机数&
  Timestamp=ISO8601&Signature=Base64(HMAC-SHA1(AKSecret+"&",StringToSign))
                                              ▼
     阿里云视觉智能服务 ── RPC + JSON/XML 响应（含 RequestId）
```

- **协议**：RPC 风格 OpenAPI，endpoint 是各能力类目子域名（如 `ocr.cn-shanghai.aliyuncs.com`）。
- **图片输入**：`ImageURL` 参数，URL 为主（不支持中文字符；PNG/JPG/JPEG/BMP/GIF/WEBP，约 3–9MB）。
- **签名**：平台示例沿用 **V1**（`HMAC-SHA1`，公共参数含 SignatureNonce/Timestamp）；阿里云整体在推 **V3**（`x-acs-*` 头 + `ACS3-HMAC-SHA256`）。
- **STS**（仅前端直调）：服务端用 RAM 用户/角色调 `AssumeRole`（不能用主账号）换临时凭证，有效期最小 900s/默认 3600s。

## 6. 分步接入步骤

### 步骤 1：开通服务（[新手指南](https://help.aliyun.com/zh/viapi/getting-started/newbie-guide)）

1. 注册阿里云账号 + **实名认证**（人脸人体类目仅限企业认证用户）；
2. 能力广场选能力（如「文字识别→身份证识别」）进体验中心**调试**；
3. **开通能力**：选地域（华东2上海/华南1深圳），勾协议，立即开通。开通免费，1~5 分钟生效；「开通一个类目的 AI 能力即可调用该类目所有 AI 能力」。

### 步骤 2：创建 AccessKey

个人中心 → AccessKey 管理。建议用 **RAM 子账号**并授 `AliyunVIAPIFullAccess`（生产建议更细粒度策略）。

### 步骤 3：安装 SDK（按 AI 类目分 npm 包）

```bash
npm install @alicloud/ocr20191230        # 文字识别（OCR）
npm install @alicloud/facebody20191230   # 人脸人体
npm install @alicloud/imageseg20191230   # 分割抠图
npm install @alicloud/viapi20230117      # 异步任务管理（视频/长任务）
# ... 其余类目见 SDK 总览
```

最低 Node 8.x。

### 步骤 4：Node.js 代码示例

```js
const OcrClient = require("@alicloud/ocr20191230").default;
const { Config } = require("@alicloud/openapi-client");
const config = new Config({
    accessKeyId: process.env.ALIBABA_CLOUD_ACCESS_KEY_ID,
    accessKeySecret: process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET,
});
config.endpoint = "ocr.cn-shanghai.aliyuncs.com";
const client = new OcrClient(config);

// 标准调用：URL 入参
const request = new OcrClient.RecognizeBankCardRequest({ imageURL: "https://.../bankCard.jpg" });
const resp = await client.recognizeBankCardWithOptions(request, new OcrClient.RuntimeOptions());

// 本地文件流式传入（Advance 接口，不碰 OSS）
const fs = require("fs");
const req2 = new OcrClient.RecognizeBankCardAdvanceRequest();
req2.imageURLObject = fs.createReadStream("/tmp/bankCard.png");
const resp2 = await client.recognizeBankCardAdvance(req2, new OcrClient.RuntimeOptions());
```

> 这是官方 SDK 的调用组成，不是本项目的维护方式。项目通过 VIAPI action 注册表集中保存包、Client、Request、方法和 endpoint；新增能力应扩展 Adapter/注册表并补充契约测试，不要在多个页面同步修改。

### 步骤 5：Electron 集成要点（官方调用形态示意）

**主进程（main.js）：**

```js
const { ipcMain } = require("electron");
ipcMain.handle("ocr:recognize", async (event, args) => {
    const OcrClient = require("@alicloud/ocr20191230").default;
    const { Config } = require("@alicloud/openapi-client");
    const config = new Config({
        accessKeyId: process.env.ALIBABA_CLOUD_ACCESS_KEY_ID,
        accessKeySecret: process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET,
    });
    config.endpoint = "ocr.cn-shanghai.aliyuncs.com";
    const client = new OcrClient(config);
    const request = new OcrClient.RecognizeBankCardAdvanceRequest();
    request.imageURLObject = require("fs").createReadStream(args.filePath);
    const resp = await client.recognizeBankCardAdvance(request, {});
    return resp.body.data;
});
```

**渲染进程：**

```js
const result = await window.electronAPI.invoke("ocr:recognize", { filePath: "C:/tmp/card.png" });
```

（以上 `invoke` 只是官方形态示意。当前项目使用具名操作和类型化 payload，不开放任意频道、URL 或请求头；请以 `electron/preload.cjs` 和 `electron/main.cjs` 为准。）

**长任务/视频**：配 `@alicloud/viapi20230117` 提交任务后轮询 `GetAsyncJobResult`。

### 步骤 6：如何从"功能"定位到具体能力与方法

**三步定位法**（以"给商品图抠底"为例）：

1. **描述功能 → 搜能力**：进能力广场 <https://vision.aliyun.com>，左侧按 14 大类浏览（文字识别/人脸人体/分割抠图/图像生产/内容审核…），或用搜索框输入业务词（"抠图""身份证""人脸"）。
2. **体验中心试效果**：点进具体能力 → 传测试图 → 看返回是否符合预期（免费）。确认后再开通。
3. **API 文档拿代码**：能力详情/API 文档给出 Action 名、endpoint、SDK 各语言示例代码，直接复制。

**记住四条对应规律**：

- **能力 = 一个 Action**：如 `SegmentCommonImage`（通用分割抠图）、`RecognizeBankCard`（银行卡识别）。
- **类目决定 npm 包**：能力归在某个类目（产品域），npm 包名 = `@alicloud/<类目><API版本>`，如 分割抠图 = `@alicloud/imageseg20191230`、文字识别 = `@alicloud/ocr20191230`。
- **方法 = Action 驼峰 + WithOptions**：`SegmentCommonImage` → `segmentCommonImageWithOptions`；`RecognizeBankCard` → `recognizeBankCardWithOptions`。
- **API 文档 URL**：`https://api.alibabacloud.com/document/<类目>/<版本>/<Action>`（如 `facebody/2019-12-30/CompareFace`）。

**常见功能对照表**：
| 你的功能 | 类目 | Action（能力） | npm 包 |
|---|---|---|---|
| 身份证识别 | 文字识别 ocr | RecognizeIDCard | @alicloud/ocr20191230 |
| 银行卡识别 | 文字识别 ocr | RecognizeBankCard | @alicloud/ocr20191230 |
| 通用文字识别 | 文字识别 ocr | RecognizeGeneral | @alicloud/ocr20191230 |
| 人体抠图 | 分割抠图 imageseg | SegmentBody | @alicloud/imageseg20191230 |
| 商品抠图/去背景 | 分割抠图 imageseg | SegmentCommonImage | @alicloud/imageseg20191230 |
| 人脸检测 | 人脸人体 facebody | DetectFace | @alicloud/facebody20191230 |
| 人脸比对 1:1 | 人脸人体 facebody | CompareFace | @alicloud/facebody20191230 |
| 活体检测 | 人脸人体 facebody | DetectLivingFace | @alicloud/facebody20191230 |
| 图片内容审核 | 内容审核 imageaudit | ScanImage | @alicloud/imageaudit20191230 |
| 商品分类 | 商品理解 goodstech | ClassifyCommodity | @alicloud/goodstech20191230 |
| 图像超分 | 图像生产 imageenhan | MakeSuperResolutionImage | @alicloud/imageenhan20190930 |
| 通用图像打标 | 图像识别 imagerecog | TaggingImage | @alicloud/imagerecog20190930 |

> 具体 Action 名以能力广场/API 文档为准（上表为官方常见能力）。在 Denim Studio 中，新增能力应先更新共享任务定义/Adapter 的单一注册位置，再由桌面和服务器复用，不能按页面逐处复制。

**三个省力工具**：

- **能力广场**（vision.aliyun.com）：按类目浏览 + 关键词搜索。
- **体验中心**（vision.aliyun.com/experience）：免费传图试效果。
- **OpenAPI Explorer / API 文档**：在线调试 + 一键生成各语言代码。
- **npm 包类型定义**：装好包后看 `.d.ts`，该类目所有方法名一目了然（最直接）。

## 7. 注意事项与坑

1. **AccessKey 安全（最重要）**：长期 AK 进渲染进程 = 必然泄露。打包后的 **app.asar 无加密可解包**（`npx asar extract`），分发终端用户时硬编码长期 AK 仍有泄露风险。缓解：STS 短时凭证（独立后端/云函数签发）、让用户填自己的 RAM AK + `safeStorage`、或后端代理。纯前端混淆只能提高门槛，不能根治。
2. **免费额度**：开通免费、公测期能力免费；**不保证按月固定免费次数**（官方未承诺）。
3. **网络要求**：必须联网（HTTPS 调阿里云 endpoint），离线不可用；图片 URL 不能含中文；`RequestExpired`=本地时钟偏差超 15 分钟。
4. **Electron 打包后能否本地运行**：**能**。SDK 纯 JS 打进 asar 正常加载，本机联网调云端 API 即可；要解决的是"分发后 AK 不泄露"而非"能不能跑"。
5. **常见错误码**：`InvalidAccessKeyId`/`SignatureDoesNotMatch`=签名错；`InvalidAction.NotFound`=endpoint 与类目不匹配；`ImageURL is mandatory`=没传图；`403`=AK 未激活/权限不足。
6. **STS 口径分歧（未确认）**：帮助文档给 STS 方案，社区官方群曾称"不支持 STS 临时令牌机制"，需以当前文档 + 工单为准。

## 8. 结论

**能否本地运行：能。** Electron 主进程即 Node.js，纯 JS SDK 可直接在主进程用并打进 asar，本机联网调用云端 API 即可。渲染进程经 IPC 调用、零密钥接触，正是官方"推荐在服务端接入"的形态。

**大概成本**：开通免费、公测免费；正式收费三档（按量计费 / 预付费资源包 1 年 / 预付费 QPS），抵扣顺序「预付费QPS > 单类目资源包 > 通用资源包 > 按量计费」。单张图片识别可零 OSS 成本起步；视频/异步才需自建 OSS（存自己的结果数据，成本很低）。

**一句话**：Electron 应用完全可以在本机运行并接入 VIAPI，服务器也可以使用同一套 Adapter；当前推荐“主进程/服务器 Node SDK + 具名 IPC 或 HTTP 任务接口”，单张图片同步处理零 OSS 起步，生产级/视频场景再评估上海 OSS。
