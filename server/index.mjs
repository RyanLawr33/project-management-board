import http from 'http'
import fs from 'fs'
import path from 'path'
import { createStorageHandlers, EXT_TO_MIME } from './storage.mjs'

const ROOT_DIR = process.cwd()
const DIST_DIR = path.join(ROOT_DIR, 'dist')
const PORT = Number(process.env.PORT || 5173)
const HOST = process.env.HOST || '0.0.0.0'

const storage = createStorageHandlers({ rootDir: ROOT_DIR })

function serveStaticFromDist(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405
    res.end()
    return
  }

  if (!fs.existsSync(DIST_DIR)) {
    res.statusCode = 503
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.end('未找到 dist/ 构建产物，请先运行 npm run build')
    return
  }

  const rawPath = decodeURIComponent((req.url || '/').split('?')[0])
  const safeRel = path.normalize(rawPath).replace(/^(\.\.[/\\])+/, '')
  let filePath = path.join(DIST_DIR, safeRel === '/' || safeRel === '\\' ? 'index.html' : safeRel)

  // SPA 路由回退至 dist/index.html
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    filePath = path.join(DIST_DIR, 'index.html')
  }

  const ext = path.extname(filePath).toLowerCase()
  res.statusCode = 200
  res.setHeader('Content-Type', EXT_TO_MIME[ext] || 'application/octet-stream')
  if (ext !== '.html') {
    res.setHeader('Cache-Control', 'public, max-age=604800')
  } else {
    res.setHeader('Cache-Control', 'no-cache')
  }

  if (req.method === 'HEAD') {
    res.end()
  } else {
    fs.createReadStream(filePath).pipe(res)
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const handled = await storage.handleRequest(req, res)
    if (!handled) {
      serveStaticFromDist(req, res)
    }
  } catch (err) {
    console.error('[server] 未捕获异常:', err)
    if (!res.headersSent) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ success: false, error: 'INTERNAL_SERVER_ERROR' }))
    }
  }
})

server.listen(PORT, HOST, () => {
  console.log(`[NexusBoard NexusBoard] 独立生产服务已启动: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`)
  console.log(`[NexusBoard NexusBoard] 数据目录: ${storage.paths.dataDir}`)
  console.log(`[NexusBoard NexusBoard] 图片目录: ${storage.paths.uploadDir}`)
})
