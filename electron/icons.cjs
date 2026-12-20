'use strict';

// ============================================================================
// Sonora — единый конфиг иконок сервисов и логотипа оболочки.
//
// Источник: electron/branding.json. Значение может быть:
//   - относительным путём к локальному SVG/PNG внутри electron/ (assets/...);
//   - абсолютным путём;
//   - http(s)-URL (скачивается и кэшируется в userData с TTL).
// Для удалённых иконок используется кэш <userData>/icon-cache + icon-cache.json.
// Если иконка недоступна/сломана — возвращается встроенный SVG с инициалом
// сервиса (fallback); shell.html дополнительно умеет показать инициал.
// ============================================================================

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { SERVICES, SERVICE_IDS } = require('./services.cjs');

const BRANDING_FILE = path.join(__dirname, 'branding.json');
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12000;
const MAX_ICON_BYTES = 512 * 1024;

const FALLBACK_ICONS = {
  yandex: { color: '#FFDB4D', text: '#141414', initial: 'Я' },
  ytmusic: { color: '#FF0033', text: '#FFFFFF', initial: 'Y' },
  soundcloud: { color: '#FF5500', text: '#FFFFFF', initial: 'S' },
  spotify: { color: '#1DB954', text: '#0B0B0B', initial: 'S' },
  vk: { color: '#0077FF', text: '#FFFFFF', initial: 'VK' },
};

let userDataDir = '';
let fetchImpl = null;
let branding = null;
let cache = null;
let loadingPromise = null;

function readBranding() {
  if (branding) return branding;
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(BRANDING_FILE, 'utf8'));
  } catch (err) {
    console.warn('[sonora] icons: не удалось прочитать branding.json:', (err && err.message) || err);
  }
  const services = {};
  for (const id of SERVICE_IDS) {
    const entry = raw && raw.services && raw.services[id] && typeof raw.services[id] === 'object' ? raw.services[id] : {};
    services[id] = {
      icon: typeof entry.icon === 'string' ? entry.icon : '',
      color: typeof entry.color === 'string' ? entry.color : (SERVICES[id] && SERVICES[id].color) || '#888888',
    };
  }
  branding = {
    logo: raw && typeof raw.logo === 'string' ? raw.logo : 'assets/logo-mark-96.png',
    heart: raw && typeof raw.heart === 'string' ? raw.heart : 'assets/heart.svg',
    services,
    supportUrl: raw && typeof raw.supportUrl === 'string' ? raw.supportUrl : 'https://dalink.to/zaqod',
    repoUrl: raw && typeof raw.repoUrl === 'string' ? raw.repoUrl : 'https://github.com/Zaqod/sonora',
  };
  return branding;
}

function dataUrlFromBuffer(buf, mime) {
  return `data:${mime};base64,${Buffer.from(buf).toString('base64')}`;
}

function mimeForExt(ext) {
  const e = String(ext || '').toLowerCase();
  if (e === '.svg') return 'image/svg+xml';
  if (e === '.png') return 'image/png';
  if (e === '.jpg' || e === '.jpeg') return 'image/jpeg';
  if (e === '.webp') return 'image/webp';
  if (e === '.gif') return 'image/gif';
  return 'application/octet-stream';
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Встроенный SVG-fallback (используется, если файл/URL иконки недоступен).
function fallbackSvg(serviceId) {
  const info = FALLBACK_ICONS[serviceId] || { color: '#6B7280', text: '#FFFFFF', initial: '♪' };
  const text = escapeXml(info.initial);
  const size = String(info.initial).length > 1 ? 26 : 34;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${info.color}"/><text x="32" y="33" text-anchor="middle" dominant-baseline="central" font-family="Segoe UI, Arial, sans-serif" font-size="${size}" font-weight="800" fill="${info.text}">${text}</text></svg>`;
  return dataUrlFromBuffer(Buffer.from(svg, 'utf8'), 'image/svg+xml');
}

function fallbackLogo() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7C5CFF"/><stop offset="1" stop-color="#2BD6FF"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="#120a2a"/><circle cx="32" cy="32" r="17" fill="url(#g)"/><path d="M27 22v20l16-10z" fill="#fff"/></svg>`;
  return dataUrlFromBuffer(Buffer.from(svg, 'utf8'), 'image/svg+xml');
}

