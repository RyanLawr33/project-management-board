import fs from 'fs'
import path from 'path'
import { DEPARTMENTS } from '../src/constants/board.js'

const ROOT = path.resolve(process.cwd())
const DATA_FILE = path.join(ROOT, 'projects_data.json')

function normalizeDept(raw) {
  const s = String(raw || '').trim()
  if (!s) return null
  if (DEPARTMENTS.includes(s)) return s
  return DEPARTMENTS.find((d) => d.includes(s) || s.includes(d)) || DEPARTMENTS[0]
}

function main() {
  const original = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'))
  if (!Array.isArray(original)) throw new Error('projects_data.json 格式异常')
  const cleaned = original.map((p) => {
    const next = { ...p }
    const list = Array.isArray(next.departments) && next.departments.length
      ? next.departments
      : [next.department || DEPARTMENTS[0]]
    next.departments = Array.from(new Set(list.map(normalizeDept).filter(Boolean)))
    next.department = next.departments.join('、')
    delete next.eta
    return next
  })
  const tmp = `${DATA_FILE}.norm.tmp`
  fs.writeFileSync(tmp, JSON.stringify(cleaned), 'utf-8')
  fs.renameSync(tmp, DATA_FILE)
  console.log('Normalized projects:', cleaned.length)
}

main()
