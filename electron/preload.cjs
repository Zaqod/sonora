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

// ============================================================================
// Site preload для сервисов Sonora (Яндекс Музыка, YouTube Music, SoundCloud,
// Spotify, VK Музыка). Работает в sandboxed WebContentsView с contextIsolation;
// страница не получает Node/Electron API.
//
// Здесь живут только page-level best-effort адаптеры:
//  - клики по кнопкам плеера (медиа-клавиши / Ctrl+←→);
//  - скрытие cookie-баннеров OneTrust (SoundCloud/Spotify);
//  - скрытие рекламных блоков и промо-элементов по флагам из main
//    (`sonora:flags`), с проверкой текста/атрибутов и откатом при выключении;
//  - FckCensor-адаптер для music.yandex.* (main world, по данным FckCensorData);
//  - сбор метаданных текущего трека (MediaSession + DOM-fallback) и отправка
//    их в main для Discord Rich Presence.
//
// Визуальное оформление инжектится из main.cjs через insertCSS (user origin)
// и не зависит от CSP страницы.
// ============================================================================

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
    // VK Музыка
    '[class*="AudioPlayer"] [class*="play"]',
    '[class*="music_player"] [class*="play"]',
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
    // VK Музыка
    '[class*="AudioPlayer"] [class*="next"]',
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
    // VK Музыка
    '[class*="AudioPlayer"] [class*="prev"]',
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
/* Контекст сервиса и флаги из main                                    */
/* ------------------------------------------------------------------ */

const SERVICE_HOST_RULES = [
  ['yandex', /^music\.yandex\.(?:ru|com|kz|by|uz)$/i],
  ['ytmusic', /^music\.youtube\.com$/i],
  ['soundcloud', /^(?:(?:www|m)\.)?soundcloud\.com$/i],
  ['spotify', /^open\.spotify\.com$/i],
  ['vk', /^(?:(?:www|m)\.)?vk\.(?:com|ru)$/i],
];

function detectSiteService() {
  try {
    const host = String(location.hostname || '').toLowerCase();
    for (const [id, re] of SERVICE_HOST_RULES) {
      if (re.test(host)) return id;
    }
  } catch {}
  return '';
}

// Сервис определяется по адресу самой страницы: всплывающие окна входа и
// произвольные сайты получают пустой service и не затрагиваются адаптерами.
const siteService = detectSiteService();

let siteFlags = {
  adBlock: false,
  adblockOff: {},
  promoCleanup: false,
  fckCensor: false,
  adSelectors: {},
  promo: {},
};

try {
  const initial = ipcRenderer.sendSync('sonora:flags');
  if (initial && typeof initial === 'object') siteFlags = { ...siteFlags, ...initial };
} catch {}

function adblockActive() {
  if (!siteService || !siteFlags.adBlock) return false;
  const off = siteFlags.adblockOff || {};
  return off[siteService] !== true;
}

function promoActive() {
  return !!(siteService && siteFlags.promoCleanup);
}

function fckCensorActive() {
  return siteService === 'yandex' && !!siteFlags.fckCensor;
}

/* ------------------------------------------------------------------ */
/* Adblock (page-level, best-effort, отключаемый)                      */
/* ------------------------------------------------------------------ */

let ytAdAccelerated = false;
let ytAdVideos = [];
let soundCloudAdSkipAt = 0;
let spotifyAdEpisode = false;
let spotifyAdSkipAt = 0;
const adHidden = [];
const promoHidden = [];

function compactList(list) {
  if (list.length < 500) return;
  let write = 0;
  for (let i = 0; i < list.length; i++) {
    const el = list[i];
    let connected = false;
    try {
      connected = !!(el && el.isConnected);
    } catch {}
    if (connected) list[write++] = el;
  }
  list.length = write;
}

function hideWithMarker(el, list, cls) {
  try {
    if (!el || !el.style || el.__sonoraHiddenKind) return false;
    el.__sonoraHiddenKind = cls;
    el.__sonoraPrevDisplay = el.style.getPropertyValue('display');
    el.__sonoraPrevDisplayPriority = el.style.getPropertyPriority('display');
    el.style.setProperty('display', 'none', 'important');
    el.classList.add(cls);
    if (list) list.push(el);
    return true;
  } catch {
    return false;
  }
}

