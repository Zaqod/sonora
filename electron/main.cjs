const { app, BrowserWindow, WebContentsView, session, shell, ipcMain, Menu, components, net, dialog, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { loadSettings, saveSettings } = require('./settings.cjs');
const { THEMES, DEFAULT_THEME, STYLES, DEFAULT_STYLE } = require('./palettes.cjs');
const { buildSiteCss } = require('./site-css.cjs');
const extensionsLib = require('./extensions.cjs');
const {
  SERVICES,
  SERVICE_IDS,
  DEFAULT_SERVICE,
  normalizeServiceId,
  normalizeServiceOrder,
  normalizeEnabledServices,
  serviceFromUrl,
  isKnownServiceUrl,
  POPUP_HOSTS,
  SAME_TAB_HOSTS,
  publicServices,
} = require('./services.cjs');
const adblockLib = require('./adblock.cjs');
const promoLib = require('./promo-cleanup.cjs');
const fckLib = require('./fckcensor.cjs');
const fckPageLib = require('./fckcensor-page.cjs');
const discordRpc = require('./discord-rpc.cjs');
const fullscreenLib = require('./fullscreen.cjs');
const iconsLib = require('./icons.cjs');

const PARTITION = 'persist:sonora-yandex';

// Local shell geometry (the shell also reads these values via bootstrap IPC).
const TOP_BAR_HEIGHT = 52;
const PANEL_WIDTH = 380;

// «Войти через браузер» для YouTube Music: обычный вход Google в системном
// браузере. Куки из системного браузера нельзя перенести в изолированную
// сессию WebContentsView — после входа в браузере пользователь входит в
// аккаунт ещё раз на самой странице YouTube Music внутри Sonora.
const YTM_BROWSER_LOGIN_URL =
  'https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&hl=ru&continue=https%3A%2F%2Fmusic.youtube.com%2F';

let settings = loadSettings();
let mainWindow = null;
let siteView = null;
let siteSession = null;
let panelOpen = false;
let filterInstalled = false;
let fsController = null;
let lastMediaState = null;
let fckLoadingPromise = null;
let boundsSaveTimer = null;

let appliedCssKey = null;
let appliedCss = '';
let cssSeq = 0;

// Редактируемость фокуса по webContents (для Esc в полноэкранном режиме).
const editableByWc = new Map();

// Extensions: metadata loaded from <userData>/extensions, and the state of the
// ones currently applied to the page (CSS keys + document generation).
let extensionDefs = [];
let extensionLoadErrors = [];
let extDocGen = 0;
let extApplied = new Map(); // id -> { cssKey, gen, service }
let extQueue = Promise.resolve();

let failTimer = null;
let failCount = 0;
let pendingService = null;

let navState = {
  service: DEFAULT_SERVICE,
  url: SERVICES[DEFAULT_SERVICE].url,
  title: '',
  canGoBack: false,
  canGoForward: false,
  loading: true,
};

function windowBoundsFile() {
  return path.join(app.getPath('userData'), 'window-bounds.json');
}

function normalizeSettings() {
  let next = settings;
  if (!THEMES[next.theme]) next = { ...next, theme: DEFAULT_THEME };
  if (!STYLES.includes(next.style)) next = { ...next, style: DEFAULT_STYLE };
  const startId = normalizeServiceId(next.startService);
  if (!startId || startId !== next.startService) next = { ...next, startService: startId || DEFAULT_SERVICE };
  if (!next.extensions || typeof next.extensions !== 'object') next = { ...next, extensions: {} };
  if (!Array.isArray(next.serviceOrder)) next = { ...next, serviceOrder: SERVICE_IDS.slice() };
  if (!Array.isArray(next.enabledServices)) next = { ...next, enabledServices: SERVICE_IDS.slice() };
  settings = next;
}

// Видимые вкладки в порядке менеджера вкладок (минимум одна).
function enabledServiceIds() {
  const order = normalizeServiceOrder(settings.serviceOrder);
  const enabled = normalizeEnabledServices(settings.enabledServices, order);
  return order.filter((id) => enabled.includes(id));
}

function startServiceId() {
  const enabled = enabledServiceIds();
  const wanted = normalizeServiceId(settings.startService);
  if (wanted && enabled.includes(wanted)) return wanted;
  return enabled[0] || DEFAULT_SERVICE;
}

function settingsSurface() {
  return (THEMES[settings.theme] || THEMES[DEFAULT_THEME]).surface;
}

function currentServiceUrl() {
  return (SERVICES[navState.service] || SERVICES[DEFAULT_SERVICE]).url;
}

function sendToShell(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    try {
      mainWindow.webContents.send(channel, payload);
    } catch {}
  }
}

/* ------------------------------------------------------------------ */
/* Трейлер/реклама: сетевой фильтр (adblock.cjs)                       */
/* ------------------------------------------------------------------ */

function isSiteSender(wc) {
  try {
    if (!wc) return false;
    if (siteView && !siteView.webContents.isDestroyed() && wc === siteView.webContents) return true;
    if (siteSession && wc.session === siteSession) return true;
  } catch {}
  return false;
}

// Сервис, к которому относится запрос: для основной вьюхи — активная
// вкладка, для всплывающих окон — null (тогда правило выбирается по URL).
function requestServiceFor(details) {
  try {
    if (siteView && !siteView.webContents.isDestroyed() && details.webContentsId === siteView.webContents.id) {
      const svc = currentSiteService();
      if (SERVICE_IDS.includes(svc)) return svc;
    }
  } catch {}
  return null;
}

function applyRequestFilter(ses) {
  if (filterInstalled) return;
  filterInstalled = true;
  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    let blocked = false;
    try {
      blocked = adblockLib.shouldBlockRequest(details.url, {
        settings,
        service: requestServiceFor(details),
      });
    } catch {}
    callback({ cancel: blocked });
  });
}

/* ------------------------------------------------------------------ */
/* Layout: local shell top bar + remote WebContentsView below it       */
/* ------------------------------------------------------------------ */

function layoutSiteView() {
  if (!mainWindow || mainWindow.isDestroyed() || !siteView || siteView.webContents.isDestroyed()) return;
  const [width, height] = mainWindow.getContentSize();
  const fullscreen = !!(fsController && fsController.isFullscreen());
  const barVisible = !fsController ? true : fsController.isBarVisible();
  // В полноэкранном режиме со скрытой панелью сверху остаётся узкая полоска
  // (FS_PEEK_HEIGHT), чтобы shell мог поймать наведение мыши и показать панель.
  const top = fullscreen && !barVisible ? fullscreenLib.FS_PEEK_HEIGHT : TOP_BAR_HEIGHT;
  const panelShown = panelOpen && (!fullscreen || barVisible);
  const viewWidth = panelShown ? Math.max(0, width - PANEL_WIDTH) : width;
  const viewHeight = Math.max(0, height - top);
  try {
    siteView.setBounds({ x: 0, y: top, width: viewWidth, height: viewHeight });
  } catch {}
}

