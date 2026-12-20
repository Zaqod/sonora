const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Sonora extensions: plain JavaScript files with the `.sonora.js` suffix placed
// in <userData>/extensions. A file calls sonora.extend({...}) once; metadata is
// read in an isolated vm context (no require/process), while `css` and `js`
// are applied to the music service page only (never to the local shell).
const EXT_SUFFIX = '.sonora.js';
const SERVICE_IDS = ['yandex', 'ytmusic', 'soundcloud', 'spotify'];
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TEXT_CHARS = 200 * 1024;

const README = `Sonora — пользовательские дополнения
=====================================

Положите в эту папку файлы с расширением .sonora.js — Sonora сама найдёт их
при запуске (кнопка «Обновить» в настройках перечитывает папку без перезапуска).

Шаблон файла «my-tweak.sonora.js»:

  sonora.extend({
    id: 'my-tweak',
    name: 'Моё дополнение',
    description: 'Что делает дополнение',
    version: '1.0.0',
    icon: '✨',
    services: ['yandex'],            // yandex | ytmusic | soundcloud | spotify, 'all' — все сервисы
    css: \`
      [class*="CommonPageHeader_title"] { letter-spacing: .5px; }
    \`,
    js(ctx) {
      // ctx.service — текущий сервис ('yandex' | 'ytmusic' | 'soundcloud' | 'spotify')
      // ctx.q(sel) / ctx.qa(sel) — querySelector / querySelectorAll
      // ctx.observe(fn, { interval: 1500 }) — вызывает fn() при изменениях DOM (и по таймеру)
      // ctx.onCleanup(fn) — вызовется, когда дополнение выключат
      const badge = document.createElement('div');
      badge.textContent = 'Sonora';
      badge.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;padding:6px 10px;border-radius:999px;background:#4a3f6b;color:#fff;font:12px sans-serif';
      document.body.appendChild(badge);
      ctx.onCleanup(() => badge.remove());
    },
  });

Правила:
- Дополнение видно в Настройки → Дополнения, там же его можно выключить.
- Указывайте services: дополнение работает только на перечисленных сервисах.
- css и js применяются в изолированной странице сервиса (без доступа к Node и
  файлам), как обычный скрипт страницы. Ошибка в одном дополнении не ломает
  остальные и не отключает оформление Sonora.
- Пустой список services или 'all' означает «все сервисы».
`;

const DEFAULT_README_NOTE = 'Sonora extensions';

function ensureExtensionsDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const readme = path.join(dir, 'README.txt');
    if (!fs.existsSync(readme)) fs.writeFileSync(readme, README, 'utf8');
  } catch {}
  return dir;
}

function normalizeServices(value) {
  if (value == null || value === 'all' || value === '*') return SERVICE_IDS.slice();
  const list = Array.isArray(value) ? value : [value];
  const out = [];
  for (const item of list) {
    const id = String(item || '').trim().toLowerCase();
    if (SERVICE_IDS.includes(id) && !out.includes(id)) out.push(id);
  }
  return out.length ? out : SERVICE_IDS.slice();
}

function cleanText(value, max) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const s = String(value).replace(/\s+/g, ' ').trim();
  return s.slice(0, max);
}

function cleanId(value, fallback) {
  const raw = String(value || fallback || '').trim().toLowerCase();
  const id = raw.replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  return id || 'extension';
}