function restoreHiddenList(list) {
  for (let i = list.length - 1; i >= 0; i--) {
    const el = list[i];
    try {
      if (!el) continue;
      const cls = el.__sonoraHiddenKind;
      if (cls) el.classList.remove(cls);
      if (el.style) {
        el.style.removeProperty('display');
        if (el.__sonoraPrevDisplay) {
          el.style.setProperty('display', el.__sonoraPrevDisplay, el.__sonoraPrevDisplayPriority || '');
        }
      }
      delete el.__sonoraHiddenKind;
      delete el.__sonoraPrevDisplay;
      delete el.__sonoraPrevDisplayPriority;
    } catch {}
  }
  list.length = 0;
}

function hideAdNode(el) {
  compactList(adHidden);
  return hideWithMarker(el, adHidden, 'sonora-ad-hidden');
}

function hidePromoNode(el) {
  compactList(promoHidden);
  return hideWithMarker(el, promoHidden, 'sonora-promo-hidden');
}

function isNodeVisible(el) {
  try {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  } catch {
    return false;
  }
}

// YouTube Music: рекламные ролики идут через тот же <video>, что и музыка.
// Best-effort: жмём «Пропустить» или ускоряем рекламный ролик в mute; после
// рекламы возвращаем звук и скорость. Аудио-CDN и DRM не затрагиваются.
function cleanYtMusicAds() {
  const player = document.querySelector('#movie_player');
  const adShowing = !!(player && player.classList.contains('ad-showing'));
  if (adShowing) {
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
      if (btn && isNodeVisible(btn)) {
        try {
          btn.click();
        } catch {}
        break;
      }
    }
    for (const video of document.querySelectorAll('#movie_player video')) {
      try {
        if (video.duration && isFinite(video.duration) && video.duration > 0 && video.readyState >= 1) {
          if (!video.__sonoraAdActive) {
            video.__sonoraAdActive = true;
            video.__sonoraAdPrevMuted = video.muted;
            video.__sonoraAdPrevRate = video.playbackRate;
            if (!ytAdVideos.includes(video)) ytAdVideos.push(video);
          }
          video.muted = true;
          video.playbackRate = 16;
          ytAdAccelerated = true;
        }
      } catch {}
    }
  } else if (ytAdAccelerated || ytAdVideos.length) {
    restoreYtMusicAds();
  }
}

function restoreYtMusicAds() {
  for (const video of ytAdVideos) {
    try {
      if (!video || !video.__sonoraAdActive) continue;
      video.muted = !!video.__sonoraAdPrevMuted;
      if (video.playbackRate > 1) video.playbackRate = video.__sonoraAdPrevRate || 1;
      delete video.__sonoraAdActive;
      delete video.__sonoraAdPrevMuted;
      delete video.__sonoraAdPrevRate;
    } catch {}
  }
  ytAdVideos = [];
  ytAdAccelerated = false;
}