function closePanelIfOpen() {
  if (!panelOpen) return;
  panelOpen = false;
  layoutSiteView();
  sendToShell('sonora:panel-state', { open: false });
}

function setPanelOpen(open) {
  const next = !!open;
  if (panelOpen === next) {
    layoutSiteView();
    return panelOpen;
  }
  panelOpen = next;
  layoutSiteView();
  sendToShell('sonora:panel-state', { open: panelOpen });
  return panelOpen;
}

/* ------------------------------------------------------------------ */
/* Navigation state + safe view actions                                */
/* ------------------------------------------------------------------ */

function pushNav(patch = {}) {
  if (!siteView || siteView.webContents.isDestroyed()) return;
  const wc = siteView.webContents;
  const rawUrl = wc.getURL() || '';
  const url = rawUrl || navState.url || '';

  let service = pendingService || navState.service || DEFAULT_SERVICE;
  const hostService = serviceFromUrl(rawUrl);
  if (hostService) service = pendingService || hostService;

  let canGoBack = false;
  let canGoForward = false;
  try {
    const hist = wc.navigationHistory;
    if (hist) {
      canGoBack = hist.canGoBack();
      canGoForward = hist.canGoForward();
    }
  } catch {}

  navState = {
    ...navState,
    ...patch,
    url,
    service,
    canGoBack,
    canGoForward,
  };
  sendToShell('sonora:nav-state', navState);

  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.setTitle(navState.title ? `${navState.title} — Sonora` : 'Sonora');
    } catch {}
  }
}

function navigateSite(action) {
  if (!siteView || siteView.webContents.isDestroyed()) return;
  const wc = siteView.webContents;

  const serviceId = normalizeServiceId(action);
  if (serviceId) {
    closePanelIfOpen();
    if (failTimer) {
      clearTimeout(failTimer);
      failTimer = null;
    }
    failCount = 0;
    const target = SERVICES[serviceId].url;
    pendingService = serviceId;
    navState = { ...navState, service: serviceId, loading: true, title: '' };
    pushNav({ loading: true, title: '' });
    wc.loadURL(target).catch(() => {});
    return;
  }

  try {
    const hist = wc.navigationHistory;
    if (action === 'back') {
      closePanelIfOpen();
      if (hist && hist.canGoBack()) Promise.resolve(hist.goBack()).catch(() => {});
    } else if (action === 'forward') {
      closePanelIfOpen();
      if (hist && hist.canGoForward()) Promise.resolve(hist.goForward()).catch(() => {});
    } else if (action === 'reload') {
      wc.reload();
    } else if (action === 'stop') {
      wc.stop();
    }
  } catch {}
}

function sendMedia(action) {
  if (!siteView || siteView.webContents.isDestroyed()) return;
  if (action !== 'toggle' && action !== 'next' && action !== 'prev') return;
  siteView.webContents.send('sonora:media', action);
}

/* ------------------------------------------------------------------ */
/* Material You CSS layer injected into the real service page          */
/* ------------------------------------------------------------------ */

async function applySiteCss(force = false) {
  if (!siteView || siteView.webContents.isDestroyed()) return;
  const wc = siteView.webContents;
  const css = buildSiteCss(settings.theme, settings, currentSiteService());
  if (!force && appliedCssKey && css === appliedCss) return;

  const seq = ++cssSeq;
  const oldKey = appliedCssKey;
  appliedCssKey = null;
  appliedCss = css;

  if (oldKey) {
    try {
      await wc.removeInsertedCSS(oldKey);
    } catch {}
  }
  if (seq !== cssSeq || wc.isDestroyed()) return;

  try {
    const key = await wc.insertCSS(css, { cssOrigin: 'user' });
    if (seq !== cssSeq || wc.isDestroyed()) {
      try {
        await wc.removeInsertedCSS(key);
      } catch {}
      return;
    }
    appliedCssKey = key;
  } catch {}
}

function applyZoom() {
  if (!siteView || siteView.webContents.isDestroyed()) return;
  try {
    siteView.webContents.setZoomFactor(settings.compactMode ? 0.94 : 1);
  } catch {}
}

/* ------------------------------------------------------------------ */
/* Extensions (user tweaks from <userData>/extensions/*.sonora.js)     */
/* ------------------------------------------------------------------ */

function extensionsDir() {
  return path.join(app.getPath('userData'), 'extensions');
}

function extensionState() {
  return {
    dir: extensionsDir(),
    list: extensionDefs.map(extensionsLib.publicExtension),
  };
}

function reloadExtensions(broadcast = false) {
  extensionDefs = extensionsLib.loadExtensions(extensionsDir());
  if (broadcast) sendToShell('sonora:extensions', extensionState());
  return extensionState();
}

function extensionEnabledFor(ext, service) {
  if (!ext || ext.error) return false;
  if (settings.extensions && settings.extensions[ext.id] === false) return false;
  if (!Array.isArray(ext.services)) return false;
  // Arbitrary http(s) links opened in Sonora are not one of the services:
  // only extensions that target every service ("all") run there.
  if (service === 'web') return ext.services.length === SERVICE_IDS.length;
  return ext.services.includes(service);
}

function currentSiteService() {
  if (siteView && !siteView.webContents.isDestroyed()) {
    const url = siteView.webContents.getURL();
    const hostService = serviceFromUrl(url);
    if (hostService) return hostService;
    if (/^https?:/i.test(url)) return 'web';
  }
  return navState.service || DEFAULT_SERVICE;
}

function enqueueExtensionWork(task) {
  extQueue = extQueue.then(task, task).catch(() => {});
  return extQueue;
}

async function cleanupExtension(wc, id) {
  const applied = extApplied.get(id);
  extApplied.delete(id);
  if (!applied) return;
  if (applied.cssKey) {
    try {
      await wc.removeInsertedCSS(applied.cssKey);
    } catch {}
  }
  if (applied.ranJs && applied.gen === extDocGen) {
    try {
      await wc.executeJavaScript(extensionsLib.buildCleanupScript(id), true);
    } catch {}
  }
}

async function applyOneExtension(wc, ext, service, gen) {
  const prev = extApplied.get(ext.id);
  if (prev && prev.gen === gen && prev.service === service) return;
  if (prev) await cleanupExtension(wc, ext.id);
  const entry = { gen, service, cssKey: null, ranJs: false };
  extApplied.set(ext.id, entry);
  if (ext.css) {
    try {
      const key = await wc.insertCSS(ext.css, { cssOrigin: 'user' });
      if (extApplied.get(ext.id) !== entry) {
        try {
          await wc.removeInsertedCSS(key);
        } catch {}
        return;
      }
      entry.cssKey = key;
    } catch {}
  }
  if (ext.hasJs) {
    try {
      const res = await wc.executeJavaScript(extensionsLib.buildPageScript(ext, service), true);
      entry.ranJs = true;
      if (res && res.ok === false) console.warn(`[sonora] extension "${ext.id}":`, res.error || 'failed');
    } catch (err) {
      entry.ranJs = true;
      console.warn(`[sonora] extension "${ext.id}":`, (err && err.message) || err);
    }
  }
}

