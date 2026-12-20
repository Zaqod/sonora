'use strict';

// ============================================================================
// Sonora — адаптер FckCensor («убрать цензуру») для Яндекс Музыки.
//
// Основано на проекте Hazzz895/FckCensor (https://github.com/Hazzz895/FckCensor)
// и данных Hazzz895/FckCensorData, лицензия MIT:
//   Copyright (c) 2026 Haz (Hazzz895), contributors: forea.adoxid.
// Полный текст лицензии: https://github.com/Hazzz895/FckCensor/blob/main/LICENSE
//
// FckCensor — аддон для PulseSync (TS/React), который перехватывает ресурсы
// через SDK-хуки `resources.registerHook` (tracks/albums/artists/search) и
// отправляет в хост `setMetadataOverrides` / `setLibraryOverrides` /
// `setTrackReplacements`. PulseSync в Sonora НЕ устанавливается.
//
// Наш адаптер повторяет только безопасную часть — подмену метаданных:
//  - main (этот файл) скачивает `list_v2.json` из FckCensorData с таймаутом,
//    кэширует в <userData>/fckcensor-cache.json и нормализует спуф-данные;
//  - preload.cjs в main world страницы music.yandex.* оборачивает fetch/XHR
//    и подменяет ответы API (треки/альбомы/исполнители) по этим данным;
//  - при выключенном тумблере ничего не загружается и не инжектится,
//    вкладка Яндекс Музыки перезагружается — полный откат.
//
// Чего адаптер НЕ делает (честно): не заменяет аудиопоток (track replacements
// из локальной БД PulseSync), не строит UI-алерты редактирования спуфов и не
// вставляет релизы в дискографию (artistsInsertions) — для этого нужен хост
// PulseSync, которого в Sonora нет. Только на music.yandex.*.
// ============================================================================

const fs = require('fs');
const path = require('path');

const FCK_DATA_URL = 'https://raw.githubusercontent.com/Hazzz895/FckCensorData/main/list_v2.json';
const CACHE_FILE = 'fckcensor-cache.json';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15000;
const MAX_CACHE_BYTES = 2 * 1024 * 1024;

const TRACK_FIELDS = new Set([
  'title', 'artists', 'coverUri', 'ogImage', 'durationMs', 'albums', 'disclaimers',
  'available', 'genre', 'year', 'releaseDate', 'contentWarning', 'version', 'type',
  'shortDescription', 'fullTitle', 'trackCount', 'likesCount', 'explicit',
]);
const ALBUM_FIELDS = new Set([
  'title', 'artists', 'coverUri', 'ogImage', 'releaseDate', 'year', 'genre', 'volumes',
  'trackCount', 'type', 'contentWarning', 'disclaimers', 'available', 'labels', 'metaType',
  'shortDescription', 'explicit',
]);
const ARTIST_FIELDS = new Set([
  'name', 'coverUri', 'ogImage', 'genres', 'description', 'disclaimers', 'available',
  'fullNames', 'countries', 'links', 'counts',
]);

let cachePath = '';
let state = {
  data: null, // { tracks, albums, artists }
  fetchedAt: 0,
  error: '',
  loading: false,
};
let loadingPromise = null;
let fetchImpl = null;

function setCacheDir(dir) {
  cachePath = path.join(dir, CACHE_FILE);
}

// Рекурсивная очистка значения до JSON-безопасного вида (без функций, циклов,
// прототипов и огромных строк). Данные приходят из внешнего репозитория.
function sanitizeValue(value, depth = 0) {
  if (depth > 7) return undefined;
  if (value == null) return null;
  if (typeof value === 'string') return value.slice(0, 4000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value.slice(0, 2000)) {
      const clean = sanitizeValue(item, depth + 1);
      if (clean !== undefined) out.push(clean);
    }
    return out;
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (!key || key.startsWith('__') || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      const clean = sanitizeValue(val, depth + 1);
      if (clean !== undefined) out[key] = clean;
    }
    return out;
  }
  return undefined;
}

function pickFields(source, allowed, id) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const out = {};
  for (const [key, val] of Object.entries(source)) {
    if (key === 'id' || key.startsWith('__')) continue;
    if (!allowed.has(key)) continue;
    const clean = sanitizeValue(val);
    if (clean !== undefined) out[key] = clean;
  }
  if (Object.keys(out).length && id != null) out.id = typeof id === 'number' ? id : Number.isFinite(Number(id)) ? Number(id) : id;
  return Object.keys(out).length ? out : null;
}

// Превращает список источников FckCensorData в компактные карты по id.
// Логика повторяет MinifiedRemoteSource из FckCensor (src/api/remote-api.ts):
// записи дополняются по порядку источников, без перезаписи уже заданных полей.
function buildSpoofData(list) {
  const data = { tracks: {}, albums: {}, artists: {} };
  const sources = list && Array.isArray(list.sources) ? list.sources : [];
  const merge = (target, id, patch) => {
    if (!patch) return;
    if (!target[id]) target[id] = {};
    for (const [key, val] of Object.entries(patch)) {
      if (!(key in target[id])) target[id][key] = val;
    }
  };
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const [id, track] of Object.entries(source.tracks || {})) {
      merge(data.tracks, String(id), pickFields(track, TRACK_FIELDS, id));
    }
    for (const [id, album] of Object.entries(source.albums || {})) {
      merge(data.albums, String(id), pickFields(album, ALBUM_FIELDS, id));
    }
    for (const [id, artist] of Object.entries(source.artists || {})) {
      merge(data.artists, String(id), pickFields(artist, ARTIST_FIELDS, id));
    }
  }
  // Пустые карты не держим.
  for (const key of Object.keys(data)) {
    if (!Object.keys(data[key]).length) data[key] = {};
  }
  return data;
}