// SoundCloud: скрываем баннеры и, если в плеере рекламный трек, жмём «next».
function cleanSoundCloudAds() {
  const badge = document.querySelector('.playbackSoundBadge__titleLink, .playbackSoundBadge__title');
  if (!badge) return;
  const text = (badge.textContent || '').trim();
  if (!/^(advertisement|реклама)\b/i.test(text) && !/\/ad\//.test(badge.getAttribute('href') || '')) return;
  const now = Date.now();
  if (now - soundCloudAdSkipAt <= 3000) return;
  soundCloudAdSkipAt = now;
  const next = document.querySelector('.playControls__next, button.playControls__next');
  if (next && !next.disabled) {
    try {
      next.click();
    } catch {}
  }
}

// Spotify: реклама приходит с серверной склейкой в аудиопоток/EME, поэтому
// локально вырезать её нельзя. Best-effort: пока в интерфейсе виден рекламный
// маркер (или в плеере подпись «Реклама»/«Advertisement»), жмём «следующий
// трек» и глушим медиа-элементы; после рекламы возвращаем звук. DRM, подписка
// и ограничения сервиса не обходятся — это честное ограничение.
function spotifyAdCreativeSeen(el, now) {
  try {
    if (!el || !el.isConnected) return false;
    if (!el.__sonoraAdFirstSeen) el.__sonoraAdFirstSeen = now;
    // Элемент, который мы сами скрыли, считаем признаком рекламы не дольше 20 с.
    if (el.classList.contains('sonora-ad-hidden')) return now - el.__sonoraAdFirstSeen < 20000;
    return true;
  } catch {
    return false;
  }
}

function cleanSpotifyAds() {
  const now = Date.now();
  const markers = [
    '[data-testid="ad-billboard"]',
    '[data-testid="advertisement"]',
    '[data-testid="ad-entity-container"]',
    '[data-testid="ad-fallback"]',
  ];
  let adActive = false;
  for (const sel of markers) {
    let nodes;
    try {
      nodes = document.querySelectorAll(sel);
    } catch {
      continue;
    }
    for (const el of nodes) {
      if (spotifyAdCreativeSeen(el, now)) adActive = true;
      hideAdNode(el);
    }
  }
  try {
    const labelEl = document.querySelector(
      '[data-testid="context-item-info-title"], [data-testid="now-playing-widget"] [data-testid="context-item-link"]'
    );
    const label = labelEl ? (labelEl.textContent || '').trim() : '';
    if (/^(advertisement|реклама)$/i.test(label)) adActive = true;
  } catch {}

  if (adActive) {
    if (!spotifyAdEpisode) {
      spotifyAdEpisode = true;
      if (now - spotifyAdSkipAt > 2500) {
        spotifyAdSkipAt = now;
        const next = document.querySelector('[data-testid="control-button-skip-forward"]');
        if (next && !next.disabled && next.getAttribute('aria-disabled') !== 'true') {
          try {
            next.click();
          } catch {}
        }
      }
    }
    for (const el of document.querySelectorAll('audio, video')) {
      try {
        if (!el.__sonoraAdMuted) {
          el.__sonoraAdMuted = true;
          el.__sonoraAdPrevMuted = el.muted;
          el.muted = true;
        }
      } catch {}
    }
  } else if (spotifyAdEpisode) {
    spotifyAdEpisode = false;
    restoreSpotifyAdMute();
  }
}

function restoreSpotifyAdMute() {
  for (const el of document.querySelectorAll('audio, video')) {
    try {
      if (el.__sonoraAdMuted) {
        el.muted = !!el.__sonoraAdPrevMuted;
        delete el.__sonoraAdMuted;
        delete el.__sonoraAdPrevMuted;
      }
    } catch {}
  }
}

function cleanAds() {
  if (!adblockActive()) return;
  const selectors = (siteFlags.adSelectors && siteFlags.adSelectors[siteService]) || [];
  for (const sel of selectors) {
    let nodes;
    try {
      nodes = document.querySelectorAll(sel);
    } catch {
      continue;
    }
    for (const el of nodes) hideAdNode(el);
  }
  if (siteService === 'ytmusic') cleanYtMusicAds();
  else if (siteService === 'soundcloud') cleanSoundCloudAds();
  else if (siteService === 'spotify') cleanSpotifyAds();
}

function restoreAdState() {
  restoreHiddenList(adHidden);
  if (ytAdAccelerated || ytAdVideos.length) restoreYtMusicAds();
  if (spotifyAdEpisode) spotifyAdEpisode = false;
  restoreSpotifyAdMute();
}

/* ------------------------------------------------------------------ */
/* Scoped-очистка «Установить приложение» и промо (promoCleanup)       */
/* ------------------------------------------------------------------ */

const promoRulesCache = new Map();

function getPromoRules() {
  if (promoRulesCache.has(siteService)) return promoRulesCache.get(siteService);
  const raw = siteFlags.promo && siteFlags.promo[siteService];
  let rules = null;
  if (raw && typeof raw === 'object') {
    const patterns = [];
    for (const item of Array.isArray(raw.textPatterns) ? raw.textPatterns : []) {
      if (!item || typeof item.source !== 'string') continue;
      try {
        patterns.push(new RegExp(item.source, /^[a-z]*$/i.test(String(item.flags || '')) ? item.flags : 'i'));
      } catch {}
    }
    rules = {
      selectors: Array.isArray(raw.selectors) ? raw.selectors.filter((s) => typeof s === 'string') : [],
      textCandidates: Array.isArray(raw.textCandidates) ? raw.textCandidates.filter((s) => typeof s === 'string') : [],
      textPatterns: patterns,
      checkGrid: !!raw.checkGrid,
    };
  }
  promoRulesCache.set(siteService, rules);
  return rules;
}

const PROMO_SKIP_TAGS = new Set(['html', 'body', 'main', 'head', 'script', 'style', 'link', 'meta', 'noscript']);
const PROMO_TEXT_MAX = 240;

function promoTextMatches(el, patterns) {
  let text = '';
  try {
    text = el.textContent || '';
  } catch {
    return false;
  }
  if (!text || text.length > PROMO_TEXT_MAX) return false;
  const norm = text.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!norm) return false;
  for (const re of patterns) {
    try {
      if (re.test(norm)) return true;
    } catch {}
  }
  return false;
}