function applyExtensions() {
  return enqueueExtensionWork(async () => {
    if (!siteView || siteView.webContents.isDestroyed()) return;
    const wc = siteView.webContents;
    const service = currentSiteService();
    const gen = extDocGen;
    for (const id of Array.from(extApplied.keys())) {
      const ext = extensionDefs.find((e) => e.id === id);
      if (!ext || !extensionEnabledFor(ext, service)) await cleanupExtension(wc, id);
    }
    if (!/^https?:/i.test(wc.getURL())) return;
    for (const ext of extensionDefs) {
      if (gen !== extDocGen) return;
      if (!extensionEnabledFor(ext, service)) continue;
      if (!ext.css && !ext.hasJs) continue;
      if (wc.isDestroyed()) return;
      await applyOneExtension(wc, ext, service, gen);
    }
  });
}

// Re-applies extension code after the extension files or their toggles changed.
function reloadExtensionsOnPage() {
  return enqueueExtensionWork(async () => {
    if (!siteView || siteView.webContents.isDestroyed()) return;
    const wc = siteView.webContents;
    for (const id of Array.from(extApplied.keys())) await cleanupExtension(wc, id);
  }).then(() => applyExtensions());
}

/* ------------------------------------------------------------------ */
/* Флаги для preload.cjs: adblock, промо, FckCensor                    */
/* ------------------------------------------------------------------ */

function siteFlagsPayload() {
  return {
    adBlock: !!settings.adBlock,
    adblockOff: { ...(settings.adblockOff || {}) },
    promoCleanup: settings.promoCleanup !== false,
    fckCensor: !!settings.fckCensor,
    adSelectors: adblockLib.PAGE_AD_SELECTORS,
    promo: promoLib.PROMO_RULES,
  };
}

function sendSiteFlags() {
  const payload = siteFlagsPayload();
  try {
    for (const wc of require('electron').webContents.getAllWebContents()) {
      if (wc.isDestroyed()) continue;
      if (isSiteSender(wc)) wc.send('sonora:flags', payload);
    }
  } catch {}
}

/* ------------------------------------------------------------------ */
/* FckCensor (только Яндекс Музыка)                                    */
/* ------------------------------------------------------------------ */

function fckCounts(data) {
  return {
    tracks: data && data.tracks ? Object.keys(data.tracks).length : 0,
    albums: data && data.albums ? Object.keys(data.albums).length : 0,
    artists: data && data.artists ? Object.keys(data.artists).length : 0,
  };
}

function buildFckPayload() {
  const p = fckLib.getFckCensorPayload();
  if (!p.ready || !p.data || fckLib.dataIsEmpty(p.data)) return null;
  const c = fckCounts(p.data);
  return {
    ok: true,
    src: fckPageLib.buildFckCensorMainWorldSrc(),
    data: p.data,
    sig: `${p.fetchedAt || 0}:${c.tracks}:${c.albums}:${c.artists}`,
    force: false,
  };
}

function fckStatus() {
  const p = fckLib.getFckCensorPayload();
  return {
    enabled: !!settings.fckCensor,
    ready: !!p.ready,
    loading: !!p.loading,
    stale: !!p.stale,
    error: p.error || '',
    counts: fckCounts(p.data),
    fetchedAt: p.fetchedAt || 0,
  };
}

function sendFckStatus() {
  sendToShell('sonora:fck-status', fckStatus());
}

// Загружает данные FckCensor (если кэш устарел/отсутствует) и отправляет
// payload в preload активной вкладки Яндекс Музыки.
async function ensureFckCensor({ force = false, push = true } = {}) {
  if (!settings.fckCensor) return fckStatus();
  if (!fckLoadingPromise) {
    fckLoadingPromise = (async () => {
      const before = fckLib.getFckCensorPayload();
      if (force || !before.ready || before.stale) {
        await fckLib.refreshFckCensor({ force });
      }
    })()
      .catch(() => {})
      .finally(() => {
        fckLoadingPromise = null;
        sendFckStatus();
      });
  }
  await fckLoadingPromise;
  if (settings.fckCensor && push) {
    const payload = buildFckPayload();
    if (payload && siteView && !siteView.webContents.isDestroyed() && currentSiteService() === 'yandex') {
      try {
        siteView.webContents.send('sonora:fckcensor', payload);
      } catch {}
    }
  }
  return fckStatus();
}

// Откат FckCensor: снимаем хуки в main world и перезагружаем вкладку Яндекса.
async function disableFckCensorOnPage() {
  if (!siteView || siteView.webContents.isDestroyed()) return;
  try {
    await siteView.webContents.executeJavaScript(fckPageLib.FCK_CLEANUP_SCRIPT, true);
  } catch {}
  if (currentSiteService() === 'yandex') {
    try {
      siteView.webContents.reload();
    } catch {}
  }
}

/* ------------------------------------------------------------------ */
/* Discord Rich Presence                                               */
/* ------------------------------------------------------------------ */

function discordConfig() {
  return {
    enabled: !!settings.discordRpc,
    appId: String(settings.discordAppId || ''),
    pausedStatus: !!settings.discordPausedStatus,
  };
}

function updateDiscordPresence() {
  if (!settings.discordRpc || !lastMediaState) {
    try {
      discordRpc.updatePresence(null);
    } catch {}
    return;
  }
  const service = lastMediaState.service;
  try {
    discordRpc.updatePresence({
      service,
      serviceLabel: discordRpc.SERVICE_LABELS[service] || (SERVICES[service] && SERVICES[service].label) || 'Sonora',
      title: lastMediaState.title,
      artist: lastMediaState.artist,
      artwork: lastMediaState.artwork,
      playing: !!lastMediaState.playing,
      paused: !!lastMediaState.paused,
      duration: lastMediaState.duration || 0,
      position: lastMediaState.position || 0,
    });
  } catch {}
}

function applyDiscordConfigure() {
  let status = null;
  try {
    status = discordRpc.configure(discordConfig());
  } catch {}
  sendToShell('sonora:discord-status', status || discordRpc.getStatus());
  updateDiscordPresence();
}

