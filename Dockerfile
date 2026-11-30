# NexusBoard NexusBoard 轻量单容器部署镜像（支持任意云服务器 / Docker 平台）
FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV PORT=5173
ENV HOST=0.0.0.0
EXPOSE 5173

# 建议部署时挂载持久卷：
# -v ./data:/app/data -v ./uploads:/app/public/uploads -e DATA_DIR=/app/data
CMD ["npm", "run", "start"]