// Для Spotify дополнительно убеждаемся, что кандидат — не сетка треков,
// альбомов или результатов поиска (иначе можно случайно скрыть контент).
function isSpotifyGridLike(el) {
  try {
    if (!el || el.nodeType !== 1) return true;
    const tag = el.tagName ? el.tagName.toLowerCase() : '';
    if (tag === 'main' || tag === 'html' || tag === 'body') return true;
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (role === 'grid' || role === 'gridcell' || role === 'row' || role === 'feed' || role === 'main') return true;
    const tid = (el.getAttribute('data-testid') || '').toLowerCase();
    const cls = typeof el.className === 'string' ? el.className : '';
    const looksPromo = /banner|promo|upsell|install|download/.test(tid + ' ' + cls);
    if (looksPromo) return false;
    if (tag === 'section') return true;
    if (/grid|tracklist|section-container|search-results|home-section/.test(tid)) return true;
    if (el.id && /^(searchResults|searchPage|homePage|main|searchResultsContainer)$/i.test(el.id)) return true;
    if (el.querySelector('main, [role="main"], [role="grid"], [data-testid="tracklist-row"], [role="row"]')) return true;
    const rows = el.querySelectorAll('[data-testid="tracklist-row"], [role="row"], [role="gridcell"], [data-testid="grid"]');
    if (rows.length >= 2) return true;
  } catch {
    return true;
  }
  return false;
}

function cleanPromoByText(rules) {
  if (!rules || !rules.textPatterns.length) return;
  for (const sel of rules.textCandidates) {
    let nodes;
    try {
      nodes = document.querySelectorAll(sel);
    } catch {
      continue;
    }
    let checked = 0;
    for (const el of nodes) {
      if (++checked > 600) break;
      if (!el || el.nodeType !== 1) continue;
      const tag = el.tagName ? el.tagName.toLowerCase() : '';
      if (PROMO_SKIP_TAGS.has(tag)) continue;
      if (el.__sonoraHiddenKind) continue;
      if (!promoTextMatches(el, rules.textPatterns)) continue;
      if (rules.checkGrid) {
        if (isSpotifyGridLike(el)) continue;
      } else if (el.querySelector('main, [role="main"], [role="grid"], [data-testid="tracklist-row"]')) {
        continue;
      }
      hidePromoNode(el);
    }
  }
}

function cleanPromo() {
  if (!promoActive()) return;
  const rules = getPromoRules();
  if (!rules) return;
  // Точные селекторы дублируют CSS из site-css.cjs и работают даже там, где
  // стили ещё не применились (например, в момент SPA-перерисовки).
  for (const sel of rules.selectors) {
    let nodes;
    try {
      nodes = document.querySelectorAll(sel);
    } catch {
      continue;
    }
    for (const el of nodes) {
      if (rules.checkGrid && isSpotifyGridLike(el)) continue;
      hidePromoNode(el);
    }
  }
  cleanPromoByText(rules);
}

function restorePromoState() {
  restoreHiddenList(promoHidden);
}

/* ------------------------------------------------------------------ */
/* Планировщик page-level очистки (MutationObserver + fallback)        */
/* ------------------------------------------------------------------ */

