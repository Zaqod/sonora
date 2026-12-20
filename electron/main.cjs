const { app, BrowserWindow, WebContentsView, session, shell, ipcMain, Menu, components, net, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { loadSettings, saveSettings } = require('./settings.cjs');
const { THEMES, DEFAULT_THEME, STYLES, DEFAULT_STYLE } = require('./palettes.cjs');
const { buildSiteCss } = require('./site-css.cjs');
const extensionsLib = require('./extensions.cjs');

const SERVICES = {
  yandex: { label: 'Яндекс Музыка', url: 'https://music.yandex.ru/' },
  ytmusic: { label: 'YouTube Music', url: 'https://music.youtube.com/' },
  soundcloud: { label: 'SoundCloud', url: 'https://soundcloud.com/' },
  spotify: { label: 'Spotify', url: 'https://open.spotify.com/' },
};
const SERVICE_IDS = Object.keys(SERVICES);
const DEFAULT_SERVICE = 'yandex';
const PARTITION = 'persist:sonora-yandex';

// Local shell geometry (the shell also reads these values via bootstrap IPC).
const TOP_BAR_HEIGHT = 52;
const PANEL_WIDTH = 380;

// Only block standalone analytics/telemetry hosts. Requests required by the
// music services themselves are not intercepted. This is best-effort and
// cannot guarantee absence of service-side telemetry controlled by the service.
const BLOCKED_HOSTS = /(^|\.)(mc\.yandex\.ru|yandexadexchange\.net|an\.yandex\.ru|metrika\.yandex\.ru|google-analytics\.com|doubleclick\.net)$/i;

// Best-effort local ad filter (toggle: settings.adBlock). It cancels known
// ad-serving requests of the streaming services without touching the services'
// playback APIs, DRM or account/subscription limits. Ads that the service
// stitches into the same audio/API request as regular playback may still play;
// in that case the toggle can be turned off.
const AD_HOSTS = /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google\.com|ads\.spotify\.com|adeventtracker\.spotify\.com|ads-fa\.spotify\.com|audio-ads\.spotify\.com|adserver\.soundcloud\.com|ads\.soundcloud\.com)$/i;
const AD_URL_PATTERNS = [
  /^https:\/\/(?:spclient\.wg\.|api\.|open\.)?spotify\.com\/(?:ad-logic|ads?)(?:\/|$|\?)/i,
  /^https:\/\/(?:music\.|www\.)?youtube\.com\/(?:api\/stats\/ads|pagead|get_midroll|ptracking\?.*ad|youtubei\/v1\/ads)/i,
  /^https:\/\/(?:music\.|www\.)?youtube\.com\/youtubei\/v1\/player\/ad/i,
  /^https:\/\/(?:www\.|m\.)?soundcloud\.com\/(?:ads?|promoted|audio\/ads)(?:\/|$|\?)/i,
];

// Hosts that may open an in-app popup (login / OAuth flows). Everything else
// opened with window.open goes to the system browser.
const POPUP_HOSTS = /(^|\.)(music\.yandex\.(ru|com|kz|by|uz)|passport\.yandex\.(ru|com)|oauth\.yandex\.(ru|com)|music\.youtube\.com|accounts\.google\.com|accounts\.youtube\.com|myaccount\.google\.com|consent\.google\.com|consent\.youtube\.com|open\.spotify\.com|accounts\.spotify\.com|soundcloud\.com|secure\.soundcloud\.com|facebook\.com|appleid\.apple\.com)$/i;
const SAME_TAB_HOSTS = /^(music\.yandex\.(ru|com|kz|by|uz)|music\.youtube\.com|open\.spotify\.com|soundcloud\.com|www\.soundcloud\.com|m\.soundcloud\.com)$/i;
const SERVICE_URL = /^https:\/\/(music\.(yandex\.[a-z.]+|youtube\.com)|soundcloud\.com|open\.spotify\.com)(\/|$)/i;

let settings = loadSettings();
let mainWindow = null;
let siteView = null;
let siteSession = null;
let panelOpen = false;
let filterInstalled = false;

let appliedCssKey = null;
let appliedCss = '';
let cssSeq = 0;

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