function cleanMediaText(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function sanitizeMediaState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const service = normalizeServiceId(raw.service);
  if (!service) return null;
  const title = cleanMediaText(raw.title, 160);
  const artist = cleanMediaText(raw.artist, 160);
  let artwork = typeof raw.artwork === 'string' ? raw.artwork.trim() : '';
  if (!/^https?:\/\//i.test(artwork) || artwork.length > 512) artwork = '';
  const maxPos = 24 * 3600;
  const duration = Math.max(0, Math.min(maxPos, Math.floor(Number(raw.duration) || 0)));
  const position = Math.max(0, Math.min(duration || maxPos, Math.floor(Number(raw.position) || 0)));
  return {
    service,
    title,
    artist,
    artwork,
    playing: !!raw.playing,
    paused: !!raw.paused,
    duration,
    position,
  };
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function sanitizePatch(patch) {
  const clean = {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return clean;
  for (const key of [
    'privacyFilter',
    'adBlock',
    'compactMode',
    'animations',
    'fckCensor',
    'promoCleanup',
    'discordRpc',
    'discordPausedStatus',
  ]) {
    if (typeof patch[key] === 'boolean') clean[key] = patch[key];
  }
  if (typeof patch.theme === 'string' && Object.prototype.hasOwnProperty.call(THEMES, patch.theme)) {
    clean.theme = patch.theme;
  }
  if (typeof patch.style === 'string' && STYLES.includes(patch.style)) {
    clean.style = patch.style;
  }
  if (typeof patch.startService === 'string') {
    const id = normalizeServiceId(patch.startService);
    if (id) clean.startService = id;
  }
  if (typeof patch.discordAppId === 'string' || typeof patch.discordAppId === 'number') {
    clean.discordAppId = String(patch.discordAppId).replace(/\D+/g, '').slice(0, 32);
  }
  if (patch.adblockOff && typeof patch.adblockOff === 'object' && !Array.isArray(patch.adblockOff)) {
    const map = {};
    for (const [key, value] of Object.entries(patch.adblockOff)) {
      const id = normalizeServiceId(key);
      if (id && typeof value === 'boolean') map[id] = value;
    }
    clean.adblockOff = map;
  }
  if (patch.serviceThemes && typeof patch.serviceThemes === 'object' && !Array.isArray(patch.serviceThemes)) {
    const map = {};
    for (const [key, value] of Object.entries(patch.serviceThemes)) {
      const id = normalizeServiceId(key);
      if (id && typeof value === 'boolean') map[id] = value;
    }
    if (Object.keys(map).length) clean.serviceThemes = map;
  }
  if (Array.isArray(patch.serviceOrder)) {
    clean.serviceOrder = normalizeServiceOrder(patch.serviceOrder);
  }
  if (Array.isArray(patch.enabledServices)) {
    const ids = [];
    for (const item of patch.enabledServices) {
      const id = normalizeServiceId(item);
      if (id && !ids.includes(id)) ids.push(id);
    }
    // Нельзя скрыть все вкладки: пустой список игнорируем (минимум одна).
    if (ids.length) clean.enabledServices = ids;
  }
  return clean;
}

function applySettingsPatch(patch) {
  const clean = sanitizePatch(patch);
  if (!Object.keys(clean).length) return settings;
  const merged = { ...settings, ...clean };
  // Частичные карты по сервисам объединяем с текущими настройками.
  if (clean.adblockOff) merged.adblockOff = { ...(settings.adblockOff || {}), ...clean.adblockOff };
  if (clean.serviceThemes) merged.serviceThemes = { ...(settings.serviceThemes || {}), ...clean.serviceThemes };
  const prev = settings;
  settings = saveSettings(merged);
  normalizeSettings();
  onSettingsChanged(prev, settings);
  return settings;
}

function siteCssSignature(s) {
  return JSON.stringify({
    theme: s.theme,
    style: s.style,
    animations: !!s.animations,
    adBlock: !!s.adBlock,
    adblockOff: s.adblockOff || {},
    promoCleanup: s.promoCleanup !== false,
    serviceThemes: s.serviceThemes || {},
  });
}

function onSettingsChanged(prev, next) {
  sendToShell('sonora:settings', next);

  const themeChanged = prev.theme !== next.theme;
  const styleChanged = prev.style !== next.style;
  if (themeChanged || styleChanged || prev.compactMode !== next.compactMode) {
    const surface = settingsSurface();
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.setBackgroundColor(surface);
      } catch {}
    }
    if (siteView && !siteView.webContents.isDestroyed()) {
      try {
        siteView.setBackgroundColor(surface);
      } catch {}
    }
  }

  if (prev.compactMode !== next.compactMode) applyZoom();

  if (siteCssSignature(prev) !== siteCssSignature(next)) applySiteCss();

  const flagsChanged =
    prev.adBlock !== next.adBlock ||
    JSON.stringify(prev.adblockOff || {}) !== JSON.stringify(next.adblockOff || {}) ||
    (prev.promoCleanup !== false) !== (next.promoCleanup !== false) ||
    !!prev.fckCensor !== !!next.fckCensor;
  if (flagsChanged) sendSiteFlags();

  if (!!prev.fckCensor !== !!next.fckCensor) {
    if (next.fckCensor) ensureFckCensor({ force: false }).catch(() => {});
    else disableFckCensorOnPage().catch(() => {});
    sendFckStatus();
  }

  if (
    prev.discordRpc !== next.discordRpc ||
    prev.discordAppId !== next.discordAppId ||
    prev.discordPausedStatus !== next.discordPausedStatus
  ) {
    applyDiscordConfigure();
  }

  // Если активная вкладка-сервис скрыта в менеджере вкладок — открываем
  // первую видимую вкладку (произвольные веб-страницы не трогаем).
  const enabled = enabledServiceIds();
  if (enabled.length && navState.service && !enabled.includes(navState.service)) {
    let raw = '';
    try {
      raw = siteView && !siteView.webContents.isDestroyed() ? siteView.webContents.getURL() || '' : '';
    } catch {}
    const activeHost = serviceFromUrl(raw);
    if (activeHost) {
      if (!enabled.includes(activeHost)) navigateSite(enabled[0]);
    } else if (!/^https?:/i.test(raw)) {
      navigateSite(enabled[0]);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Remote site view                                                    */
/* ------------------------------------------------------------------ */

function createSiteView() {
  siteSession = session.fromPartition(PARTITION);
  siteSession.setUserAgent(buildUserAgent(), 'ru-RU,ru,en-US,en');
  applyRequestFilter(siteSession);
  installClientHints(siteSession);

  siteView = new WebContentsView({
    webPreferences: {
      session: siteSession,
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  try {
    siteView.setBackgroundColor(settingsSurface());
  } catch {}

  mainWindow.contentView.addChildView(siteView);
  layoutSiteView();

  const wc = siteView.webContents;

  // Links that try to open a new window: same-service links stay in the single
  // view, service/auth popups stay inside the app, everything else goes to the
  // system browser.
  wc.setWindowOpenHandler(({ url }) => {
    if (!/^https?:\/\//i.test(url)) {
      if (/^(mailto|tel):/i.test(url)) {
        try {
          shell.openExternal(url);
        } catch {}
      }
      return { action: 'deny' };
    }

    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {}

    if (host && SAME_TAB_HOSTS.test(host)) {
      setImmediate(() => {
        if (siteView && !siteView.webContents.isDestroyed()) siteView.webContents.loadURL(url).catch(() => {});
      });
      return { action: 'deny' };
    }

    if (host && POPUP_HOSTS.test(host)) {
      const surface = settingsSurface();
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: mainWindow,
          modal: false,
          width: 520,
          height: 720,
          minWidth: 420,
          minHeight: 520,
          autoHideMenuBar: true,
          backgroundColor: surface,
          icon: path.join(__dirname, 'assets', 'icon.ico'),
          webPreferences: {
            session: siteSession,
            preload: path.join(__dirname, 'preload.cjs'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            spellcheck: false,
          },
        },
      };
    }

    try {
      shell.openExternal(url);
    } catch {}
    return { action: 'deny' };
  });

  // Всплывающие окна входа тоже поддерживают F11/Esc (fullscreen.cjs).
  wc.on('did-create-window', (child) => {
    try {
      fullscreenLib.registerInputHandler(child.webContents, {
        getWindow: () => child,
        isEditable: (w) => !!editableByWc.get(w.id),
      });
      child.on('closed', () => {
        try {
          editableByWc.delete(child.webContents.id);
        } catch {}
      });
    } catch {}
  });

  wc.on('will-navigate', (event, url) => {
    if (/^https?:\/\//i.test(url)) return;
    event.preventDefault();
    if (/^(mailto|tel):/i.test(url)) {
      try {
        shell.openExternal(url);
      } catch {}
    }
  });

  wc.on('did-start-loading', () => {
    pushNav({ loading: true });
  });

  wc.on('did-stop-loading', () => {
    pushNav({ loading: false });
  });

  wc.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
    // In-place (SPA history) navigations keep the same document and its CSS.
    if (!isMainFrame || isInPlace) return;
    // The previous document's injected CSS and extension scripts are gone.
    appliedCssKey = null;
    appliedCss = '';
    extDocGen += 1;
    extApplied.clear();
    const hostService = serviceFromUrl(url);
    if (hostService) pendingService = hostService;
    // Старый трек больше не играет — сбрасываем статус Discord до новых данных.
    if (lastMediaState) {
      lastMediaState = null;
      updateDiscordPresence();
    }
    pushNav({ loading: true });
  });

  wc.on('did-navigate', (_event, _url) => {
    failCount = 0;
    pendingService = null;
    pushNav({});
  });

  wc.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
    if (!isMainFrame) return;
    pushNav({});
    applyExtensions();
  });

  wc.on('page-title-updated', (_event, title) => {
    pushNav({ title: title || '' });
  });

  wc.on('dom-ready', () => {
    applyZoom();
    applySiteCss(true).finally(() => applyExtensions());
    if (settings.fckCensor && currentSiteService() === 'yandex') {
      ensureFckCensor({ force: false }).catch(() => {});
    }
  });

  wc.on('did-finish-load', () => {
    failCount = 0;
    pushNav({ loading: false, title: wc.getTitle() || '' });
    applyZoom();
    applySiteCss().finally(() => applyExtensions());
  });

  wc.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    // -3 = ERR_ABORTED (navigation superseded by another one).
    if (errorCode === -3 || !isMainFrame) return;
    pushNav({ loading: false });
    if (!isKnownServiceUrl(validatedURL)) return;

    const target = validatedURL;
    if (failTimer) clearTimeout(failTimer);
    failCount = Math.min(failCount + 1, 5);
    const delays = [1200, 2500, 5000, 8000, 10000];
    const delay = delays[failCount - 1] || 10000;
    failTimer = setTimeout(() => {
      failTimer = null;
      if (!siteView || siteView.webContents.isDestroyed()) return;
      siteView.webContents.loadURL(target).catch(() => {});
    }, delay);
  });

  wc.on('destroyed', () => {
    try {
      editableByWc.delete(wc.id);
    } catch {}
  });

  wc.loadURL(SERVICES[startServiceId()].url).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Window + keyboard                                                   */
/* ------------------------------------------------------------------ */

function mediaActionFor(key, code) {
  const names = [key, code];
  if (names.some((n) => n === 'mediaplaypause' || n === 'mediaplay' || n === 'mediapause')) return 'toggle';
  if (names.some((n) => n === 'mediatracknext' || n === 'medianexttrack' || n === 'medianext')) return 'next';
  if (names.some((n) => n === 'mediatrackprevious' || n === 'mediaprevioustrack' || n === 'mediaprev')) return 'prev';
  return null;
}

function registerKeys(wc) {
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = String(input.key || '').toLowerCase();
    const code = String(input.code || '').toLowerCase();
    const editable = !!editableByWc.get(wc.id);

    // F11 — переключить полноэкранный режим; Esc — выйти из него (кроме
    // текстовых полей). Обрабатывается и для shell, и для site-view.
    try {
      if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        fullscreenLib.handleFullscreenInput(event, input, mainWindow, { editable })
      ) {
        return;
      }
    } catch {}

    const media = mediaActionFor(key, code);
    if (media) {
      event.preventDefault();
      if (input.isAutoRepeat) return;
      sendMedia(media);
      return;
    }

    if (input.alt && !input.control && !input.meta) {
      if (key === 'arrowleft' || code === 'arrowleft') {
        event.preventDefault();
        if (!input.isAutoRepeat) navigateSite('back');
        return;
      }
      if (key === 'arrowright' || code === 'arrowright') {
        event.preventDefault();
        if (!input.isAutoRepeat) navigateSite('forward');
        return;
      }
    }

    const isReload =
      key === 'f5' ||
      code === 'f5' ||
      ((input.control || input.meta) && !input.alt && !input.shift && (key === 'r' || code === 'keyr'));
    if (isReload) {
      event.preventDefault();
      if (!input.isAutoRepeat) navigateSite('reload');
      return;
    }

    if (!editable && (key === 'escape' || code === 'escape') && panelOpen) {
      event.preventDefault();
      setPanelOpen(false);
    }
  });
}

