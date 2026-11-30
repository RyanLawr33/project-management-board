import { createClient } from '@supabase/supabase-js';

/**
 * 统一数据与鉴权适配层（双模自动切换 + 私有图床限时签名）
 * - 云端模式（配置了 VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY）：
 *   对接 Supabase（Auth 真鉴权 + RLS 行级安全 + 乐观锁 + Private 私有图床限时签名 URL）
 * - 本地模式（未配置上述环境变量）：
 *   自动对接本地 Vite / Node 独立服务（/api/projects、/api/todos、/api/upload）
 */

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
const TEAM_EMAIL = (import.meta.env.VITE_TEAM_EMAIL || 'demo@nexusboard.example').trim();
const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');
const IMAGE_BUCKET = 'project-images';
const CLOUD_IMG_PREFIX = 'cloud-img:';
const SIGNED_URL_TTL_SECONDS = 3600; // 签名图片链接 1 小时有效

export const isCloudMode = () => Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let supabaseClient = null;
function getSupabase() {
  if (!isCloudMode()) return null;
  if (!supabaseClient) {
    supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }
  return supabaseClient;
}

const buildLocalUrl = (path) => `${API_BASE}${path}`;

// ==================== 私有图床路径与签名转换 ====================

function extractCloudImageKey(urlOrKey) {
  if (typeof urlOrKey !== 'string' || !urlOrKey) return null;
  if (urlOrKey.startsWith(CLOUD_IMG_PREFIX)) {
    return urlOrKey.slice(CLOUD_IMG_PREFIX.length);
  }
  // 兼容已有 public / sign 链接格式，提取桶内文件名
  const match = urlOrKey.match(/\/storage\/v1\/object\/(?:public|sign)\/project-images\/([^?]+)/);
  if (match && match[1]) {
    return decodeURIComponent(match[1]);
  }
  return null;
}

// 写入数据库前：将带过期 token 的临时签名链接还原为持久的 cloud-img:<filename>
function stripSignedUrlsForSave(projectsList) {
  if (!Array.isArray(projectsList)) return projectsList;
  return projectsList.map((proj) => {
    if (!proj || typeof proj !== 'object') return proj;
    const next = { ...proj };
    const mainKey = extractCloudImageKey(next.imageUrl);
    if (mainKey) {
      next.imageUrl = CLOUD_IMG_PREFIX + mainKey;
    }
    if (Array.isArray(next.progressHistory)) {
      next.progressHistory = next.progressHistory.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const hKey = extractCloudImageKey(item.image);
        return hKey ? { ...item, image: CLOUD_IMG_PREFIX + hKey } : item;
      });
    }
    return next;
  });
}

// 读取数据后：批量签发 1 小时有效的私有桶签名 URL（仅登录态可签发）
async function hydrateSignedUrls(sb, projectsList) {
  if (!Array.isArray(projectsList) || projectsList.length === 0) return projectsList;
  const keys = new Set();
  for (const proj of projectsList) {
    if (!proj || typeof proj !== 'object') continue;
    const mk = extractCloudImageKey(proj.imageUrl);
    if (mk) keys.add(mk);
    if (Array.isArray(proj.progressHistory)) {
      for (const item of proj.progressHistory) {
        const hk = extractCloudImageKey(item?.image);
        if (hk) keys.add(hk);
      }
    }
  }
  if (keys.size === 0) return projectsList;

  const keyList = Array.from(keys);
  const { data: signedList, error } = await sb.storage
    .from(IMAGE_BUCKET)
    .createSignedUrls(keyList, SIGNED_URL_TTL_SECONDS);

  if (error || !Array.isArray(signedList)) {
    return projectsList;
  }

  const urlMap = new Map();
  signedList.forEach((entry, idx) => {
    const k = entry?.path || keyList[idx];
    if (k && entry?.signedUrl) {
      urlMap.set(k, entry.signedUrl);
    }
  });

  return projectsList.map((proj) => {
    if (!proj || typeof proj !== 'object') return proj;
    const next = { ...proj };
    const mk = extractCloudImageKey(next.imageUrl);
    if (mk && urlMap.has(mk)) {
      next.imageUrl = urlMap.get(mk);
    }
    if (Array.isArray(next.progressHistory)) {
      next.progressHistory = next.progressHistory.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const hk = extractCloudImageKey(item.image);
        return hk && urlMap.has(hk) ? { ...item, image: urlMap.get(hk) } : item;
      });
    }
    return next;
  });
}

// ==================== 鉴权接口 ====================

export async function checkAuthSessionApi() {
  if (!isCloudMode()) {
    return window.localStorage.getItem('nexus_auth_token') === 'verified';
  }
  const sb = getSupabase();
  try {
    const { data, error } = await sb.auth.getSession();
    if (error) return false;
    return Boolean(data && data.session);
  } catch {
    return false;
  }
}

