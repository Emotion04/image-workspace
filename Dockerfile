# The server image is intentionally separate from Electron packaging. It builds
# the shared Vite renderer once, then serves it with the Node task API.
FROM node:22-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/package.json
COPY packages/core/package.json packages/core/package.json
RUN npm ci --legacy-peer-deps

COPY . .
RUN npm run server:prepare && npm prune --omit=dev --legacy-peer-deps

FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=0.0.0.0
ENV DENIM_DATA_DIR=/app/data

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/apps/server ./apps/server
COPY --from=build /app/packages/core ./packages/core

VOLUME ["/app/data"]
EXPOSE 3001

CMD ["node", "--experimental-sqlite", "--env-file-if-exists=.env.server", "apps/server/dist/index.js"]