function parseExtension(code, file) {
  let def = null;
  const sandbox = {
    sonora: {
      extend(value) {
        if (value && typeof value === 'object') def = value;
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { timeout: 400, filename: file });
  if (!def) throw new Error('Файл не вызвал sonora.extend({...})');

  const fallbackId = path.basename(file).replace(/\.sonora\.js$/i, '');
  const id = cleanId(def.id, fallbackId);
  const css = typeof def.css === 'string' ? def.css.slice(0, MAX_TEXT_CHARS) : '';
  const jsString = typeof def.js === 'string' ? def.js.slice(0, MAX_TEXT_CHARS) : '';
  const hasJs = typeof def.js === 'function' || jsString.length > 0;
  return {
    id,
    name: cleanText(def.name, 80) || id,
    description: cleanText(def.description, 260),
    version: cleanText(def.version, 24),
    author: cleanText(def.author, 60),
    icon: cleanText(def.icon, 4) || '🧩',
    services: normalizeServices(def.services),
    css,
    jsString,
    hasJs,
    file: path.basename(file),
    error: '',
  };
}

function loadExtensions(dir) {
  ensureExtensionsDir(dir);
  const list = [];
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return list;
  }
  const seen = new Map();
  for (const name of names.sort((a, b) => a.localeCompare(b))) {
    if (!name.toLowerCase().endsWith(EXT_SUFFIX)) continue;
    const full = path.join(dir, name);
    let stat = null;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (!stat || !stat.isFile()) continue;
    let entry;
    try {
      if (stat.size > MAX_FILE_BYTES) throw new Error('Файл больше 512 КБ');
      const code = fs.readFileSync(full, 'utf8');
      entry = { ...parseExtension(code, full), code };
    } catch (err) {
      const fallbackId = cleanId(name.replace(/\.sonora\.js$/i, ''), name);
      entry = {
        id: fallbackId,
        name: name,
        description: '',
        version: '',
        author: '',
        icon: '⚠️',
        services: SERVICE_IDS.slice(),
        css: '',
        jsString: '',
        hasJs: false,
        file: name,
        error: String((err && err.message) || err).slice(0, 300),
        code: '',
      };
    }
    // Duplicate ids: keep the first one, mark the second as an error.
    if (seen.has(entry.id)) {
      entry.error = `Повторяющийся id «${entry.id}» (уже занят файлом ${seen.get(entry.id)})`;
      entry.css = '';
      entry.hasJs = false;
    } else {
      seen.set(entry.id, name);
    }
    list.push(entry);
  }
  return list;
}

function publicExtension(ext) {
  return {
    id: ext.id,
    name: ext.name,
    description: ext.description,
    version: ext.version,
    author: ext.author,
    icon: ext.icon,
    services: ext.services,
    file: ext.file,
    error: ext.error || '',
    hasCss: !!ext.css,
    hasJs: !!ext.hasJs,
  };
}

// Builds the page-side script for one extension. The extension source is
// inlined into the function body (no eval/new Function), so it also works on
// pages with a strict script-src CSP. It calls sonora.extend({...}) and may
// define js(ctx) — everything runs in the page's world without Node access.
function buildPageScript(ext, service) {
  const id = JSON.stringify(ext.id);
  const svc = JSON.stringify(service);
  const body = ext.hasJs
    ? ext.code
    : '';
  return `(function () {
  try {
    var __id = ${id};
    var __cleanups = [];
    window.__sonoraExtCleanup = window.__sonoraExtCleanup || {};
    if (typeof window.__sonoraExtCleanup[__id] === 'function') {
      try { window.__sonoraExtCleanup[__id](); } catch (e) {}
      window.__sonoraExtCleanup[__id] = null;
    }
    var __def = null;
    var sonora = { extend: function (d) { __def = d || {}; } };
    try {
      ${body}
    } catch (e) {
      return { ok: false, error: 'Ошибка выполнения: ' + String((e && e.message) || e) };
    }
    if (!__def) return { ok: false, error: 'sonora.extend({...}) не вызван' };
    var api = {
      id: __id,
      service: ${svc},
      onCleanup: function (fn) { if (typeof fn === 'function') __cleanups.push(fn); },
      q: function (sel, root) { try { return (root || document).querySelector(sel); } catch (e) { return null; } },
      qa: function (sel, root) { try { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); } catch (e) { return []; } },
      observe: function (cb, opts) {
        opts = opts || {};
        if (typeof cb !== 'function') return;
        var mo = new MutationObserver(function () { try { cb(); } catch (e) {} });
        try { mo.observe(document.documentElement || document, { childList: true, subtree: true, attributes: !!opts.attributes }); } catch (e) {}
        __cleanups.push(function () { try { mo.disconnect(); } catch (e) {} });
        if (opts.interval) {
          var timer = setInterval(function () { try { cb(); } catch (e) {} }, opts.interval);
          __cleanups.push(function () { clearInterval(timer); });
        }
      }
    };
    try {
      if (typeof __def.js === 'function') {
        var ret = __def.js(api);
        if (typeof ret === 'function') __cleanups.push(ret);
      } else if (${ext.jsString ? 'true' : 'false'}) {
        (function (api) {
          ${ext.jsString || ''}
        })(api);
      }
    } catch (e) {
      return { ok: false, error: 'Ошибка js(): ' + String((e && e.message) || e) };
    }
    window.__sonoraExtCleanup[__id] = function () {
      for (var i = 0; i < __cleanups.length; i++) { try { __cleanups[i](); } catch (e) {} }
      __cleanups = [];
    };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
})()`;
}

function buildCleanupScript(id) {
  return `(function () {
  try {
    var map = window.__sonoraExtCleanup;
    if (!map) return false;
    var fn = map[${JSON.stringify(id)}];
    if (typeof fn === 'function') fn();
    delete map[${JSON.stringify(id)}];
    return true;
  } catch (e) { return false; }
})()`;
}

module.exports = {
  EXT_SUFFIX,
  SERVICE_IDS,
  ensureExtensionsDir,
  parseExtension,
  loadExtensions,
  publicExtension,
  buildPageScript,
  buildCleanupScript,
};
