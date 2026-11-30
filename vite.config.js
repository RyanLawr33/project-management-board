import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createStorageHandlers } from './server/storage.mjs'

// 复用 server/storage.mjs，确保开发模式与独立生产服务共用一套存储与并发锁逻辑
const localDataSyncPlugin = () => ({
  name: 'local-data-sync',
  configureServer(server) {
    const storage = createStorageHandlers({ rootDir: process.cwd() })
    server.middlewares.use(async (req, res, next) => {
      try {
        const handled = await storage.handleRequest(req, res)
        if (!handled) next()
      } catch (err) {
        next(err)
      }
    })
  }
})

export default defineConfig({
  plugins: [react(), localDataSyncPlugin()],
  base: './',
  server: {
    host: '0.0.0.0', // 允许公司内网其他电脑/手机访问
    port: 5173
  }
})
