# Denim Studio

面向牛仔裤电商的 AI 生图工作站，基于 [infinite-canvas](https://github.com/basketikun/infinite-canvas) 扩展商品图生成、图像处理和批量任务。

## 技术栈

Electron、Vite、React、TypeScript、infinite-canvas、Node.js、SQLite，以及 Adapter/Gateway 分层。

同一套业务核心支持三种运行目标：Electron 桌面版、自建服务器和 Vercel 网页预览。服务器和 Docker 不是两套业务代码，Docker 只是服务器的交付方式。

## 开发

```bash
npm install --legacy-peer-deps
npm run dev
```

桌面打包、服务器部署、API 接入和架构说明见 [docs/README.md](docs/README.md)。