const CLEAN_INTERVAL_MS = 1000;
const PERIODIC_TICK_MS = 1600;
let cleanupTimer = null;
let lastCleanupAt = 0;
let periodicTimer = null;
let mutationObserver = null;

function runPageCleanup() {
  try {
    if (siteFlags.adBlock && siteService) cleanAds();
  } catch {}
  try {
    if (siteFlags.promoCleanup && siteService) cleanPromo();
  } catch {}
}

function scheduleCleanup(delay = 350) {
  if (!siteService) return;
  if (cleanupTimer) return;
  const minNext = lastCleanupAt + CLEAN_INTERVAL_MS;
  const wait = Math.max(delay, minNext - Date.now(), 0);
  cleanupTimer = setTimeout(() => {
    cleanupTimer = null;
    lastCleanupAt = Date.now();
    runPageCleanup();
  }, wait);
}

function startPageGuards() {
  if (!siteService) return;
  if (adblockActive() || promoActive()) runPageCleanup();
  if (!periodicTimer && (siteFlags.adBlock || siteFlags.promoCleanup)) {
    periodicTimer = setInterval(runPageCleanup, PERIODIC_TICK_MS);
  }
  if (!mutationObserver) {
    try {
      mutationObserver = new MutationObserver(() => {
        if (!siteService) return;
        if (!adblockActive() && !promoActive()) return;
        scheduleCleanup();
      });
      mutationObserver.observe(document.documentElement || document, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'data-testid', 'aria-hidden'],
      });
    } catch {}
  }
}

function applyFlags(next) {
  const prev = siteFlags;
  siteFlags = { ...siteFlags, ...next };
  if (!siteService) return;

  const adWas = !!(prev.adBlock && !(prev.adblockOff && prev.adblockOff[siteService] === true));
  const adNow = adblockActive();
  const promoWas = !!prev.promoCleanup;
  const promoNow = promoActive();

  if (adWas && !adNow) restoreAdState();
  if (promoWas && !promoNow) restorePromoState();

  if (adNow || promoNow) {
    startPageGuards();
    scheduleCleanup(60);
  } else if (periodicTimer) {
    clearInterval(periodicTimer);
    periodicTimer = null;
  }
}

ipcRenderer.on('sonora:flags', (_e, next) => {
  if (!next || typeof next !== 'object') return;
  applyFlags(next);
});

/* ------------------------------------------------------------------ */
/* FckCensor (main world, только music.yandex.*)                        */
/* ------------------------------------------------------------------ */

let fckCtor = null;

function runFckCensorInMainWorld(payload) {
  try {
    if (!payload || !payload.ok || typeof payload.src !== 'string' || !payload.data) return false;
    if (!contextBridge || typeof contextBridge.executeInMainWorld !== 'function') return false;
    if (!fckCtor) fckCtor = new Function(`return (${payload.src});`)();
    if (typeof fckCtor !== 'function') return false;
    contextBridge.executeInMainWorld({ func: fckCtor, args: [payload] });
    return true;
  } catch {
    return false;
  }
}

function injectFckCensorFromMain() {
  if (!fckCensorActive()) return;
  let payload = null;
  try {
    payload = ipcRenderer.sendSync('sonora:fckcensor');
  } catch {}
  if (payload && payload.ok) runFckCensorInMainWorld(payload);
}

ipcRenderer.on('sonora:fckcensor', (_e, payload) => {
  if (!fckCensorActive()) return;
  if (payload && payload.ok) runFckCensorInMainWorld(payload);
});

/* ------------------------------------------------------------------ */
/* Медиа-метаданные для Discord Rich Presence                          */
/* ------------------------------------------------------------------ */

