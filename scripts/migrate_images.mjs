import fs from 'fs'
import path from 'path'
import crypto from 'crypto'

const ROOT = path.resolve(process.cwd())
const DATA_FILE = path.join(ROOT, 'projects_data.json')
const UPLOAD_DIR = path.join(ROOT, 'public', 'uploads')

const MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
}

function saveDataUrlToFile(dataUrl, prefix) {
  const match = String(dataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/)
  if (!match) return null
  const mime = match[1].toLowerCase()
  const ext = MIME_TO_EXT[mime] || 'png'
  const buf = Buffer.from(match[2], 'base64')
  if (buf.length === 0) return null

  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10)
  const fileName = `${prefix}-${hash}.${ext}`
  const target = path.join(UPLOAD_DIR, fileName)
  if (!fs.existsSync(target)) {
    fs.writeFileSync(target, buf)
  }
  return { url: `/uploads/${fileName}`, filePath: target, bytes: buf.length }
}

function main() {
  if (!fs.existsSync(DATA_FILE)) {
    throw new Error(`未找到数据文件: ${DATA_FILE}`)
  }

  const rawBefore = fs.readFileSync(DATA_FILE, 'utf-8')
  const bytesBefore = Buffer.byteLength(rawBefore, 'utf-8')
  const original = JSON.parse(rawBefore)
  if (!Array.isArray(original)) {
    throw new Error('projects_data.json 不是数组格式，已中止迁移')
  }

  fs.mkdirSync(UPLOAD_DIR, { recursive: true })

  let migratedMainCount = 0
  let migratedHistCount = 0
  let totalHistBefore = 0
  let totalHistAfter = 0
  const createdFiles = []

  const migrated = original.map((proj) => {
    const next = { ...proj }
    if (typeof next.imageUrl === 'string' && next.imageUrl.startsWith('data:image/')) {
      const saved = saveDataUrlToFile(next.imageUrl, `proj-${proj.id}`)
      if (!saved) throw new Error(`项目 ${proj.id} (${proj.name}) 的 imageUrl 解析失败`)
      next.imageUrl = saved.url
      migratedMainCount++
      createdFiles.push(saved)
    }

    if (Array.isArray(proj.progressHistory)) {
      totalHistBefore += proj.progressHistory.length
      next.progressHistory = proj.progressHistory.map((item, idx) => {
        const nextItem = { ...item }
        if (typeof nextItem.image === 'string' && nextItem.image.startsWith('data:image/')) {
          const saved = saveDataUrlToFile(nextItem.image, `hist-${proj.id}-${item.id || idx}`)
          if (!saved) throw new Error(`项目 ${proj.id} 的进展图片解析失败`)
          nextItem.image = saved.url
          migratedHistCount++
          createdFiles.push(saved)
        }
        return nextItem
      })
      totalHistAfter += next.progressHistory.length
    }
    return next
  })

  // 严格完整性核对
  if (migrated.length !== original.length) {
    throw new Error(`项目数量不一致: ${original.length} vs ${migrated.length}`)
  }
  if (totalHistBefore !== totalHistAfter) {
    throw new Error(`进展数量不一致: ${totalHistBefore} vs ${totalHistAfter}`)
  }
  for (let i = 0; i < original.length; i++) {
    const a = { ...original[i], imageUrl: '__SKIP__', progressHistory: '__SKIP__' }
    const b = { ...migrated[i], imageUrl: '__SKIP__', progressHistory: '__SKIP__' }
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      throw new Error(`项目 ${original[i].id} 非图片字段校验不一致，已中止写入`)
    }
  }
  for (const f of createdFiles) {
    if (!fs.existsSync(f.filePath) || fs.statSync(f.filePath).size !== f.bytes) {
      throw new Error(`生成的图片文件校验失败: ${f.filePath}`)
    }
  }

  // 原子落盘替换
  const rawAfter = JSON.stringify(migrated)
  const tmpPath = `${DATA_FILE}.migrate.tmp`
  fs.writeFileSync(tmpPath, rawAfter, 'utf-8')
  fs.renameSync(tmpPath, DATA_FILE)

  const bytesAfter = Buffer.byteLength(rawAfter, 'utf-8')
  console.log(JSON.stringify({
    ok: true,
    totalProjects: migrated.length,
    totalProgressHistory: totalHistAfter,
    migratedMainImages: migratedMainCount,
    migratedHistoryImages: migratedHistCount,
    beforeMB: (bytesBefore / 1024 / 1024).toFixed(2),
    afterKB: (bytesAfter / 1024).toFixed(2),
    shrinkRatio: (bytesBefore / bytesAfter).toFixed(1) + 'x',
  }, null, 2))
}

main()