export async function loginWithPasscodeApi(passcode) {
  if (!isCloudMode()) {
    if (passcode === 'demo2026') {
      window.localStorage.setItem('nexus_auth_token', 'verified');
      return { ok: true };
    }
    return { ok: false, error: '密码错误，演示密码为 demo2026' };
  }

  const sb = getSupabase();
  try {
    const { data, error } = await sb.auth.signInWithPassword({
      email: TEAM_EMAIL,
      password: passcode,
    });
    if (error || !data.session) {
      return { ok: false, error: '密码错误或账号未启用，请重新输入' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: '云端验证失败，请检查网络连接' };
  }
}

export async function logoutApi() {
  if (!isCloudMode()) {
    window.localStorage.removeItem('nexus_auth_token');
    return;
  }
  const sb = getSupabase();
  try {
    await sb.auth.signOut();
  } catch {}
}

// ==================== 数据读写接口（含乐观锁） ====================

async function fetchLocalCollection(endpoint) {
  try {
    const res = await fetch(buildLocalUrl(endpoint));
    if (!res.ok) return { ok: false, data: null, version: '' };
    const version = res.headers.get('X-Data-Version') || '';
    const data = await res.json();
    return { ok: true, data, version };
  } catch {
    return { ok: false, data: null, version: '' };
  }
}

async function saveLocalCollection(endpoint, list, { expectedVersion = '', force = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (expectedVersion && !force) {
    headers['X-Expected-Version'] = expectedVersion;
  }
  if (force) {
    headers['X-Force-Overwrite'] = '1';
  }
  try {
    const res = await fetch(buildLocalUrl(endpoint), {
      method: 'POST',
      headers,
      body: JSON.stringify(list),
    });
    if (res.status === 409) {
      return { ok: false, conflict: true, version: res.headers.get('X-Data-Version') || '' };
    }
    return { ok: res.ok, conflict: false, version: res.headers.get('X-Data-Version') || '' };
  } catch {
    return { ok: false, conflict: false, version: '' };
  }
}

async function fetchCloudCollection(key) {
  const sb = getSupabase();
  try {
    const { data, error } = await sb
      .from('board_store')
      .select('data, version')
      .eq('key', key)
      .maybeSingle();

    if (error || !data) {
      return { ok: false, data: null, version: '' };
    }
    let list = Array.isArray(data.data) ? data.data : [];
    if (key === 'projects') {
      list = await hydrateSignedUrls(sb, list);
    }
    return {
      ok: true,
      data: list,
      version: String(data.version ?? 0),
    };
  } catch {
    return { ok: false, data: null, version: '' };
  }
}

async function saveCloudCollection(key, list, { expectedVersion = '', force = false } = {}) {
  const sb = getSupabase();
  const payloadList = key === 'projects' ? stripSignedUrlsForSave(list) : list;
  try {
    if (force || !expectedVersion) {
      const { data: cur } = await sb
        .from('board_store')
        .select('version')
        .eq('key', key)
        .maybeSingle();

      const nextVer = (Number(cur?.version) || 0) + 1;
      const { error } = await sb
        .from('board_store')
        .upsert(
          { key, data: payloadList, version: nextVer, updated_at: new Date().toISOString() },
          { onConflict: 'key' }
        );
      if (error) return { ok: false, conflict: false, version: '' };
      return { ok: true, conflict: false, version: String(nextVer) };
    }

    const expectedNum = Number(expectedVersion);
    const nextVer = expectedNum + 1;
    const { data, error } = await sb
      .from('board_store')
      .update({
        data: payloadList,
        version: nextVer,
        updated_at: new Date().toISOString(),
      })
      .eq('key', key)
      .eq('version', expectedNum)
      .select('version');

    if (error) {
      return { ok: false, conflict: false, version: '' };
    }
    if (!data || data.length === 0) {
      return { ok: false, conflict: true, version: '' };
    }
    return { ok: true, conflict: false, version: String(data[0].version) };
  } catch {
    return { ok: false, conflict: false, version: '' };
  }
}

export const fetchProjectsApi = () =>
  isCloudMode() ? fetchCloudCollection('projects') : fetchLocalCollection('/api/projects');

export const saveProjectsApi = (list, opts) =>
  isCloudMode() ? saveCloudCollection('projects', list, opts) : saveLocalCollection('/api/projects', list, opts);

export const fetchTodosApi = () =>
  isCloudMode() ? fetchCloudCollection('todos') : fetchLocalCollection('/api/todos');

export const saveTodosApi = (list, opts) =>
  isCloudMode() ? saveCloudCollection('todos', list, opts) : saveLocalCollection('/api/todos', list, opts);

// ==================== 图片上传接口（私有桶 + 立即签发限时预览链接） ====================

function dataUrlToBlob(dataUrl) {
  const match = String(dataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const extMap = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
  };
  return { blob: new Blob([bytes], { type: mime }), mime, ext: extMap[mime] || 'png' };
}

export const uploadImageApi = async (dataUrl) => {
  if (!isCloudMode()) {
    try {
      const res = await fetch(buildLocalUrl('/api/upload'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl }),
      });
      if (res.ok) {
        const result = await res.json();
        if (result && result.url) return result.url;
      }
    } catch (e) {
      console.warn('Upload endpoint unavailable, fallback to Base64:', e);
    }
    return dataUrl;
  }

  const sb = getSupabase();
  try {
    const parsed = dataUrlToBlob(dataUrl);
    if (!parsed) return dataUrl;
    const rand = Math.random().toString(36).slice(2, 10);
    const filePath = `img-${Date.now()}-${rand}.${parsed.ext}`;

    const { error } = await sb.storage
      .from(IMAGE_BUCKET)
      .upload(filePath, parsed.blob, {
        contentType: parsed.mime,
        cacheControl: '31536000',
        upsert: false,
      });

    if (error) {
      console.warn('Cloud image upload failed, fallback to Base64:', error);
      return dataUrl;
    }

    const { data: signed } = await sb.storage
      .from(IMAGE_BUCKET)
      .createSignedUrl(filePath, SIGNED_URL_TTL_SECONDS);

    return (signed && signed.signedUrl) || `${CLOUD_IMG_PREFIX}${filePath}`;
  } catch (e) {
    console.warn('Cloud image upload error, fallback to Base64:', e);
    return dataUrl;
  }
};