function normalizeSettings() {
  let next = settings;
  if (!THEMES[next.theme]) next = { ...next, theme: DEFAULT_THEME };
  if (!STYLES.includes(next.style)) next = { ...next, style: DEFAULT_STYLE };
  if (!SERVICE_IDS.includes(next.startService)) next = { ...next, startService: DEFAULT_SERVICE };
  if (!next.extensions || typeof next.extensions !== 'object') next = { ...next, extensions: {} };
  settings = next;
}

function startServiceId() {
  return SERVICE_IDS.includes(settings.startService) ? settings.startService : DEFAULT_SERVICE;
}

function settingsSurface() {
  return (THEMES[settings.theme] || THEMES[DEFAULT_THEME]).surface;
}

function isKnownServiceUrl(url) {
  return typeof url === 'string' && SERVICE_URL.test(url);
}

function serviceFromUrl(url) {
  try {
    const host = new URL(url).hostname;
    if (/^music\.youtube\.com$/i.test(host)) return 'ytmusic';
    if (/^music\.yandex\.(ru|com|kz|by|uz)$/i.test(host)) return 'yandex';
    if (/^(soundcloud\.com|www\.soundcloud\.com|m\.soundcloud\.com)$/i.test(host)) return 'soundcloud';
    if (/^open\.spotify\.com$/i.test(host)) return 'spotify';
  } catch {}
  return null;
}

function currentServiceUrl() {
  return (SERVICES[navState.service] || SERVICES[DEFAULT_SERVICE]).url;
}

function sendToShell(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function isAdUrl(url) {
  try {
    const parsed = new URL(url);
    if (AD_HOSTS.test(parsed.hostname)) return true;
  } catch {
    return false;
  }
  return AD_URL_PATTERNS.some((re) => re.test(url));
}

function applyRequestFilter(ses) {
  if (filterInstalled) return;
  filterInstalled = true;
  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    let blocked = false;
    try {
      if (settings.privacyFilter && BLOCKED_HOSTS.test(new URL(details.url).hostname)) blocked = true;
    } catch {}
    if (!blocked && settings.adBlock) blocked = isAdUrl(details.url);
    callback({ cancel: blocked });
  });
}

/* ------------------------------------------------------------------ */
/* Layout: local shell top bar + remote WebContentsView below it       */
/* ------------------------------------------------------------------ */

