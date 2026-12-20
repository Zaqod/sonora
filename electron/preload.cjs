const { contextBridge, ipcRenderer } = require('electron');

// Present the embedded Chromium to Google sign-in as a regular desktop Chrome
// build. main.cjs already sends the Chrome User-Agent and Client Hints headers;
// this patches navigator.userAgentData in the page's main world before page
// scripts run, so accounts.google.com does not reject the sign-in flow as an
// unsupported embedded browser. The browser stays sandboxed and isolated.
(function installChromeClientHints() {
  try {
    if (!contextBridge || typeof contextBridge.executeInMainWorld !== 'function') return;
    const chrome = process.versions.chrome || '156.0.0.0';
    const major = String(chrome).split('.')[0] || '156';
    const platform = process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : 'Linux';
    const platformVersion = platform === 'Windows' ? '10.0.0' : platform === 'macOS' ? '14.0.0' : '6.0.0';
    const arch = process.arch === 'arm64' ? 'arm' : 'x86';
    const brands = [
      { brand: 'Not:A-Brand', version: '8' },
      { brand: 'Chromium', version: major },
      { brand: 'Google Chrome', version: major },
    ];
    const fullVersionList = [
      { brand: 'Not:A-Brand', version: '8.0.0.0' },
      { brand: 'Chromium', version: chrome },
      { brand: 'Google Chrome', version: chrome },
    ];
    const high = {
      architecture: arch,
      bitness: '64',
      brands,
      formFactors: ['Desktop'],
      fullVersion: chrome,
      fullVersionList,
      mobile: false,
      model: '',
      platform,
      platformVersion,
      uaFullVersion: chrome,
      wow64: false,
    };
    // Google's sign-in risk check looks for the standard Chromium/Chrome
    // host object properties (window.chrome.runtime/app/csi/loadTimes). In
    // Electron `window.chrome` exists but is empty, and WebContentsView
    // reports outerWidth/outerHeight as 0, which makes accounts.google.com
    // answer "this browser or app may not be secure" right after the email
    // step. Fill in the same read-only-style Chrome descriptors real Chrome
    // exposes to normal web pages, only on Google/YouTube hosts.
    let chromeCompat = false;
    try {
      chromeCompat = /(^|\.)(google\.com|youtube\.com)$/i.test((typeof location !== 'undefined' && location.hostname) || '');
    } catch {}
    contextBridge.executeInMainWorld({
      func: (meta) => {
        try {
          const dataBrands = meta.brands;
          const dataPlatform = meta.platform;
          const highEntropy = meta.high;
          const data = {
            brands: dataBrands,
            mobile: false,
            platform: dataPlatform,
            getHighEntropyValues(hints) {
              const result = { brands: dataBrands, mobile: false, platform: dataPlatform };
              for (const hint of hints || []) {
                if (Object.prototype.hasOwnProperty.call(highEntropy, hint)) result[hint] = highEntropy[hint];
              }
              return Promise.resolve(result);
            },
            toJSON() {
              return { brands: dataBrands, mobile: false, platform: dataPlatform };
            },
          };
          Object.defineProperty(Navigator.prototype, 'userAgentData', {
            configurable: true,
            enumerable: true,
            get() {
              return data;
            },
          });
        } catch {}
        if (!meta.chromeCompat) return;
        try {
          const c = window.chrome || (window.chrome = {});
          const put = (obj, key, value) => {
            try {
              Object.defineProperty(obj, key, { value, enumerable: true, configurable: true, writable: true });
            } catch {}
          };
          if (!c.runtime || typeof c.runtime !== 'object') {
            put(c, 'runtime', {
              OnInstalledReason: {
                CHROME_UPDATE: 'chrome_update',
                INSTALL: 'install',
                SHARED_MODULE_UPDATE: 'shared_module_update',
                UPDATE: 'update',
              },
              OnRestartRequiredReason: { APP_UPDATE: 'app_update', OS_UPDATE: 'os_update', PERIODIC: 'periodic' },
              PlatformArch: { ARM: 'arm', ARM64: 'arm64', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' },
              PlatformNaclArch: { ARM: 'arm', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' },
              PlatformOs: { ANDROID: 'android', CROS: 'cros', LINUX: 'linux', MAC: 'mac', OPENBSD: 'openbsd', WIN: 'win' },
              RequestUpdateCheckStatus: {
                NO_UPDATE: 'no_update',
                THROTTLED: 'throttled',
                UPDATE_AVAILABLE: 'update_available',
              },
              connect: function connect() {
                return {
                  onConnect: { addListener() {} },
                  onDisconnect: { addListener() {} },
                  onMessage: { addListener() {} },
                  postMessage() {},
                  disconnect() {},
                };
              },
              sendMessage: function sendMessage() {},
            });
          }
          if (!c.app) {
            put(c, 'app', {
              InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
              RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
              getDetails: function getDetails() {
                return null;
              },
              getIsInstalled: function getIsInstalled() {
                return false;
              },
              installState: function installState() {},
              isInstalled: false,
            });
          }
          if (typeof c.csi !== 'function') {
            put(c, 'csi', function csi() {
              try {
                const nav = performance.getEntriesByType('navigation')[0];
                return {
                  onloadT: nav && nav.loadEventEnd ? nav.loadEventEnd : 0,
                  startE: nav && nav.startTime ? nav.startTime : 0,
                  pageT: performance.now(),
                  tran: 15,
                };
              } catch {
                return { onloadT: 0, startE: 0, pageT: 0, tran: 15 };
              }
            });
          }
          if (typeof c.loadTimes !== 'function') {
            put(c, 'loadTimes', function loadTimes() {
              try {
                const nav = performance.getEntriesByType('navigation')[0];
                const t = nav ? nav.startTime : 0;
                return {
                  requestTime: t,
                  startLoadTime: t,
                  commitLoadTime: t,
                  finishDocumentLoadTime: t,
                  finishLoadTime: t,
                  firstPaintTime: t,
                  firstPaintAfterLoadTime: 0,
                  navigationType: (nav && nav.type) || 'Other',
                  wasFetchedViaSpdy: false,
                  wasNpnNegotiated: false,
                  npnNegotiatedProtocol: 'unknown',
                  wasAlternateProtocolAvailable: false,
                  connectionInfo: 'unknown',
                };
              } catch {
                return {};
              }
            });
          }
          // WebContentsView does not expose an outer window size to the page.
          const defineWin = (name, get) => {
            try {
              Object.defineProperty(window, name, { configurable: true, enumerable: true, get });
            } catch {}
          };
          if (!(window.outerWidth > 0)) {
            defineWin('outerWidth', () => window.innerWidth);
          }
          if (!(window.outerHeight > 0)) {
            defineWin('outerHeight', () => window.innerHeight);
          }
        } catch {}
      },
      args: [{ brands, platform, high, chromeCompat }],
    });
  } catch {}
})();

// Site preload for the remote music services (Yandex Music, YouTube Music,
// SoundCloud, Spotify). It runs in a sandboxed WebContentsView with
// contextIsolation; the page itself gets no Node or Electron APIs. Only
// best-effort media-key clicks and a privacy-friendly cookie-banner dismissal
// live here. Visual styling is injected from main.cjs via
// webContents.insertCSS (user origin), which is not subject to page CSP.

// Real selectors of player controls across the supported services.
const MEDIA_SELECTORS = {
  toggle: [
    // Yandex Music (global player + Vibe player)
    'button[class*="VibePlayerControls_playButton"]',
    'button[class*="BaseSonataControlsDesktop_sonataButton"][aria-label="Пауза"]',
    'button[class*="BaseSonataControlsDesktop_sonataButton"][aria-label="Воспроизведение"]',
    // YouTube Music
    '#play-pause-button',
    'button[aria-label="Play"]',
    'button[aria-label="Pause"]',
    // Spotify Web Player
    '[data-testid="control-button-playpause"]',
    // SoundCloud
    'button.playControls__play',
    '.playControls__play',
  ],
  next: [
    // Yandex Music
    'button[class*="VibePlayerControls_skipButton"][aria-label*="Следующ"]',
    'button[class*="BaseSonataControlsDesktop_sonataButton"][aria-label*="Следующ"]',
    // YouTube Music
    '#next-button',
    // Spotify Web Player
    '[data-testid="control-button-skip-forward"]',
    // SoundCloud
    'button.playControls__next',
    '.playControls__next',
  ],
  prev: [
    // Yandex Music
    'button[class*="VibePlayerControls_skipButton"][aria-label*="Предыдущ"]',
    'button[class*="BaseSonataControlsDesktop_sonataButton"][aria-label*="Предыдущ"]',
    // YouTube Music
    '#previous-button',
    // Spotify Web Player
    '[data-testid="control-button-skip-back"]',
    // SoundCloud
    'button.playControls__prev',
    '.playControls__prev',
  ],
};

const MEDIA_LABELS = {
  toggle: /^(пауза|воспроизведение|воспроизвести|запустить|play|pause)$/i,
  next: /^(следующ(ая|ий)\s+(песня|песню|трек)|next(\s+(song|track))?)$/i,
  prev: /^(предыдущ(ая|ий)\s+(песня|песню|трек)|previous(\s+(song|track))?|prev)$/i,
};

function isUsable(el) {
  if (!el || el.disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  try {
    if (!el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  } catch {
    return false;
  }
  return true;
}

function findByLabel(re) {
  const nodes = document.querySelectorAll('button, [role="button"]');
  for (const node of nodes) {
    const label = (node.getAttribute('aria-label') || node.getAttribute('title') || '').trim();
    if (label && re.test(label) && isUsable(node)) return node;
  }
  return null;
}

function clickMedia(action) {
  try {
    const selectors = MEDIA_SELECTORS[action];
    if (!selectors) return false;
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const node of nodes) {
        if (isUsable(node)) {
          node.click();
          return true;
        }
      }
    }
    const fallback = findByLabel(MEDIA_LABELS[action]);
    if (fallback) {
      fallback.click();
      return true;
    }
  } catch {}
  return false;
}

// SoundCloud and Spotify show an optional-cookie consent banner (OneTrust).
// Click its own "Reject all" / "Отклонить все" action locally so the embedded
// player is usable without accepting optional tracking cookies. Required
// cookies and login flows are untouched; if no reject action appears, nothing
// is clicked and the banner can still be handled by the user.
const COOKIE_BANNER_HOSTS = /(^|\.)(soundcloud\.com|spotify\.com)$/i;
const COOKIE_REJECT_LABELS =
  /^(reject all|reject|reject cookies|decline all|отклонить все|отклонить|отказаться от всех)$/i;
let cookieDismissTimer = null;
let cookieDismissTries = 0;

function cookieBannerVisible() {
  try {
    for (const sel of ['#onetrust-banner-sdk', '#onetrust-pc-sdk']) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (cs.display !== 'none' && cs.visibility !== 'hidden' && rect.width > 0 && rect.height > 0) {
        return true;
      }
    }
  } catch {}
  return false;
}

function clickRejectOptionalCookies() {
  try {
    const direct = [
      '#onetrust-reject-all-handler',
      '#ot-pc-refuse-all-handler',
      '#onetrust-pc-reject-all-handler',
    ];
    for (const sel of direct) {
      const btn = document.querySelector(sel);
      if (!btn || !btn.getClientRects().length) continue;
      const cs = getComputedStyle(btn);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      btn.click();
      return true;
    }
    for (const node of document.querySelectorAll('button, [role="button"], a')) {
      if (!node.getClientRects().length) continue;
      const label = (node.innerText || node.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      if (!label || label.length > 40 || !COOKIE_REJECT_LABELS.test(label)) continue;
      node.click();
      return true;
    }
  } catch {}
  return false;
}

function scheduleCookieDismiss() {
  if (!COOKIE_BANNER_HOSTS.test(location.hostname)) return;
  if (cookieDismissTimer) return;
  cookieDismissTries = 0;
  const tick = () => {
    cookieDismissTimer = null;
    cookieDismissTries += 1;
    let clicked = false;
    if (cookieBannerVisible()) clicked = clickRejectOptionalCookies();
    const closed = !cookieBannerVisible();
    const handled = closed && (clicked || document.cookie.indexOf('OptanonAlertBoxClosed') !== -1);
    if (handled || cookieDismissTries >= 14) return;
    cookieDismissTimer = setTimeout(tick, clicked ? 700 : 1200);
  };
  cookieDismissTimer = setTimeout(tick, 700);
}

/* ------------------------------------------------------------------ */
/* Ad filter helpers (best-effort, local, toggle: settings.adBlock)     */
/* ------------------------------------------------------------------ */

let adblockEnabled = false;
let adTimer = null;
let sonoraAdActive = false;
let lastSoundCloudAdSkip = 0;

try {
  const flags = ipcRenderer.sendSync('sonora:flags');
  adblockEnabled = !!(flags && flags.adblock);
} catch {}

function hideNode(el) {
  try {
    if (!el || !el.style) return;
    el.style.setProperty('display', 'none', 'important');
    el.classList.add('sonora-ad-hidden');
  } catch {}
}

function cleanYtMusicAds() {
  // Sponsored shelves / banners / promo dialogs in the YouTube Music UI.
  const adSelectors = [
    'ytmusic-ad-slot-renderer',
    'ytmusic-companion-slot-renderer',
    'ytmusic-ad-renderer',
    'ytmusic-mealbar-promo-renderer',
    'ytmusic-statement-banner-renderer',
    'ytmusic-brand-video-shelf-renderer',
    'ytmusic-brand-video-singleton-renderer',
    'ytd-banner-promo-renderer',
    'ytd-statement-banner-renderer',
    '#masthead-ad',
    '#player-ads',
  ];
  for (const sel of adSelectors) {
    for (const el of document.querySelectorAll(sel)) hideNode(el);
  }
  const player = document.querySelector('#movie_player');
  const adShowing = !!(player && player.classList.contains('ad-showing'));
  if (adShowing) {
    // Click the player's own "Skip ad" button as soon as it appears.
    const skipSelectors = [
      '.ytp-ad-skip-button',
      '.ytp-ad-skip-button-modern',
      '.ytp-skip-ad-button',
      '.ytp-ad-skip-button-container button',
      'button[class*="ytp-ad-skip"]',
      'button[class*="skip-ad"]',
    ];
    for (const sel of skipSelectors) {
      const btn = document.querySelector(sel);
      if (btn && btn.getClientRects().length) {
        try {
          btn.click();
        } catch {}
        break;
      }
    }
    // If an ad video is playing without a skip button, fast-forward it muted
    // so it finishes almost immediately. Restored right after the ad ends.
    for (const video of document.querySelectorAll('#movie_player video')) {
      try {
        if (video.duration && isFinite(video.duration) && video.duration > 0 && video.readyState >= 1) {
          video.muted = true;
          video.playbackRate = 16;
          sonoraAdActive = true;
        }
      } catch {}
    }
  } else if (sonoraAdActive) {
    for (const video of document.querySelectorAll('#movie_player video')) {
      try {
        video.muted = false;
        if (video.playbackRate > 1) video.playbackRate = 1;
      } catch {}
    }
    sonoraAdActive = false;
  }
}

function cleanSpotifyAds() {
  for (const sel of [
    '[data-testid="ad-billboard"]',
    '[data-testid="advertisement"]',
    '[data-testid="ad-entity-container"]',
    '[data-testid="ad-fallback"]',
    '[data-testid="promo-banner"]',
  ]) {
    for (const el of document.querySelectorAll(sel)) hideNode(el);
  }
}

function cleanSoundCloudAds() {
  for (const sel of ['.promoBanner', '.adBanner', '.m-adBanner', '.frontHero__adContainer', '[class*="promoBanner"]', '[class*="adBanner"]']) {
    for (const el of document.querySelectorAll(sel)) hideNode(el);
  }
  const badge = document.querySelector('.playbackSoundBadge__titleLink, .playbackSoundBadge__title');
  if (badge) {
    const text = (badge.textContent || '').trim();
    if (/^(advertisement|реклама)\b/i.test(text) || /\/ad\//.test(badge.getAttribute('href') || '')) {
      const now = Date.now();
      if (now - lastSoundCloudAdSkip > 3000) {
        lastSoundCloudAdSkip = now;
        const next = document.querySelector('.playControls__next, button.playControls__next');
        if (next && !next.disabled) {
          try {
            next.click();
          } catch {}
        }
      }
    }
  }
}

function runAdCleanup() {
  if (!adblockEnabled) return;
  try {
    const host = location.hostname;
    if (/(^|\.)music\.youtube\.com$/i.test(host)) cleanYtMusicAds();
    else if (/(^|\.)spotify\.com$/i.test(host)) cleanSpotifyAds();
    else if (/(^|\.)soundcloud\.com$/i.test(host)) cleanSoundCloudAds();
  } catch {}
}

function scheduleAdCleanup() {
  if (adTimer) return;
  adTimer = setInterval(runAdCleanup, 1200);
  runAdCleanup();
}

ipcRenderer.on('sonora:flags', (_e, flags) => {
  adblockEnabled = !!(flags && flags.adblock);
  if (adblockEnabled) scheduleAdCleanup();
});

ipcRenderer.on('sonora:media', (_e, action) => {
  if (action === 'toggle' || action === 'next' || action === 'prev') clickMedia(action);
});

// Fallback media-key handling and Ctrl+Arrow hotkeys. Main.cjs handles media
// keys via before-input-event and calls preventDefault (so this listener does
// not fire twice); this listener still covers environments where the key
// reaches the page directly, and handles Ctrl+Arrow for non-editable targets.
window.addEventListener(
  'keydown',
  (e) => {
    try {
      const target = e.target;
      const tag = target && target.tagName ? String(target.tagName).toLowerCase() : '';
      const editable =
        tag === 'input' || tag === 'textarea' || tag === 'select' || !!(target && target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (editable) return;
        e.preventDefault();
        clickMedia(e.key === 'ArrowRight' ? 'next' : 'prev');
        return;
      }

      if (e.key === 'MediaPlayPause') {
        e.preventDefault();
        clickMedia('toggle');
      } else if (e.key === 'MediaTrackNext') {
        e.preventDefault();
        clickMedia('next');
      } else if (e.key === 'MediaTrackPrevious') {
        e.preventDefault();
        clickMedia('prev');
      }
    } catch {}
  },
  true
);

if (document.readyState === 'loading') {
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      scheduleCookieDismiss();
      if (adblockEnabled) scheduleAdCleanup();
    },
    { once: true }
  );
} else {
  scheduleCookieDismiss();
  if (adblockEnabled) scheduleAdCleanup();
}