// DOM-fallback на случай, если сервис не заполняет navigator.mediaSession.
const MEDIA_DOM = {
  yandex: {
    title: [
      '[class*="VibePlayerbarTrackName_trackNameText"]',
      '[class*="PlaylistPlayingBar_title"]',
      '[class*="PlayerBarDesktop"] [class*="Meta_title"]',
    ],
    artist: [
      '[class*="PlaylistPlayingBar_artist"]',
      '[class*="PlayerBarDesktop"] [class*="Meta_artists"]',
      '[class*="PlayerBarDesktop"] [class*="Meta_link"]',
    ],
    artwork: ['[class*="VibePlayerBar"] img[class*="AlbumCover_cover"]', '[class*="PlayerBarDesktop"] img'],
  },
  ytmusic: {
    title: ['ytmusic-player-bar .title', 'ytmusic-player-bar [class*="title"]'],
    artist: ['ytmusic-player-bar .byline a', 'ytmusic-player-bar .byline'],
    artwork: ['ytmusic-player-bar img'],
  },
  soundcloud: {
    title: ['.playbackSoundBadge__titleLink', '.playbackSoundBadge__title'],
    artist: ['.playbackSoundBadge__lightLink'],
    artwork: ['.playbackSoundBadge__avatar span', '.playbackSoundBadge__avatar img'],
  },
  spotify: {
    title: ['[data-testid="context-item-info-title"]'],
    artist: ['[data-testid="context-item-info-subtitles"]', '[data-testid="context-item-info-artist"]'],
    artwork: ['[data-testid="cover-art-image"]', '[data-testid="now-playing-widget"] img'],
  },
  vk: {
    title: [],
    artist: [],
    artwork: [],
  },
};

