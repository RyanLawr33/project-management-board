import fs from 'fs'
import path from 'path'
import crypto from 'crypto'

const MAX_BACKUPS_PER_TYPE = 20

const MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
}

export const EXT_TO_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
}

function getFileVersion(filePath) {
  if (!fs.existsSync(filePath)) return '0'
  return String(Math.floor(fs.statSync(filePath).mtimeMs))
}

function formatBackupStamp() {
  const d = new Date()
  const pad = (n, len = 2) => String(n).padStart(len, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}`
}

function readRequestBody(req, maxBytes = 60 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    req.on('data', (chunk) => {
      total += chunk.length
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')))
    req.on('error', reject)
  })
}

/**
 * 创建统一 API 与附件请求处理器（兼容 Vite dev 中间件与独立 Node 生产服务）
 */
export function createStorageHandlers(options = {}) {
  const rootDir = options.rootDir || process.cwd()
  const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : rootDir
  const backupDir = process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : path.join(dataDir, 'backups')
  const uploadDir = process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : path.join(rootDir, 'public', 'uploads')

  const projectsFile = path.join(dataDir, 'projects_data.json')
  const todosFile = path.join(dataDir, 'todos_data.json')

  function createRollingBackup(filePath, prefix) {
    if (!fs.existsSync(filePath)) return
    try {
      ensureDir(backupDir)
      const backupName = `${prefix}-${formatBackupStamp()}.json`
      fs.copyFileSync(filePath, path.join(backupDir, backupName))
      const files = fs
        .readdirSync(backupDir)
        .filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.json'))
        .sort()
      if (files.length > MAX_BACKUPS_PER_TYPE) {
        for (const f of files.slice(0, files.length - MAX_BACKUPS_PER_TYPE)) {
          try {
            fs.unlinkSync(path.join(backupDir, f))
          } catch {}
        }
      }
    } catch (err) {
      console.error(`[storage] 备份 ${prefix} 失败:`, err)
    }
  }

  function atomicWriteJson(filePath, prefix, parsedArray) {
    ensureDir(path.dirname(filePath))
    createRollingBackup(filePath, prefix)
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(tmpPath, JSON.stringify(parsedArray), 'utf-8')
    fs.renameSync(tmpPath, filePath)
    return getFileVersion(filePath)
  }

  async function handleJsonEndpoint(req, res, filePath, prefix, { protectNonEmpty = false } = {}) {
    const reqUrl = new URL(req.url || '/', 'http://localhost')
    const force = reqUrl.searchParams.get('force') === '1' || req.headers['x-force-overwrite'] === '1'

    if (req.method === 'GET') {
      const version = getFileVersion(filePath)
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Data-Version', version)
      res.end(fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '[]')
      return
    }

    if (req.method === 'POST') {
      try {
        const body = await readRequestBody(req)
        let parsed
        try {
          parsed = JSON.parse(body)
        } catch {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ success: false, error: 'INVALID_JSON' }))
          return
        }

        if (!Array.isArray(parsed)) {
          res.statusCode = 400
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ success: false, error: 'DATA_MUST_BE_ARRAY' }))
          return
        }

        if (protectNonEmpty && parsed.length === 0 && !force && fs.existsSync(filePath)) {
          try {
            const existing = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
            if (Array.isArray(existing) && existing.length > 0) {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.end(JSON.stringify({ success: false, error: 'EMPTY_OVERWRITE_BLOCKED' }))
              return
            }
          } catch {}
        }

        const expectedVersion = req.headers['x-expected-version']
        const currentVersion = getFileVersion(filePath)
        if (expectedVersion && !force && currentVersion !== '0' && String(expectedVersion) !== currentVersion) {
          res.statusCode = 409
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('X-Data-Version', currentVersion)
          res.end(JSON.stringify({
            success: false,
            error: 'VERSION_CONFLICT',
            currentVersion,
            expectedVersion: String(expectedVersion),
          }))
          return
        }

        const newVersion = atomicWriteJson(filePath, prefix, parsed)
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('X-Data-Version', newVersion)
        res.end(JSON.stringify({ success: true, version: newVersion }))
      } catch (err) {
        res.statusCode = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 500
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ success: false, error: String(err.message || err) }))
      }
      return
    }

    res.statusCode = 405
    res.end()
  }

  async function handleUpload(req, res) {
    if (req.method !== 'POST') {
      res.statusCode = 405
      res.end()
      return
    }
    try {
      const body = await readRequestBody(req, 25 * 1024 * 1024)
      const payload = JSON.parse(body)
      const dataUrl = payload && payload.dataUrl
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
        res.statusCode = 400
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ success: false, error: 'INVALID_IMAGE_DATA_URL' }))
        return
      }

      const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/)
      if (!match) {
        res.statusCode = 400
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ success: false, error: 'MALFORMED_BASE64' }))
        return
      }

      const mime = match[1].toLowerCase()
      const ext = MIME_TO_EXT[mime] || 'png'
      const buffer = Buffer.from(match[2], 'base64')
      ensureDir(uploadDir)

      const fileName = `img-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`
      fs.writeFileSync(path.join(uploadDir, fileName), buffer)

      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ success: true, url: `/uploads/${fileName}`, size: buffer.length }))
    } catch (err) {
      res.statusCode = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 500
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ success: false, error: String(err.message || err) }))
    }
  }

  function serveUploadFile(req, res, fileUrlPath) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false
    const cleanName = path.basename(decodeURIComponent(fileUrlPath.split('?')[0]))
    if (!cleanName || cleanName === '.' || cleanName === '..') return false
    const filePath = path.join(uploadDir, cleanName)
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false
    const ext = path.extname(cleanName).toLowerCase()
    res.statusCode = 200
    res.setHeader('Content-Type', EXT_TO_MIME[ext] || 'application/octet-stream')
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    if (req.method === 'HEAD') {
      res.end()
    } else {
      fs.createReadStream(filePath).pipe(res)
    }
    return true
  }

  /**
   * 统一路由入口：命中 API 或 /uploads/* 返回 true，未命中返回 false
   */
  async function handleRequest(req, res) {
    const pathname = (req.url || '/').split('?')[0]

    if (pathname === '/api/health') {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({
        ok: true,
        projectsVersion: getFileVersion(projectsFile),
        todosVersion: getFileVersion(todosFile),
        timestamp: new Date().toISOString(),
      }))
      return true
    }

    if (pathname === '/api/projects') {
      await handleJsonEndpoint(req, res, projectsFile, 'projects', { protectNonEmpty: true })
      return true
    }

    if (pathname === '/api/todos') {
      await handleJsonEndpoint(req, res, todosFile, 'todos', { protectNonEmpty: false })
      return true
    }

    if (pathname === '/api/upload') {
      await handleUpload(req, res)
      return true
    }

    if (pathname.startsWith('/uploads/')) {
      return serveUploadFile(req, res, pathname.slice('/uploads/'.length))
    }

    return false
  }

  return {
    handleRequest,
    paths: { dataDir, backupDir, uploadDir, projectsFile, todosFile },
  }
}
