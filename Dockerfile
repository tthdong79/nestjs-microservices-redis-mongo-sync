# syntax=docker/dockerfile:1

FROM node:20-alpine AS base
WORKDIR /app

# 1) Cài deps dev để build
FROM base AS deps
COPY package*.json ./
RUN npm ci

# 2) Build TypeScript -> dist
FROM deps AS build
COPY nest-cli.json tsconfig*.json ./
COPY apps ./apps
COPY modules ./modules
RUN npm run build   

# 3) Ảnh runtime API (chỉ cần node + dist)
FROM base AS api
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
CMD ["node","dist/apps/api/src/main.js"]  # ✅ Sửa loại bỏ /src/

# 4) Ảnh runtime WORKER
FROM base AS worker
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
CMD ["node","dist/apps/worker/src/main.js"]  # ✅ Sửa loại bỏ /src/