function layoutSiteView() {
  if (!mainWindow || mainWindow.isDestroyed() || !siteView || siteView.webContents.isDestroyed()) return;
  const [width, height] = mainWindow.getContentSize();
  const viewWidth = panelOpen ? Math.max(0, width - PANEL_WIDTH) : width;
  const viewHeight = Math.max(0, height - TOP_BAR_HEIGHT);
  try {
    siteView.setBounds({ x: 0, y: TOP_BAR_HEIGHT, width: viewWidth, height: viewHeight });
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

  if (Object.prototype.hasOwnProperty.call(SERVICES, action)) {
    closePanelIfOpen();
    if (failTimer) {
      clearTimeout(failTimer);
      failTimer = null;
    }
    failCount = 0;
    const target = SERVICES[action].url;
    pendingService = action;
    navState = { ...navState, service: action, loading: true, title: '' };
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
  const css = buildSiteCss(settings.theme, settings);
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
  // Arbitrary http(s) links opened in Sonora are not one of the four
  // services: only extensions that target every service ("all") run there.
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
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function sanitizePatch(patch) {
  const clean = {};
  if (!patch || typeof patch !== 'object') return clean;
  for (const key of ['privacyFilter', 'adBlock', 'compactMode', 'animations']) {
    if (typeof patch[key] === 'boolean') clean[key] = patch[key];
  }
  if (typeof patch.theme === 'string' && Object.prototype.hasOwnProperty.call(THEMES, patch.theme)) {
    clean.theme = patch.theme;
  }
  if (typeof patch.style === 'string' && STYLES.includes(patch.style)) {
    clean.style = patch.style;
  }
  if (typeof patch.startService === 'string' && SERVICE_IDS.includes(patch.startService)) {
    clean.startService = patch.startService;
  }
  return clean;
}

function sendSiteFlags() {
  if (siteView && !siteView.webContents.isDestroyed()) {
    siteView.webContents.send('sonora:flags', { adblock: !!settings.adBlock });
  }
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

  if (styleChanged || themeChanged || prev.animations !== next.animations || prev.adBlock !== next.adBlock) {
    applySiteCss();
  }
  if (prev.adBlock !== next.adBlock) sendSiteFlags();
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

    if ((key === 'escape' || code === 'escape') && panelOpen) {
      event.preventDefault();
      setPanelOpen(false);
    }
  });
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

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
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
  });

  // The local shell is not allowed to navigate away or open windows.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());

  createSiteView();

  mainWindow.loadFile(path.join(__dirname, 'shell.html')).catch(() => {});

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  mainWindow.on('resize', layoutSiteView);
  mainWindow.on('maximize', () => {
    layoutSiteView();
    sendToShell('sonora:window-state', { maximized: true });
  });
  mainWindow.on('unmaximize', () => {
    layoutSiteView();
    sendToShell('sonora:window-state', { maximized: false });
  });
  mainWindow.on('enter-full-screen', layoutSiteView);
  mainWindow.on('leave-full-screen', layoutSiteView);

  mainWindow.webContents.on('did-finish-load', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    sendToShell('sonora:window-state', { maximized: mainWindow.isMaximized() });
    sendToShell('sonora:settings', settings);
    sendToShell('sonora:extensions', extensionState());
    sendToShell('sonora:panel-state', { open: panelOpen });
    pushNav({});
  });

  registerKeys(mainWindow.webContents);
  registerKeys(siteView.webContents);

  mainWindow.on('closed', () => {
    if (failTimer) {
      clearTimeout(failTimer);
      failTimer = null;
    }
    if (siteView && !siteView.webContents.isDestroyed()) {
      try {
        siteView.webContents.close();
      } catch {}
    }
    mainWindow = null;
    siteView = null;
    siteSession = null;
    appliedCssKey = null;
    appliedCss = '';
    extApplied.clear();
    panelOpen = false;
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
      extensions: extensionState(),
      topBarHeight: TOP_BAR_HEIGHT,
      panelWidth: PANEL_WIDTH,
      nav: navState,
    };
  });

  ipcMain.handle('sonora:set-settings', (event, patch) => {
    if (!fromShell(event)) return settings;
    const clean = sanitizePatch(patch);
    if (!Object.keys(clean).length) return settings;
    const prev = settings;
    settings = saveSettings({ ...settings, ...clean });
    normalizeSettings();
    onSettingsChanged(prev, settings);
    return settings;
  });

  ipcMain.handle('sonora:set-extension', (event, payload) => {
    if (!fromShell(event) || !payload || typeof payload !== 'object') {
      return { settings, extensions: extensionState() };
    }
    const id = typeof payload.id === 'string' ? payload.id.slice(0, 96) : '';
    if (!id) return { settings, extensions: extensionState() };
    const prev = settings;
    const nextEnabled = !!payload.enabled;
    settings = saveSettings({
      ...settings,
      extensions: { ...(settings.extensions || {}), [id]: nextEnabled },
    });
    normalizeSettings();
    sendToShell('sonora:settings', settings);
    reloadExtensionsOnPage();
    if (prev.adBlock !== settings.adBlock) sendSiteFlags();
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
    event.returnValue = trusted ? { adblock: !!settings.adBlock } : { adblock: false };
  });

  ipcMain.handle('sonora:window', (event, action) => {
    if (!fromShell(event) || !mainWindow || mainWindow.isDestroyed()) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') mainWindow.close();
  });

  ipcMain.handle('sonora:window-state', (event) => {
    if (!fromShell(event)) return { maximized: false };
    return { maximized: !!(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized()) };
  });

  ipcMain.handle('sonora:panel', (event, payload) => {
    if (!fromShell(event)) return false;
    return setPanelOpen(!!(payload && payload.open));
  });

  ipcMain.handle('sonora:navigate', (event, action) => {
    if (!fromShell(event)) return;
    if (SERVICE_IDS.includes(action) || ['back', 'forward', 'reload', 'stop'].includes(action)) {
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

    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