function fallbackHeart() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 21s-7.4-4.6-9.7-9.2C.6 8.4 2.6 4.5 6.4 4.5c2.1 0 3.8 1.1 5.6 3.2 1.8-2.1 3.5-3.2 5.6-3.2 3.8 0 5.8 3.9 4.1 7.3C19.4 16.4 12 21 12 21Z" fill="#FF6B81"/></svg>`;
  return dataUrlFromBuffer(Buffer.from(svg, 'utf8'), 'image/svg+xml');
}

function cacheFile() {
  return path.join(userDataDir || '', 'icon-cache.json');
}

function iconCacheDir() {
  return path.join(userDataDir || '', 'icon-cache');
}

function loadCache() {
  if (cache) return cache;
  cache = {};
  try {
    if (!userDataDir) return cache;
    const raw = JSON.parse(fs.readFileSync(cacheFile(), 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) cache = raw;
  } catch {}
  return cache;
}

function saveCache() {
  if (!userDataDir || !cache) return;
  try {
    fs.writeFileSync(cacheFile(), JSON.stringify(cache, null, 2), 'utf8');
  } catch (err) {
    console.warn('[sonora] icons: не удалось сохранить кэш:', (err && err.message) || err);
  }
}

function isRemote(source) {
  return /^https?:\/\//i.test(String(source || ''));
}

function readLocalSource(source) {
  if (!source || isRemote(source)) return null;
  const candidates = path.isAbsolute(source) ? [source] : [path.join(__dirname, source), path.resolve(source)];
  for (const file of candidates) {
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > MAX_ICON_BYTES) continue;
      const buf = fs.readFileSync(file);
      return dataUrlFromBuffer(buf, mimeForExt(path.extname(file)));
    } catch {}
  }
  return null;
}

function cacheEntryFor(source) {
  const key = crypto.createHash('sha1').update(String(source)).digest('hex');
  const entries = loadCache();
  const entry = entries[key];
  if (!entry || typeof entry !== 'object' || !entry.file) return { key, entry: null };
  return { key, entry };
}

function readCachedFile(entry) {
  if (!entry || !entry.file || !userDataDir) return null;
  try {
    const file = path.join(iconCacheDir(), path.basename(entry.file));
    const buf = fs.readFileSync(file);
    if (buf.length > MAX_ICON_BYTES) return null;
    return dataUrlFromBuffer(buf, entry.mime || mimeForExt(path.extname(file)));
  } catch {
    return null;
  }
}

function readCachedLocal(entry) {
  return readCachedFile(entry);
}

function isEntryFresh(entry) {
  return !!(entry && entry.fetchedAt && Date.now() - Number(entry.fetchedAt) < CACHE_TTL_MS);
}