function dataIsEmpty(data) {
  if (!data) return true;
  return !Object.keys(data.tracks || {}).length && !Object.keys(data.albums || {}).length && !Object.keys(data.artists || {}).length;
}

function validateData(data) {
  if (!data || typeof data !== 'object') return { tracks: {}, albums: {}, artists: {} };
  return {
    tracks: data.tracks && typeof data.tracks === 'object' ? data.tracks : {},
    albums: data.albums && typeof data.albums === 'object' ? data.albums : {},
    artists: data.artists && typeof data.artists === 'object' ? data.artists : {},
  };
}

// Синхронно читает локальный кэш (если есть). Вызывается при старте.
function initFckCensor(userDataDir) {
  setCacheDir(userDataDir);
  try {
    const raw = fs.readFileSync(cachePath, 'utf8');
    if (Buffer.byteLength(raw, 'utf8') > MAX_CACHE_BYTES) throw new Error('Кэш FckCensor слишком большой');
    const parsed = JSON.parse(raw);
    const data = validateData(parsed && parsed.data);
    state = {
      data: dataIsEmpty(data) ? null : data,
      fetchedAt: Number(parsed && parsed.fetchedAt) || 0,
      error: '',
      loading: false,
    };
  } catch {
    state = { data: null, fetchedAt: 0, error: '', loading: false };
  }
  return getFckCensorPayload();
}

function saveCache() {
  if (!cachePath || !state.data) return;
  try {
    const raw = JSON.stringify({ fetchedAt: state.fetchedAt, data: state.data });
    if (Buffer.byteLength(raw, 'utf8') > MAX_CACHE_BYTES) throw new Error('Кэш FckCensor слишком большой');
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    fs.writeFileSync(cachePath, raw, 'utf8');
  } catch (err) {
    console.warn('[sonora] FckCensor: не удалось сохранить кэш:', (err && err.message) || err);
  }
}

function setFetchImpl(impl) {
  fetchImpl = typeof impl === 'function' ? impl : null;
}

function isFresh() {
  return !!(state.data && state.fetchedAt && Date.now() - state.fetchedAt < CACHE_TTL_MS);
}

function getFckCensorPayload() {
  return {
    ready: !!(state.data && !dataIsEmpty(state.data)),
    data: state.data,
    fetchedAt: state.fetchedAt,
    stale: !!(state.data && state.fetchedAt && Date.now() - state.fetchedAt >= CACHE_TTL_MS),
    error: state.error,
    loading: state.loading,
  };
}

// Загружает list_v2.json. force=false — только если кэш устарел/отсутствует.
// Ошибки сети не роняют приложение: остаётся старый кэш (если был), ошибка
// возвращается в payload для UI.
async function refreshFckCensor({ force = false } = {}) {
  if (loadingPromise) return loadingPromise;
  if (!force && isFresh()) return getFckCensorPayload();
  if (typeof fetchImpl !== 'function') {
    state.error = 'Загрузчик сети недоступен';
    return getFckCensorPayload();
  }
  state.loading = true;
  loadingPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetchImpl(FCK_DATA_URL, { signal: controller.signal, redirect: 'follow' });
      if (!res || !res.ok) throw new Error(`Сервер ответил ${res ? res.status : '?'}`);
      const declared = Number((res.headers && res.headers.get && res.headers.get('content-length')) || 0);
      if (declared && declared > MAX_CACHE_BYTES) throw new Error('Файл данных FckCensor слишком большой');
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_CACHE_BYTES) throw new Error('Файл данных FckCensor слишком большой');
      const list = JSON.parse(buf.toString('utf8'));
      const data = buildSpoofData(list);
      if (dataIsEmpty(data)) throw new Error('В данных FckCensor нет записей');
      state = { data, fetchedAt: Date.now(), error: '', loading: false };
      saveCache();
    } catch (err) {
      state.loading = false;
      state.error = (err && err.name === 'AbortError') ? 'Таймаут загрузки данных FckCensor' : String((err && err.message) || err);
      console.warn('[sonora] FckCensor: не удалось обновить данные:', state.error);
    } finally {
      clearTimeout(timer);
      loadingPromise = null;
    }
    return getFckCensorPayload();
  })();
  return loadingPromise;
}

// Только для тестов/диагностики: сбросить состояние модуля.
function _resetForTests() {
  cachePath = '';
  state = { data: null, fetchedAt: 0, error: '', loading: false };
  loadingPromise = null;
  fetchImpl = null;
}

module.exports = {
  FCK_DATA_URL,
  CACHE_FILE,
  CACHE_TTL_MS,
  buildSpoofData,
  dataIsEmpty,
  initFckCensor,
  setFetchImpl,
  refreshFckCensor,
  getFckCensorPayload,
  _resetForTests,
};