function windowState() {
  if (fsController && mainWindow && !mainWindow.isDestroyed()) {
    const st = fsController.getState();
    return { maximized: st.maximized, fullscreen: st.fullscreen, fsBarVisible: st.fsBarVisible };
  }
  return {
    maximized: !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized()),
    fullscreen: !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()),
    fsBarVisible: true,
  };
}

function scheduleBoundsSave() {
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(() => {
    boundsSaveTimer = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      fullscreenLib.saveWindowBounds(windowBoundsFile(), mainWindow);
    }
  }, 400);
}

function createWindow() {
  normalizeSettings();
  panelOpen = false;
  appliedCssKey = null;
  appliedCss = '';
  cssSeq = 0;
  extDocGen = 0;
  extApplied.clear();
  failCount = 0;
  pendingService = null;
  lastMediaState = null;
  if (failTimer) {
    clearTimeout(failTimer);
    failTimer = null;
  }
  const startService = startServiceId();
  navState = {
    service: startService,
    url: SERVICES[startService].url,
    title: '',
    canGoBack: false,
    canGoForward: false,
    loading: true,
  };

  const surface = settingsSurface();
  const savedBounds = fullscreenLib.validateBounds(
    fullscreenLib.readSavedBounds(windowBoundsFile()),
    screen,
    1000,
    680
  );

  const windowOptions = {
    width: (savedBounds && savedBounds.width) || 1440,
    height: (savedBounds && savedBounds.height) || 920,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    frame: false,
    title: 'Sonora',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    backgroundColor: surface,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'shell-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };
  if (savedBounds && typeof savedBounds.x === 'number' && typeof savedBounds.y === 'number') {
    windowOptions.x = savedBounds.x;
    windowOptions.y = savedBounds.y;
  }

  mainWindow = new BrowserWindow(windowOptions);

  // The local shell is not allowed to navigate away or open windows.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());

  fsController = fullscreenLib.attachFullscreenController(mainWindow, {
    onState: (state) => {
      if (state.fullscreen && panelOpen) closePanelIfOpen();
      layoutSiteView();
      sendToShell('sonora:window-state', {
        maximized: state.maximized,
        fullscreen: state.fullscreen,
        fsBarVisible: state.fsBarVisible,
      });
    },
  });

  createSiteView();

  mainWindow.loadFile(path.join(__dirname, 'shell.html')).catch(() => {});

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  mainWindow.on('resize', () => {
    layoutSiteView();
    scheduleBoundsSave();
  });
  mainWindow.on('move', scheduleBoundsSave);

  mainWindow.on('close', () => {
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer);
      boundsSaveTimer = null;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      fullscreenLib.saveWindowBounds(windowBoundsFile(), mainWindow);
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    sendToShell('sonora:window-state', windowState());
    sendToShell('sonora:settings', settings);
    sendToShell('sonora:extensions', extensionState());
    sendToShell('sonora:panel-state', { open: panelOpen });
    sendToShell('sonora:discord-status', discordRpc.getStatus());
    sendToShell('sonora:fck-status', fckStatus());
    pushNav({});
  });

  registerKeys(mainWindow.webContents);
  registerKeys(siteView.webContents);

  mainWindow.on('closed', () => {
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer);
      boundsSaveTimer = null;
    }
    if (failTimer) {
      clearTimeout(failTimer);
      failTimer = null;
    }
    if (siteView && !siteView.webContents.isDestroyed()) {
      try {
        siteView.webContents.close();
      } catch {}
    }
    fsController = null;
    mainWindow = null;
    siteView = null;
    siteSession = null;
    appliedCssKey = null;
    appliedCss = '';
    extApplied.clear();
    editableByWc.clear();
    panelOpen = false;
    lastMediaState = null;
  });
}

