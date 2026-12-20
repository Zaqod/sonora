'use strict';

// ============================================================================
// Sonora — page-world адаптер FckCensor для Яндекс Музыки.
//
// Экспортирует функцию fckCensorMainWorld(payload), которая сериализуется в
// preload.cjs и выполняется в main world страницы music.yandex.* через
// contextBridge.executeInMainWorld. payload: { data: { tracks, albums, artists },
// sig, force }.
//
// Что делает:
//  - оборачивает window.fetch и XMLHttpRequest, чтобы до приложения доходили
//    уже подменённые метаданные (названия, исполнители, обложки, длительности)
//    из FckCensorData/list_v2.json;
//  - работает только с ответами API Яндекс Музыки (JSON);
//  - ничего не делает с аудиопотоком, DRM, подпиской и чужими доменами;
//  - при выключении тумблера main.cjs перезагружает вкладку (полный откат).
//
// Основано на Hazzz895/FckCensor (MIT): https://github.com/Hazzz895/FckCensor
// ============================================================================

function fckCensorMainWorld(payload) {
  'use strict';
  try {
    var existing = window.__sonoraFckCensor;
    if (existing && typeof existing.cleanup === 'function') {
      if (existing.sig && payload && existing.sig === payload.sig) {
        return { ok: true, already: true, counts: existing.counts };
      }
      try { existing.cleanup(); } catch (e) {}
      window.__sonoraFckCensor = null;
    }

    var rawData = (payload && payload.data) || {};
    var DATA = {
      tracks: rawData.tracks && typeof rawData.tracks === 'object' ? rawData.tracks : {},
      albums: rawData.albums && typeof rawData.albums === 'object' ? rawData.albums : {},
      artists: rawData.artists && typeof rawData.artists === 'object' ? rawData.artists : {}
    };
    var COUNTS = {
      tracks: Object.keys(DATA.tracks).length,
      albums: Object.keys(DATA.albums).length,
      artists: Object.keys(DATA.artists).length
    };
    if (!COUNTS.tracks && !COUNTS.albums && !COUNTS.artists) {
      return { ok: true, skipped: true, counts: COUNTS };
    }

    var MUSIC_HOST = /^(?:music\.yandex\.(?:ru|com|kz|by|uz)|api\.music\.yandex\.(?:net|ru))$/i;
    var API_PATH = /^\/(?:handlers|api|wizard|rotor|music|zvuk|playlists?|albums?|artists?|tracks?|search|like|dislike|goodbye)(?:[/.?#]|$)/i;
    var SKIP_PATH = /^\/(?:passport|oauth|captcha|account|login|auth|logout|reg)(?:[/.?#]|$)/i;
    var APPLIED = new WeakSet();
    var VISITED = new WeakSet();
    var stats = { responses: 0, applied: 0 };

    function clone(v) {
      if (v == null || typeof v !== 'object') return v;
      try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
    }

    function idOf(obj) {
      if (!obj || typeof obj !== 'object') return '';
      var id = obj.id;
      if (typeof id === 'number' && isFinite(id)) return String(id);
      if (typeof id === 'string' && id) return id;
      return '';
    }

    function classify(obj, hint) {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return '';
      var id = idOf(obj);
      if (!id) return '';
      if (hint === 'artists') {
        if (obj.name != null || Array.isArray(obj.genres) || obj.counts || obj.ogImage) return 'artists';
        return '';
      }
      if (hint === 'albums') {
        if (Array.isArray(obj.volumes) || obj.trackCount != null || obj.releaseDate != null || obj.title != null) return 'albums';
        return '';
      }
      if (hint === 'tracks') {
        if (obj.title != null || obj.durationMs != null || obj.realId != null || Array.isArray(obj.albums) || Array.isArray(obj.artists)) return 'tracks';
        return '';
      }
      if (Array.isArray(obj.volumes)) return 'albums';
      if (obj.title != null && (obj.durationMs != null || Array.isArray(obj.albums) || obj.realId != null)) return 'tracks';
      if (obj.name != null && (Array.isArray(obj.genres) || obj.counts || obj.ogImage)) return 'artists';
      return '';
    }

    function applySpoof(obj, kind) {
      var id = idOf(obj);
      if (!id) return;
      var patch = DATA[kind] && DATA[kind][id];
      if (!patch || APPLIED.has(obj)) return;
      var keys = Object.keys(patch);
      if (!keys.length) return;
      APPLIED.add(obj);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        if (key === 'id' || key.indexOf('__') === 0) continue;
        var value = patch[key];
        if (value === undefined) continue;
        try { obj[key] = clone(value); } catch (e) {}
      }
      stats.applied++;
    }

    function childHint(key, parentHint) {
      var k = String(key).toLowerCase();
      if (k === 'track' || k === 'tracks') return 'tracks';
      if (k === 'album' || k === 'albums') return 'albums';
      if (k === 'artist' || k === 'artists') return 'artists';
      if (parentHint && (k === 'results' || k === 'items' || k === 'list' || k === 'entities' || k === 'data')) return parentHint;
      return '';
    }

    function walk(value, hint, depth) {
      if (value == null || typeof value !== 'object' || depth > 14) return;
      if (VISITED.has(value)) return;
      VISITED.add(value);
      if (Array.isArray(value)) {
        for (var i = 0; i < value.length; i++) walk(value[i], hint, depth + 1);
        return;
      }
      var kind = classify(value, hint);
      if (kind) applySpoof(value, kind);
      var keys;
      try { keys = Object.keys(value); } catch (e) { return; }
      for (var j = 0; j < keys.length; j++) {
        var key = keys[j];
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        var child = null;
        try { child = value[key]; } catch (e) { continue; }
        if (child && typeof child === 'object') walk(child, childHint(key, hint), depth + 1);
      }
    }

    function walkResponse(json) {
      if (!json || typeof json !== 'object') return;
      VISITED = new WeakSet();
      try { walk(json, '', 0); stats.responses++; } catch (e) {}
    }

    function shouldIntercept(rawUrl) {
      if (!rawUrl) return false;
      var parsed;
      try { parsed = new URL(String(rawUrl), location.href); } catch (e) { return false; }
      if (!/^https?:$/.test(parsed.protocol)) return false;
      if (!MUSIC_HOST.test(parsed.hostname)) return false;
      if (SKIP_PATH.test(parsed.pathname)) return false;
      if (/\.(?:js|css|png|jpe?g|webp|gif|svg|woff2?|ttf|mp3|aac|m4a|webm|mp4)(?:$|\?)/i.test(parsed.pathname)) return false;
      return API_PATH.test(parsed.pathname);
    }

    function transformText(text) {
      if (typeof text !== 'string' || !text) return text;
      var first = text.trim().charAt(0);
      if (first !== '{' && first !== '[') return text;
      try {
        var json = JSON.parse(text);
        walkResponse(json);
        return JSON.stringify(json);
      } catch (e) {
        return text;
      }
    }

    // ---- fetch ----
    var origFetch = window.fetch;
    var patchedFetch = null;
    if (typeof origFetch === 'function') {
      patchedFetch = function sonoraFckCensorFetch(input, init) {
        var url = '';
        try {
          if (typeof input === 'string') url = input;
          else if (input && typeof input.url === 'string') url = input.url;
        } catch (e) {}
        var promise = origFetch.apply(this, arguments);
        if (!shouldIntercept(url)) return promise;
        return promise.then(function (res) {
          try {
            if (!res || !res.ok) return res;
            var ct = '';
            try { ct = (res.headers && res.headers.get('content-type')) || ''; } catch (e) {}
            if (ct && ct.toLowerCase().indexOf('json') === -1) return res;
            return res.clone().text().then(function (text) {
              if (!text || text.length > 8000000) return res;
              var json;
              try { json = JSON.parse(text); } catch (e) { return res; }
              walkResponse(json);
              var headers = new Headers(res.headers);
              headers.delete('content-length');
              headers.delete('content-encoding');
              headers.set('content-type', 'application/json; charset=utf-8');
              return new Response(JSON.stringify(json), {
                status: res.status,
                statusText: res.statusText,
                headers: headers
              });
            }).catch(function () { return res; });
          } catch (e) {
            return res;
          }
        });
      };
      try { window.fetch = patchedFetch; } catch (e) { patchedFetch = null; }
    }

    // ---- XMLHttpRequest ----
    var XHR = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
    var origOpen = XHR && XHR.open;
    var origSend = XHR && XHR.send;
    var patchedOpen = null;
    var patchedSend = null;
    var textDesc = XHR && Object.getOwnPropertyDescriptor(XHR, 'responseText');
    var respDesc = XHR && Object.getOwnPropertyDescriptor(XHR, 'response');

    if (XHR && typeof origOpen === 'function' && typeof origSend === 'function') {
      patchedOpen = function sonoraFckCensorOpen(method, url) {
        try { this.__sonoraFckUrl = typeof url === 'string' ? url : String(url || ''); } catch (e) {}
        return origOpen.apply(this, arguments);
      };
      patchedSend = function sonoraFckCensorSend() {
        try {
          var self = this;
          if (!self.__sonoraFckHooked && shouldIntercept(self.__sonoraFckUrl)) {
            self.__sonoraFckHooked = true;
            var patchProp = function (prop, desc) {
              if (!desc || typeof desc.get !== 'function') return;
              try {
                Object.defineProperty(self, prop, {
                  configurable: true,
                  enumerable: !!desc.enumerable,
                  get: function () {
                    var value;
                    try { value = desc.get.call(self); } catch (e) { return value; }
                    try {
                      var rt = self.responseType || '';
                      if (rt === '' || rt === 'text') {
                        if (self.__sonoraFckTextSrc === value) return self.__sonoraFckTextOut;
                        var out = transformText(String(value));
                        self.__sonoraFckTextSrc = value;
                        self.__sonoraFckTextOut = out;
                        return out;
                      }
                      if (rt === 'json') {
                        if (value && typeof value === 'object' && !self.__sonoraFckJsonDone) {
                          self.__sonoraFckJsonDone = true;
                          walkResponse(value);
                        }
                      }
                    } catch (e) {}
                    return value;
                  },
                  set: function (v) {
                    try {
                      Object.defineProperty(self, prop, {
                        configurable: true,
                        enumerable: true,
                        writable: true,
                        value: v
                      });
                    } catch (e) {}
                  }
                });
              } catch (e) {}
            };
            patchProp('responseText', textDesc);
            patchProp('response', respDesc);
          }
        } catch (e) {}
        return origSend.apply(this, arguments);
      };
      try {
        XHR.open = patchedOpen;
        XHR.send = patchedSend;
      } catch (e) {
        patchedOpen = null;
        patchedSend = null;
      }
    }

    function cleanup() {
      try {
        if (patchedFetch && window.fetch === patchedFetch) window.fetch = origFetch;
      } catch (e) {}
      try {
        if (XHR && patchedOpen && XHR.open === patchedOpen) XHR.open = origOpen;
      } catch (e) {}
      try {
        if (XHR && patchedSend && XHR.send === patchedSend) XHR.send = origSend;
      } catch (e) {}
    }

    window.__sonoraFckCensor = {
      version: 1,
      sig: (payload && payload.sig) || '',
      supportUrl: 'https://github.com/Hazzz895/FckCensor',
      counts: COUNTS,
      stats: stats,
      cleanup: cleanup
    };
    return { ok: true, counts: COUNTS };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

// Исходник функции для передачи в preload через sync-флаги.
function buildFckCensorMainWorldSrc() {
  return fckCensorMainWorld.toString();
}

// Скрипт отката (для executeJavaScript из main при выключении тумблера).
const FCK_CLEANUP_SCRIPT = `(function () {
  try {
    if (window.__sonoraFckCensor && typeof window.__sonoraFckCensor.cleanup === 'function') {
      window.__sonoraFckCensor.cleanup();
      window.__sonoraFckCensor = null;
      return true;
    }
  } catch (e) {}
  return false;
})()`;

module.exports = { fckCensorMainWorld, buildFckCensorMainWorldSrc, FCK_CLEANUP_SCRIPT };