function extractCssUrl(value) {
  if (!value || typeof value !== 'string') return '';
  const m = value.match(/url\((['"]?)(.*?)\1\)/);
  return m ? m[2] : '';
}

function firstDomText(selectors) {
  for (const sel of selectors || []) {
    let nodes;
    try {
      nodes = document.querySelectorAll(sel);
    } catch {
      continue;
    }
    for (const el of nodes) {
      let text = '';
      try {
        text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      } catch {}
      if (text) return text;
    }
  }
  return '';
}

function firstDomArtwork(selectors) {
  for (const sel of selectors || []) {
    let nodes;
    try {
      nodes = document.querySelectorAll(sel);
    } catch {
      continue;
    }
    for (const el of nodes) {
      let src = '';
      try {
        if (el.tagName === 'IMG') src = el.currentSrc || el.src || '';
        if (!src) src = extractCssUrl(getComputedStyle(el).backgroundImage);
        if (!src) src = extractCssUrl(el.getAttribute('style') || '');
      } catch {}
      if (src && /^https?:\/\//i.test(src)) return src;
    }
  }
  return '';
}

function cleanMediaText(value, max) {
  const text = String(value == null ? '' : value)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function pickMediaElement() {
  let best = null;
  try {
    for (const el of document.querySelectorAll('audio, video')) {
      if (!el) continue;
      // Рекламный ролик YouTube Music не должен попадать в статус.
      if (siteService === 'ytmusic' && el.closest && el.closest('#movie_player.ad-showing')) continue;
      const playing = !el.paused && !el.ended;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const score = (playing ? 1000 : 0) + (dur > 0 ? 100 : 0) + (el.currentTime > 1 ? 10 : 0) + (dur > 30 ? 1 : 0);
      if (!best || score > best.score) best = { el, score };
    }
  } catch {}
  return best ? best.el : null;
}

function collectMediaState() {
  if (!siteService) return null;
  let ms = null;
  try {
    ms = (typeof navigator !== 'undefined' && navigator.mediaSession) || null;
  } catch {}
  const meta = ms && ms.metadata ? ms.metadata : null;

  let title = meta && typeof meta.title === 'string' ? meta.title : '';
  let artist = meta && typeof meta.artist === 'string' ? meta.artist : '';
  let artwork = '';
  if (meta && meta.artwork && meta.artwork.length) {
    for (let i = meta.artwork.length - 1; i >= 0; i--) {
      let src = '';
      try {
        src = meta.artwork[i] && meta.artwork[i].src;
      } catch {}
      if (typeof src === 'string' && /^https?:\/\//i.test(src) && src.length <= 500) {
        artwork = src;
        break;
      }
    }
  }

  const dom = MEDIA_DOM[siteService];
  if (dom && (!title || !artist || !artwork)) {
    if (!title) title = firstDomText(dom.title);
    if (!artist) artist = firstDomText(dom.artist);
    if (!artwork) artwork = firstDomArtwork(dom.artwork);
  }
  title = cleanMediaText(title, 140);
  artist = cleanMediaText(artist, 140);
  if (siteService === 'ytmusic' && /•/.test(artist)) artist = cleanMediaText(artist.split('•')[0], 140);
  if (!artwork || artwork.length > 500 || !/^https?:\/\//i.test(artwork)) artwork = '';

  const mediaEl = pickMediaElement();
  const duration = mediaEl && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? Math.floor(mediaEl.duration) : 0;
  let position = mediaEl && Number.isFinite(mediaEl.currentTime) && mediaEl.currentTime > 0 ? Math.floor(mediaEl.currentTime) : 0;

  let msState = 'none';
  try {
    msState = ms && ms.playbackState ? String(ms.playbackState) : 'none';
  } catch {}
  let playing = msState === 'playing';
  let paused = msState === 'paused';
  if (!playing && !paused && mediaEl) {
    playing = !mediaEl.paused && !mediaEl.ended && mediaEl.readyState >= 2;
    paused = !!title && mediaEl.paused && !mediaEl.ended && mediaEl.currentTime > 0.5;
  }
  if (playing) {
    paused = false;
  } else if (!title) {
    paused = false;
  }
  if (!duration) position = Math.min(Math.max(position, 0), 24 * 3600);
  else position = Math.min(Math.max(position, 0), duration);
  if (!playing && !paused) position = 0;

  return {
    service: siteService,
    title,
    artist,
    artwork,
    playing: !!playing,
    paused: !!paused,
    position: position || 0,
    duration: duration || 0,
  };
}

let lastMediaKey = '';
let lastMediaSentAt = 0;
let mediaTimer = null;

function mediaKeyOf(state) {
  return [state.title, state.artist, state.artwork, state.playing ? 1 : 0, state.paused ? 1 : 0, state.duration].join('\x1f');
}

function reportMedia(force = false) {
  if (!siteService) return;
  let state = null;
  try {
    state = collectMediaState();
  } catch {}
  if (!state) return;
  const now = Date.now();
  const key = mediaKeyOf(state);
  const changed = key !== lastMediaKey;
  if (!force && !changed) {
    // Пока играет — раз в ~4.5 с обновляем позицию (перемотка/дрейф таймкодов).
    if (!(state.playing && !state.paused)) return;
    if (now - lastMediaSentAt < 4500) return;
  }
  lastMediaKey = key;
  lastMediaSentAt = now;
  try {
    ipcRenderer.send('sonora:media-state', state);
  } catch {}
}

function startMediaReporting() {
  if (!siteService || mediaTimer) return;
  reportMedia(true);
  mediaTimer = setInterval(() => reportMedia(false), 1500);
}

ipcRenderer.on('sonora:media-refresh', () => reportMedia(true));

/* ------------------------------------------------------------------ */
/* Фокус в полях ввода (для Esc в полноэкранном режиме)                */
/* ------------------------------------------------------------------ */

function isEditableElement(target) {
  try {
    if (!target || target.nodeType !== 1) return false;
    const tag = String(target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (target.isContentEditable) return true;
    const ce = target.getAttribute && target.getAttribute('contenteditable');
    return ce === '' || ce === 'true' || ce === 'plaintext-only';
  } catch {
    return false;
  }
}

function sendEditable(value) {
  try {
    ipcRenderer.send('sonora:focus-editable', !!value);
  } catch {}
}

// ---------------------------------------------------------------------------
// Инициализация page-level адаптеров. Всё в try/catch: ошибка любого модуля
// не должна ломать страницу сервиса.
// ---------------------------------------------------------------------------
try {
  if (fckCensorActive()) injectFckCensorFromMain();
} catch {}

try {
  startMediaReporting();
} catch {}

try {
  startPageGuards();
} catch {}

try {
  document.addEventListener(
    'focusin',
    (e) => sendEditable(isEditableElement(e.target)),
    true
  );
  document.addEventListener(
    'focusout',
    () => {
      setTimeout(() => sendEditable(isEditableElement(document.activeElement)), 0);
    },
    true
  );
} catch {}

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
      if (isEditableElement(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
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
      scheduleCleanup(60);
    },
    { once: true }
  );
} else {
  scheduleCookieDismiss();
  scheduleCleanup(60);
}