/* ------------------------------------------------------------------ */
/* Custom links + installing extensions (file picker / by URL)         */
/* ------------------------------------------------------------------ */

const MAX_EXT_BYTES = 512 * 1024;

function openCustomUrl(raw) {
  if (!siteView || siteView.webContents.isDestroyed()) return { ok: false, error: 'Нет активной страницы' };
  let text = String(raw || '').trim();
  if (!text) return { ok: false, error: 'Введите ссылку' };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: 'Некорректная ссылка' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'Поддерживаются только http(s)-ссылки' };
  }
  closePanelIfOpen();
  if (failTimer) {
    clearTimeout(failTimer);
    failTimer = null;
  }
  failCount = 0;
  const target = url.toString();
  const hostService = serviceFromUrl(target);
  pendingService = hostService || null;
  navState = { ...navState, url: target, service: hostService || navState.service, loading: true, title: '' };
  pushNav({ loading: true, title: '' });
  siteView.webContents.loadURL(target).catch(() => {});
  return { ok: true, url: target };
}

function storeExtensionCode(code, label) {
  if (typeof code !== 'string' || !code.trim()) throw new Error('Пустой файл');
  if (Buffer.byteLength(code, 'utf8') > MAX_EXT_BYTES) throw new Error('Файл больше 512 КБ');
  const parsed = extensionsLib.parseExtension(code, label || 'extension.sonora.js');
  const targetName = `${parsed.id}.sonora.js`;
  const dir = extensionsLib.ensureExtensionsDir(extensionsDir());
  let existing = [];
  try {
    existing = extensionsLib.loadExtensions(dir);
  } catch {}
  for (const ext of existing) {
    if (ext && !ext.error && ext.id === parsed.id && ext.file !== targetName) {
      try {
        fs.unlinkSync(path.join(dir, path.basename(ext.file)));
      } catch {}
    }
  }
  fs.writeFileSync(path.join(dir, targetName), code, 'utf8');
  return extensionsLib.publicExtension({ ...parsed, file: targetName });
}

function finishExtensionInstall(installed, errors) {
  if (installed.length) {
    const nextExt = { ...(settings.extensions || {}) };
    for (const ext of installed) nextExt[ext.id] = true;
    settings = saveSettings({ ...settings, extensions: nextExt });
    normalizeSettings();
    sendToShell('sonora:settings', settings);
    reloadExtensions(false);
    reloadExtensionsOnPage();
  }
  return {
    ok: installed.length > 0 && errors.length === 0,
    installed,
    errors,
    settings,
    extensions: extensionState(),
  };
}

async function installExtensionFiles(paths) {
  const installed = [];
  const errors = [];
  for (const p of Array.isArray(paths) ? paths : []) {
    const name = path.basename(String(p));
    try {
      const stat = fs.statSync(p);
      if (!stat.isFile()) throw new Error('Не файл');
      if (stat.size > MAX_EXT_BYTES) throw new Error('Файл больше 512 КБ');
      const code = fs.readFileSync(p, 'utf8');
      installed.push(storeExtensionCode(code, name));
    } catch (err) {
      errors.push(`${name}: ${(err && err.message) || err}`);
    }
  }
  return finishExtensionInstall(installed, errors);
}

async function fetchLimitedText(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Некорректная ссылка');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Поддерживаются только http(s)-ссылки');
  }
  let res;
  try {
    res = await net.fetch(u.toString(), { redirect: 'follow' });
  } catch (err) {
    throw new Error(`Не удалось загрузить: ${(err && err.message) || err}`);
  }
  if (!res.ok) throw new Error(`Сервер ответил ${res.status}`);
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared && declared > MAX_EXT_BYTES) throw new Error('Файл больше 512 КБ');
  if (!res.body || typeof res.body.getReader !== 'function') {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_EXT_BYTES) throw new Error('Файл больше 512 КБ');
    return buf.toString('utf8');
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_EXT_BYTES) {
        try {
          await reader.cancel();
        } catch {}
        throw new Error('Файл больше 512 КБ');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
  return Buffer.concat(chunks).toString('utf8');
}

/* ------------------------------------------------------------------ */
/* IPC (local shell only)                                              */
/* ------------------------------------------------------------------ */

