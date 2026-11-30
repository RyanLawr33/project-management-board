import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

/**
 * 使用 Netlify File Digest API（标准正斜杠路径）直接发布 dist/ 目录
 * 彻底避免 Windows zip 反斜杠路径导致的子目录资源 404 问题。
 * 用法：
 *   $env:NETLIFY_TOKEN="你的Token"; node scripts/deploy_netlify.mjs
 */

const SITE_ID = process.env.NETLIFY_SITE_ID;
const TOKEN = process.env.NETLIFY_TOKEN;
const DIST_DIR = path.resolve(process.cwd(), 'dist');

if (!TOKEN || !SITE_ID) {
  console.error('缺少 NETLIFY_TOKEN 或 NETLIFY_SITE_ID 环境变量');
  process.exit(1);
}

function collectFiles(dir, baseDir = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      const relPosix = '/' + path.relative(baseDir, fullPath).split(path.sep).join('/');
      const buf = fs.readFileSync(fullPath);
      const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
      results.push({ relPosix, fullPath, buf, sha1 });
    }
  }
  return results;
}

async function main() {
  const files = collectFiles(DIST_DIR);
  const digestMap = {};
  const bySha1 = new Map();
  for (const f of files) {
    digestMap[f.relPosix] = f.sha1;
    bySha1.set(f.sha1, f);
  }

  // 1. 创建基于文件摘要的 Deploy
  const createRes = await fetch(`https://api.netlify.com/api/v1/sites/${SITE_ID}/deploys`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ files: digestMap }),
  });
  const deploy = await createRes.json();
  if (!createRes.ok) {
    throw new Error(`创建部署失败: ${JSON.stringify(deploy)}`);
  }

  // 2. 上传 Netlify 要求的所有文件（按标准 POSIX 路径）
  const required = new Set(deploy.required || []);
  let uploaded = 0;
  for (const f of files) {
    if (!required.has(f.sha1)) continue;
    const encodedPath = f.relPosix
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const upRes = await fetch(`https://api.netlify.com/api/v1/deploys/${deploy.id}/files${encodedPath}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        'Content-Type': 'application/octet-stream',
      },
      body: f.buf,
    });
    if (!upRes.ok) {
      throw new Error(`上传 ${f.relPosix} 失败: ${upRes.status}`);
    }
    uploaded++;
  }

  // 3. 轮询等待 ready
  let state = deploy.state;
  for (let i = 0; i < 20 && state !== 'ready' && state !== 'error'; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const r = await fetch(`https://api.netlify.com/api/v1/deploys/${deploy.id}`, {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    const info = await r.json();
    state = info.state;
  }

  console.log(JSON.stringify({
    ok: state === 'ready',
    deployId: deploy.id,
    state,
    totalFiles: files.length,
    uploadedFiles: uploaded,
    url: deploy.ssl_url || deploy.url,
  }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