async function fetchRemoteIcon(source) {
  if (typeof fetchImpl !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetchImpl(source, { signal: controller.signal, redirect: 'follow' });
    if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : '?'}`);
    const declared = Number((res.headers && res.headers.get && res.headers.get('content-length')) || 0);
    if (declared && declared > MAX_ICON_BYTES) throw new Error('Файл иконки слишком большой');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_ICON_BYTES) throw new Error('Файл иконки слишком большой');
    const typeHeader = ((res.headers && res.headers.get && res.headers.get('content-type')) || '').split(';')[0].trim().toLowerCase();
    let mime = /^image\/[a-z0-9.+-]+$/.test(typeHeader) ? typeHeader : '';
    if (!mime) mime = mimeForExt((source.split('?')[0].match(/\.[a-z0-9]+$/i) || [''])[0]);
    if (!mime.startsWith('image/')) mime = 'image/png';
    const ext = mime === 'image/svg+xml' ? '.svg' : mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : mime === 'image/gif' ? '.gif' : '.img';
    return { buf, mime, ext };
  } catch (err) {
    console.warn('[sonora] icons: не удалось скачать иконку:', source, (err && err.message) || err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveSource(source, fallbackDataUrl) {
  if (!source) return fallbackDataUrl;
  if (!isRemote(source)) return readLocalSource(source) || fallbackDataUrl;

  const { key, entry } = cacheEntryFor(source);
  if (entry && isEntryFresh(entry)) {
    const cached = readCachedFile(entry);
    if (cached) return cached;
  }

  const fetched = await fetchRemoteIcon(source);
  if (fetched) {
    try {
      if (userDataDir) {
        fs.mkdirSync(iconCacheDir(), { recursive: true });
        const file = `${key}${fetched.ext}`;
        fs.writeFileSync(path.join(iconCacheDir(), file), fetched.buf);
        const entries = loadCache();
        entries[key] = { source, fetchedAt: Date.now(), file, mime: fetched.mime };
        cache = entries;
        saveCache();
      }
    } catch (err) {
      console.warn('[sonora] icons: не удалось сохранить иконку в кэш:', (err && err.message) || err);
    }
    return dataUrlFromBuffer(fetched.buf, fetched.mime);
  }

  // Сеть недоступна: используем даже устаревший кэш, иначе — fallback.
  const stale = readCachedFile(entry);
  if (stale) return stale;
  return fallbackDataUrl;
}

function initIcons(dir, options = {}) {
  userDataDir = dir ? String(dir) : '';
  if (typeof options.fetchImpl === 'function') fetchImpl = options.fetchImpl;
  cache = null;
  branding = null;
  readBranding();
  loadCache();
}

async function getIcons() {
  if (loadingPromise) return loadingPromise;
  const cfg = readBranding();
  loadingPromise = (async () => {
    const services = {};
    await Promise.all(
      SERVICE_IDS.map(async (id) => {
        const source = cfg.services[id] && cfg.services[id].icon;
        services[id] = await resolveSource(source, fallbackSvg(id));
      })
    );
    const [logo, heart] = await Promise.all([
      resolveSource(cfg.logo, fallbackLogo()),
      resolveSource(cfg.heart, fallbackHeart()),
    ]);
    return {
      logo,
      heart,
      services,
      colors: Object.fromEntries(SERVICE_IDS.map((id) => [id, (cfg.services[id] && cfg.services[id].color) || FALLBACK_ICONS[id].color])),
      supportUrl: cfg.supportUrl,
      repoUrl: cfg.repoUrl,
    };
  })();
  try {
    return await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

// Синхронный вариант для ранних вызовов (локальные файлы/готовый кэш).
function getIconsSync() {
  const cfg = readBranding();
  const services = {};
  for (const id of SERVICE_IDS) {
    const source = cfg.services[id] && cfg.services[id].icon;
    let url = null;
    if (source && !isRemote(source)) url = readLocalSource(source);
    else if (source) {
      const { entry } = cacheEntryFor(source);
      url = readCachedLocal(entry);
    }
    services[id] = url || fallbackSvg(id);
  }
  let logo = readLocalSource(cfg.logo);
  if (!logo) {
    const { entry } = cacheEntryFor(cfg.logo);
    logo = readCachedLocal(entry);
  }
  let heart = readLocalSource(cfg.heart);
  if (!heart) {
    const { entry } = cacheEntryFor(cfg.heart);
    heart = readCachedLocal(entry);
  }
  return {
    logo: logo || fallbackLogo(),
    heart: heart || fallbackHeart(),
    services,
    colors: Object.fromEntries(SERVICE_IDS.map((id) => [id, (cfg.services[id] && cfg.services[id].color) || FALLBACK_ICONS[id].color])),
    supportUrl: cfg.supportUrl,
    repoUrl: cfg.repoUrl,
  };
}

function getBrandingConfig() {
  return readBranding();
}

module.exports = {
  CACHE_TTL_MS,
  initIcons,
  getIcons,
  getIconsSync,
  getBrandingConfig,
  fallbackSvg,
  fallbackLogo,
  fallbackHeart,
};