function setupIpc() {
  const fromShell = (event) =>
    !!(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);

  ipcMain.handle('sonora:get-bootstrap', (event) => {
    if (!fromShell(event)) return null;
    return {
      settings,
      themes: THEMES,
      defaultTheme: DEFAULT_THEME,
      styles: STYLES,
      defaultStyle: DEFAULT_STYLE,
      services: publicServices(),
      serviceIds: SERVICE_IDS,
      icons: iconsLib.getIconsSync(),
      extensions: extensionState(),
      topBarHeight: TOP_BAR_HEIGHT,
      panelWidth: PANEL_WIDTH,
      fsPeekHeight: fullscreenLib.FS_PEEK_HEIGHT,
      nav: navState,
      version: app.getVersion(),
      discord: discordRpc.getStatus(),
      fck: fckStatus(),
      windowState: windowState(),
    };
  });

  ipcMain.handle('sonora:set-settings', (event, patch) => {
    if (!fromShell(event)) return settings;
    return applySettingsPatch(patch);
  });

  ipcMain.handle('sonora:set-extension', (event, payload) => {
    if (!fromShell(event) || !payload || typeof payload !== 'object') {
      return { settings, extensions: extensionState() };
    }
    const id = typeof payload.id === 'string' ? payload.id.slice(0, 96) : '';
    if (!id) return { settings, extensions: extensionState() };
    const nextEnabled = !!payload.enabled;
    settings = saveSettings({
      ...settings,
      extensions: { ...(settings.extensions || {}), [id]: nextEnabled },
    });
    normalizeSettings();
    sendToShell('sonora:settings', settings);
    reloadExtensionsOnPage();
    return { settings, extensions: extensionState() };
  });

  ipcMain.handle('sonora:refresh-extensions', (event) => {
    if (!fromShell(event)) return extensionState();
    reloadExtensions(false);
    reloadExtensionsOnPage();
    return extensionState();
  });

  ipcMain.handle('sonora:open-extensions-folder', (event) => {
    if (!fromShell(event)) return false;
    const dir = extensionsLib.ensureExtensionsDir(extensionsDir());
    shell.openPath(dir).catch(() => {});
    return true;
  });

  ipcMain.on('sonora:flags', (event) => {
    let trusted = false;
    try {
      if (siteView && !siteView.webContents.isDestroyed() && event.sender === siteView.webContents) trusted = true;
      else if (siteSession && event.sender.session === siteSession) trusted = true;
    } catch {}
    event.returnValue = trusted ? siteFlagsPayload() : null;
  });

  // Синхронная выдача данных FckCensor при загрузке страницы Яндекс Музыки.
  ipcMain.on('sonora:fckcensor', (event) => {
    let trusted = false;
    try {
      trusted = isSiteSender(event.sender);
    } catch {}
    if (!trusted || !settings.fckCensor) {
      event.returnValue = null;
      return;
    }
    event.returnValue = buildFckPayload();
  });

  // Фокус в текстовом поле (preload.cjs / shell-preload.cjs) — для Esc в fullscreen.
  ipcMain.on('sonora:focus-editable', (event, value) => {
    try {
      const trusted =
        (mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents) ||
        isSiteSender(event.sender);
      if (!trusted) return;
      if (value) editableByWc.set(event.sender.id, true);
      else editableByWc.set(event.sender.id, false);
    } catch {}
  });

  // Метаданные текущего трека из preload.cjs (только страницы сервисов).
  ipcMain.on('sonora:media-state', (event, raw) => {
    let trusted = false;
    try {
      trusted = isSiteSender(event.sender);
    } catch {}
    if (!trusted) return;
    const state = sanitizeMediaState(raw);
    if (!state) return;
    lastMediaState = state;
    updateDiscordPresence();
  });

  ipcMain.handle('sonora:window', (event, action) => {
    if (!fromShell(event) || !mainWindow || mainWindow.isDestroyed()) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'fullscreen') {
      if (fsController) fsController.toggle();
      else mainWindow.setFullScreen(!mainWindow.isFullScreen());
    } else if (action === 'close') mainWindow.close();
  });

  ipcMain.handle('sonora:fullscreen', (event, action) => {
    if (!fromShell(event) || !mainWindow || mainWindow.isDestroyed() || !fsController) return windowState();
    if (action === 'enter') fsController.setFullscreen(true);
    else if (action === 'exit') fsController.setFullscreen(false);
    else if (action === 'toggle') fsController.toggle();
    layoutSiteView();
    return windowState();
  });

  // Показ/скрытие выпадающей верхней панели в полноэкранном режиме.
  ipcMain.handle('sonora:fullscreen-bar', (event, visible) => {
    if (!fromShell(event) || !fsController) return windowState();
    fsController.setBarVisible(!!visible);
    layoutSiteView();
    return windowState();
  });

  ipcMain.handle('sonora:window-state', (event) => {
    if (!fromShell(event)) return { maximized: false, fullscreen: false, fsBarVisible: true };
    return windowState();
  });

  ipcMain.handle('sonora:panel', (event, payload) => {
    if (!fromShell(event)) return false;
    return setPanelOpen(!!(payload && payload.open));
  });

  ipcMain.handle('sonora:navigate', (event, action) => {
    if (!fromShell(event)) return;
    if (normalizeServiceId(action) || ['back', 'forward', 'reload', 'stop'].includes(action)) {
      navigateSite(action);
    }
  });

  ipcMain.handle('sonora:open-external', (event) => {
    if (!fromShell(event) || !siteView || siteView.webContents.isDestroyed()) return;
    const url = siteView.webContents.getURL() || currentServiceUrl();
    if (/^https?:\/\//i.test(url)) {
      try {
        shell.openExternal(url);
      } catch {}
    }
  });

  // Безопасное открытие http(s)-ссылки в системном браузере (поддержка автора, GitHub и т.п.).
  ipcMain.handle('sonora:open-link', (event, raw) => {
    if (!fromShell(event)) return false;
    const url = String(raw || '').trim();
    if (!/^https?:\/\//i.test(url) || url.length > 1024) return false;
    try {
      shell.openExternal(url);
      return true;
    } catch {
      return false;
    }
  });

  // «Войти через браузер» для YouTube Music (shell.openExternal).
  ipcMain.handle('sonora:browser-login', (event, service) => {
    if (!fromShell(event)) return false;
    if (normalizeServiceId(service) !== 'ytmusic') return false;
    try {
      shell.openExternal(YTM_BROWSER_LOGIN_URL);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('sonora:icons', async (event) => {
    if (!fromShell(event)) return null;
    try {
      return await iconsLib.getIcons();
    } catch {
      return iconsLib.getIconsSync();
    }
  });

  ipcMain.handle('sonora:discord-status', (event) => {
    if (!fromShell(event)) return null;
    return discordRpc.getStatus();
  });

  ipcMain.handle('sonora:fck-status', (event) => {
    if (!fromShell(event)) return null;
    return fckStatus();
  });

  ipcMain.handle('sonora:fck-refresh', async (event) => {
    if (!fromShell(event)) return null;
    return ensureFckCensor({ force: true, push: true });
  });

  ipcMain.handle('sonora:open-url', (event, raw) => {
    if (!fromShell(event)) return { ok: false, error: 'Нет доступа' };
    return openCustomUrl(raw);
  });

  ipcMain.handle('sonora:install-extension-file', async (event) => {
    if (!fromShell(event) || !mainWindow || mainWindow.isDestroyed()) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Установить дополнение Sonora',
      buttonLabel: 'Установить',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Дополнения Sonora (*.sonora.js)', extensions: ['sonora.js', 'js'] },
        { name: 'Все файлы', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths.length) {
      return { ok: false, canceled: true, installed: [], errors: [], settings, extensions: extensionState() };
    }
    return installExtensionFiles(res.filePaths);
  });

  ipcMain.handle('sonora:install-extension-url', async (event, raw) => {
    if (!fromShell(event)) return null;
    const installed = [];
    const errors = [];
    try {
      const code = await fetchLimitedText(raw);
      installed.push(storeExtensionCode(code, 'extension.sonora.js'));
    } catch (err) {
      errors.push((err && err.message) || String(err));
    }
    return finishExtensionInstall(installed, errors);
  });

  ipcMain.handle('sonora:nav-state', (event) => {
    if (!fromShell(event)) return navState;
    pushNav({});
    return navState;
  });

  ipcMain.handle('sonora:media', (event, action) => {
    if (!fromShell(event)) return;
    sendMedia(action);
  });
}

/* ------------------------------------------------------------------ */
/* App lifecycle                                                       */
/* ------------------------------------------------------------------ */

function buildUserAgent() {
  const chrome = process.versions.chrome || '130.0.0.0';
  let platformToken = 'Windows NT 10.0; Win64; x64';
  if (process.platform === 'darwin') platformToken = 'Macintosh; Intel Mac OS X 10_15_7';
  else if (process.platform !== 'win32') platformToken = 'X11; Linux x86_64';
  return `Mozilla/5.0 (${platformToken}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`;
}

function buildClientHints() {
  const chrome = process.versions.chrome || '156.0.0.0';
  const major = String(chrome).split('.')[0] || '156';
  const platform = process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : 'Linux';
  const platformVersion = platform === 'Windows' ? '10.0.0' : platform === 'macOS' ? '14.0.0' : '6.0.0';
  const arch = process.arch === 'arm64' ? 'arm' : 'x86';
  return {
    chrome,
    major,
    platform,
    platformVersion,
    arch,
    secChUa: `"Not:A-Brand";v="8", "Chromium";v="${major}", "Google Chrome";v="${major}"`,
    fullVersionList: `"Not:A-Brand";v="8.0.0.0", "Chromium";v="${chrome}", "Google Chrome";v="${chrome}"`,
  };
}

// Chromium's default Client Hints in Electron announce only "Chromium", which
// makes Google sign-in treat the embedded view as an unsupported browser. Send
// the same low/high-entropy hints as desktop Chrome; preload.cjs mirrors them
// in navigator.userAgentData.
function installClientHints(ses) {
  const hints = buildClientHints();
  const ua = buildUserAgent();
  ses.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
    const headers = details.requestHeaders;
    const https = details.url.startsWith('https://');
    let hasUa = false;
    let hasChUa = false;
    let hasChMobile = false;
    let hasChPlatform = false;
    for (const key of Object.keys(headers)) {
      const name = key.toLowerCase();
      if (name === 'user-agent') {
        hasUa = true;
        headers[key] = ua;
      } else if (name === 'sec-ch-ua') {
        hasChUa = true;
        headers[key] = hints.secChUa;
      } else if (name === 'sec-ch-ua-mobile') {
        hasChMobile = true;
        headers[key] = '?0';
      } else if (name === 'sec-ch-ua-platform') {
        hasChPlatform = true;
        headers[key] = `"${hints.platform}"`;
      } else if (name === 'sec-ch-ua-platform-version') headers[key] = `"${hints.platformVersion}"`;
      else if (name === 'sec-ch-ua-arch') headers[key] = `"${hints.arch}"`;
      else if (name === 'sec-ch-ua-bitness') headers[key] = '"64"';
      else if (name === 'sec-ch-ua-model') headers[key] = '""';
      else if (name === 'sec-ch-ua-full-version') headers[key] = `"${hints.chrome}"`;
      else if (name === 'sec-ch-ua-full-version-list') headers[key] = hints.fullVersionList;
      else if (name === 'sec-ch-ua-wow64') headers[key] = '?0';
    }
    // Main-frame navigations in Electron arrive without low-entropy Client
    // Hints; add Chrome's defaults so the very first document request also
    // looks like desktop Chrome (for example on accounts.google.com).
    if (https) {
      if (!hasUa) headers['User-Agent'] = ua;
      if (!hasChUa) headers['sec-ch-ua'] = hints.secChUa;
      if (!hasChMobile) headers['sec-ch-ua-mobile'] = '?0';
      if (!hasChPlatform) headers['sec-ch-ua-platform'] = `"${hints.platform}"`;
    }
    callback({ cancel: false, requestHeaders: headers });
  });
}

let widevinePromise = null;

function warmUpWidevine() {
  if (widevinePromise) return widevinePromise;
  if (!components || typeof components.whenReady !== 'function') {
    widevinePromise = Promise.resolve(false);
    return widevinePromise;
  }
  // castLabs Electron (ECS) installs and updates the Widevine CDM through the
  // Chromium component updater. It is required for Spotify Web Player playback.
  widevinePromise = components
    .whenReady()
    .then(() => true)
    .catch((err) => {
      console.warn('[sonora] Widevine CDM is unavailable:', (err && err.message) || err);
      return false;
    });
  return widevinePromise;
}

async function waitForWidevine(timeoutMs = 15000) {
  const ready = warmUpWidevine();
  const timeout = new Promise((resolve) => setTimeout(() => resolve(false), timeoutMs));
  return Promise.race([ready, timeout]);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    // Present the embedded Chromium as a standard desktop Chrome so the music
    // services serve their normal desktop UI inside the WebContentsView.
    app.userAgentFallback = buildUserAgent();

    const userData = app.getPath('userData');
    // Иконки (локальные/кэш из userData), FckCensor-кэш и Discord RPC.
    iconsLib.initIcons(userData, { fetchImpl: (url, options) => net.fetch(url, options) });
    fckLib.initFckCensor(userData);
    fckLib.setFetchImpl((url, options) => net.fetch(url, options));
    try {
      discordRpc.initDiscordRpc({ onStatus: (status) => sendToShell('sonora:discord-status', status) });
      discordRpc.configure(discordConfig());
    } catch {}

    // Start/await the Widevine CDM component before the first window so DRM
    // playback (Spotify) is ready; startup continues if downloading fails.
    await waitForWidevine(15000);
    if (process.platform === 'win32') {
      try {
        app.setAppUserModelId('app.sonora.yandexmusic');
      } catch {}
    }
    Menu.setApplicationMenu(null);
    reloadExtensions(false);
    setupIpc();
    createWindow();

    // Докачиваем удалённые иконки (если заданы URL) и присылаем shell обновление.
    iconsLib
      .getIcons()
      .then((icons) => sendToShell('sonora:icons', icons))
      .catch(() => {});

    if (settings.discordRpc) applyDiscordConfigure();
    if (settings.fckCensor) ensureFckCensor({ force: false, push: false }).catch(() => {});

    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) createWindow();
    });
  });
}

app.on('before-quit', () => {
  if (boundsSaveTimer) {
    clearTimeout(boundsSaveTimer);
    boundsSaveTimer = null;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    fullscreenLib.saveWindowBounds(windowBoundsFile(), mainWindow);
  }
  try {
    discordRpc.shutdown();
  } catch {}
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
