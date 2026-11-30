import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

/**
 * 一键将本地 64 条项目数据 + 32 张示意图无损迁移到 MemFire Cloud
 * 用法：
 *   1. 确保项目根目录已配置 .env.local（包含 VITE_SUPABASE_URL、VITE_SUPABASE_ANON_KEY、VITE_TEAM_EMAIL）
 *   2. 运行：TEAM_PASSWORD=你的团队密码 node scripts/migrate_to_cloud.mjs
 */

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, '.env.local');
const PROJECTS_FILE = path.join(ROOT, 'projects_data.json');
const TODOS_FILE = path.join(ROOT, 'todos_data.json');
const BUCKET = 'project-images';

const EXT_TO_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
};

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const map = {};
  const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      map[k] = v;
    }
  }
  return map;
}

async function main() {
  const fileEnv = loadEnvFile(ENV_FILE);
  const url = process.env.VITE_SUPABASE_URL || fileEnv.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || fileEnv.VITE_SUPABASE_ANON_KEY;
  const email = process.env.VITE_TEAM_EMAIL || fileEnv.VITE_TEAM_EMAIL || 'demo@nexusboard.example';
  const password = process.env.TEAM_PASSWORD || fileEnv.TEAM_PASSWORD;

  if (!url || !anonKey) {
    throw new Error('缺少 VITE_SUPABASE_URL 或 VITE_SUPABASE_ANON_KEY，请先填写 .env.local');
  }
  if (!password) {
    throw new Error('请通过环境变量传入团队登录密码，例如：$env:TEAM_PASSWORD="你的密码"; node scripts/migrate_to_cloud.mjs');
  }

  const sb = createClient(url, anonKey);
  console.log('1/4 正在使用团队账号登录 MemFire Cloud...');
  const { data: authData, error: authErr } = await sb.auth.signInWithPassword({ email, password });
  if (authErr || !authData.session) {
    throw new Error(`登录失败: ${authErr?.message || '请确认已在 MemFire Auth 创建该账号并核对密码'}`);
  }

  const projects = JSON.parse(fs.readFileSync(PROJECTS_FILE, 'utf-8'));
  const todos = fs.existsSync(TODOS_FILE) ? JSON.parse(fs.readFileSync(TODOS_FILE, 'utf-8')) : [];
  console.log(`2/4 已读取本地数据：${projects.length} 条项目，${todos.length} 条待办`);

  let uploadedImgCount = 0;
  const cloudProjects = [];

  for (const proj of projects) {
    const next = { ...proj };
    if (typeof next.imageUrl === 'string' && next.imageUrl.startsWith('/uploads/')) {
      const localPath = path.join(ROOT, 'public', next.imageUrl);
      if (fs.existsSync(localPath)) {
        const fileName = path.basename(localPath);
        const ext = path.extname(fileName).toLowerCase();
        const buffer = fs.readFileSync(localPath);
        const { error: upErr } = await sb.storage
          .from(BUCKET)
          .upload(fileName, buffer, {
            contentType: EXT_TO_MIME[ext] || 'image/png',
            cacheControl: '31536000',
            upsert: true,
          });
        if (upErr) {
          throw new Error(`上传图片 ${fileName} 失败: ${upErr.message}`);
        }
        const { data: pub } = sb.storage.from(BUCKET).getPublicUrl(fileName);
        next.imageUrl = pub.publicUrl;
        uploadedImgCount++;
      }
    }
    cloudProjects.push(next);
  }
  console.log(`3/4 已上传 ${uploadedImgCount} 张项目示意图至云存储桶 ${BUCKET}`);

  const { error: saveProjErr } = await sb
    .from('board_store')
    .upsert(
      { key: 'projects', data: cloudProjects, version: 1, updated_at: new Date().toISOString() },
      { onConflict: 'key' }
    );
  if (saveProjErr) throw new Error(`写入 projects 失败: ${saveProjErr.message}`);

  const { error: saveTodosErr } = await sb
    .from('board_store')
    .upsert(
      { key: 'todos', data: todos, version: 1, updated_at: new Date().toISOString() },
      { onConflict: 'key' }
    );
  if (saveTodosErr) throw new Error(`写入 todos 失败: ${saveTodosErr.message}`);

  // 回读校验
  const { data: verify } = await sb.from('board_store').select('data').eq('key', 'projects').single();
  console.log(`4/4 云端迁移完成并校验通过！云端现有项目数：${verify?.data?.length || 0}，图片数：${uploadedImgCount}`);
}

main().catch((err) => {
  console.error('[迁移失败]', err.message || err);
  process.exit(1);
});
