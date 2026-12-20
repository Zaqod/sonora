'use strict';

// ============================================================================
// Sonora — локальный блокировщик рекламы (best-effort, отключаемый).
//
// Сетевой уровень: отменяет запросы к рекламным/трекерным хостам и путям
// (прероллы/мидроллы, рекламные пиксели, аудио-реклама) для Яндекс Музыки,
// YouTube Music, SoundCloud, Spotify и VK Музыки.
// Важно: авторизация (passport/oauth/accounts/login/id), API плейлистов и
// аудио-CDNone/обложки НИКОГДА не блокируются (см. isServiceCritical).
// Рекламу, которую сервис склеивает на своей стороне с аудиопотоком, сетевой
// фильтр не убирает — для Spotify/SoundCloud/YTM есть page-level обход в
// preload.cjs. DRM, подписки и ограничения сервисов не обходятся.
//
// Тумблеры: settings.adBlock (глобально) и settings.adblockOff[service]
// («Отключить блокировщик для этой вкладки»).
// Отладка: переменная окружения SONORA_ADBLOCK_DEBUG=1.
// ============================================================================

const { SERVICE_IDS, serviceFromUrl } = require('./services.cjs');

function adblockDebugEnabled() {
  return process.env.SONORA_ADBLOCK_DEBUG === '1';
}

function debugLog(...args) {
  if (!adblockDebugEnabled()) return;
  try {
    console.debug('[sonora:adblock]', ...args);
  } catch {}
}

// Сторонние аналитические/телеметрические хосты (настройка «Фильтр запросов»).
const PRIVACY_HOSTS = /(^|\.)(mc\.yandex\.ru|yandexadexchange\.net|an\.yandex\.ru|metrika\.yandex\.ru|google-analytics\.com|doubleclick\.net)$/i;

// Правила рекламы по сервисам. hosts — точные домены/поддомены, urlPatterns —
// регулярные выражения по полному URL.
const SERVICE_AD_RULES = {
  yandex: {
    hosts: [
      'an.yandex.ru',
      'ads.yandex.ru',
      'adfox.ru',
      'adfox.yandex.ru',
      'yandexadexchange.net',
      'awaps.yandex.net',
      'banners.yandex.ru',
      'advertising.yandex.ru',
    ],
    urlPatterns: [
      /^https:\/\/music\.yandex\.[a-z.]+\/(?:ads?|advert)(?:\/|\?|$)/i,
      /^https:\/\/music\.yandex\.[a-z.]+\/handlers\/(?:ads?|advert)(?:\.jsx|\/|\?|$)/i,
    ],
  },
  ytmusic: {
    hosts: [
      'doubleclick.net',
      'googlesyndication.com',
      'googleadservices.com',
      'adservice.google.com',
      'ads.youtube.com',
      'www.googleadservices.com',
    ],
    urlPatterns: [
      /^https:\/\/(?:music\.|www\.|m\.)?youtube\.com\/(?:api\/stats\/ads|pagead|get_midroll|ptracking\?(?:[^#]*&)?ad(?:format|_type|=)|youtubei\/v1\/ads|youtubei\/v1\/player\/ad)/i,
      /^https:\/\/(?:music\.|www\.)?youtube\.com\/youtubei\/v1\/player\?(?:[^#]*&)?adformat=/i,
      /^https:\/\/music\.youtube\.com\/(?:api\/stats\/ads|youtubei\/v1\/log_event\?(?:[^#]*&)?ad(?:format|_type)=)/i,
    ],
  },
  soundcloud: {
    hosts: ['adserver.soundcloud.com', 'ads.soundcloud.com', 'promoted.soundcloud.com'],
    urlPatterns: [
      /^https:\/\/(?:www\.|m\.)?soundcloud\.com\/(?:ads?|promoted|audio\/ads)(?:\/|\?|$)/i,
      /^https:\/\/api-v2\.soundcloud\.com\/[^?#]*\/(?:ads?|promoted)(?:\/|\?|$)/i,
    ],
  },
  spotify: {
    hosts: [
      'ads.spotify.com',
      'adeventtracker.spotify.com',
      'ads-fa.spotify.com',
      'audio-ads.spotify.com',
      'adserver.spotify.com',
      'ads-api.spotify.com',
    ],
    urlPatterns: [
      /^https:\/\/(?:spclient\.wg\.|api\.|open\.)?spotify\.com\/(?:ad-logic|ads?)(?:\/|\?|$)/i,
    ],
  },
  vk: {
    hosts: ['ad.mail.ru', 'ads.vk.com', 'ad.vk.com', 'advertising.vk.com', 'ads.vk.ru', 'ad.vk.ru'],
    urlPatterns: [
      /^https:\/\/(?:www\.|m\.)?vk\.(?:com|ru)\/(?:ads?|ads_light|advert)(?:\/|\?|$)/i,
      /^https:\/\/api\.vk\.com\/method\/ads(?:\.|\?|$)/i,
    ],
  },
};

// Page-level селекторы рекламных блоков (используются preload.cjs и site-css.cjs).
const PAGE_AD_SELECTORS = {
  yandex: [
    '[class*="AdvertBanner"]',
    '[class*="AdBanner"]',
    '[class*="PromoBanner"]',
    '[class*="advert-banner"]',
  ],
  ytmusic: [
    'ytmusic-ad-slot-renderer',
    'ytmusic-companion-slot-renderer',
    'ytmusic-ad-renderer',
    'ytmusic-brand-video-shelf-renderer',
    'ytmusic-brand-video-singleton-renderer',
    'ytd-banner-promo-renderer',
    'ytd-statement-banner-renderer',
    '#masthead-ad',
    '#player-ads',
  ],
  soundcloud: [
    '.promoBanner',
    '.adBanner',
    '.m-adBanner',
    '.frontHero__adContainer',
    '[class*="promoBanner"]',
    '[class*="adBanner"]',
  ],
  spotify: [
    '[data-testid="ad-billboard"]',
    '[data-testid="advertisement"]',
    '[data-testid="ad-entity-container"]',
    '[data-testid="ad-fallback"]',
  ],
  vk: [
    '[class*="ads_banner"]',
    '[class*="AdsBanner"]',
    '[class*="ad_banner"]',
    '[class*="AdvertBanner"]',
  ],
};

function hostMatches(host, list) {
  const h = String(host || '').toLowerCase();
  return (list || []).some((entry) => h === entry || h.endsWith(`.${entry}`));
}

// Критичные адреса, которые блокировщик не должен трогать никогда:
// авторизация/OAuth, API плейлистов/метаданных, аудио-CDNone и обложки.
function isServiceCritical(url) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    return true;
  }
  const host = parsed.hostname.toLowerCase();
  const pathAndQuery = parsed.pathname + parsed.search;

  // Авторизация и согласия.
  if (/(^|\.)(passport|oauth|login|id|accounts|consent)\./i.test(host)) return true;

  // API сервисов: защищаем всё, кроме явных рекламных ручек.
  if (
    /^(?:api-v2\.soundcloud\.com|api\.spotify\.com|spclient\.wg\.spotify\.com|api\.vk\.com|api\.music\.yandex\.(?:net|ru))$/i.test(host)
  ) {
    const adPath = /^\/(?:ad-logic|ads?)(?:\.|\/|\?|$)|^\/method\/ads(?:\.|\?|$)/i.test(pathAndQuery);
    return !adPath;
  }

  // Сама веб-страница сервиса: не трогаем ничего, кроме рекламных путей.
  if (/^music\.yandex\./i.test(host)) {
    return !/^\/(?:ads?|advert)(?:\.|\/|\?|$)|^\/handlers\/(?:ads?|advert)(?:\.jsx|\.|\/|\?|$)/i.test(pathAndQuery);
  }
  if (/^(?:music\.|www\.|m\.)?youtube\.com$/i.test(host)) {
    return !/^\/(?:api\/stats\/ads|pagead|get_midroll|ptracking|youtubei\/v1\/(?:ads|player\/ad|player\?))/i.test(pathAndQuery);
  }
  if (/^(?:www\.|m\.)?soundcloud\.com$/i.test(host)) {
    return !/^\/(?:ads?|promoted|audio\/ads)(?:\/|\?|$)/i.test(pathAndQuery);
  }
  if (/^(?:open\.)?spotify\.com$/i.test(host)) {
    return !/^\/(?:ad-logic|ads?)(?:\/|\?|$)/i.test(pathAndQuery);
  }
  if (/^(?:(?:www|m)\.)?vk\.(?:com|ru)$/i.test(host)) {
    return !/^\/(?:ads?|ads_light|advert)(?:\/|\?|$)/i.test(pathAndQuery);
  }

  // CDN обложек/аудио.
  if (
    /(^|\.)(avatars\.yandex\.net|strm\.yandex\.net|sndcdn\.com|scdn\.co|spotifycdn\.com|googlevideo\.com|googleusercontent\.com|userapi\.com|vk-cdn\.net|vkuseraudio\.net)$/i.test(
      host
    )
  ) {
    return true;
  }
  return false;
}

// Возвращает id сервиса, к правилам которого относится рекламный URL, или null.
function matchAdRule(url) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  for (const id of SERVICE_IDS) {
    const rule = SERVICE_AD_RULES[id];
    if (!rule) continue;
    if (hostMatches(parsed.hostname, rule.hosts)) return id;
    if (rule.urlPatterns.some((re) => re.test(parsed.href))) return id;
  }
  return null;
}

function isAdUrl(url) {
  try {
    if (isServiceCritical(url)) return false;
  } catch {
    return false;
  }
  return matchAdRule(url) !== null;
}

function isPrivacyUrl(url) {
  try {
    const parsed = new URL(String(url || ''));
    return PRIVACY_HOSTS.test(parsed.hostname);
  } catch {
    return false;
  }
}

// Включён ли блокировщик для конкретной вкладки-сервиса.
function isAdblockEnabledFor(settings, serviceId) {
  if (!settings || !settings.adBlock) return false;
  const off = settings.adblockOff || {};
  if (serviceId && off[serviceId] === true) return false;
  return true;
}

// Главная проверка для session.webRequest.onBeforeRequest.
//   url      — адрес запроса;
//   settings — текущие настройки;
//   service  — сервис вкладки, из которой пришёл запрос (или null/'web').
// Если сервис вкладки известен, тумблер «Отключить блокировщик для этой
// вкладки» (settings.adblockOff[service]) уважается для всех её запросов;
// иначе сервис определяется по правилу, которому соответствует рекламный URL.
function shouldBlockRequest(url, { settings, service } = {}) {
  if (!settings) return false;
  if (settings.privacyFilter && isPrivacyUrl(url)) {
    debugLog('blocked (privacy)', url);
    return true;
  }
  const ruleService = matchAdRule(url);
  if (!ruleService) return false;
  const effective = SERVICE_IDS.includes(service) ? service : ruleService;
  if (!isAdblockEnabledFor(settings, effective)) {
    debugLog('allowed (off for tab)', effective, url);
    return false;
  }
  debugLog('blocked (ad)', effective, url);
  return true;
}

// Сервис по URL запроса (для логов/отладки).
function adServiceFromUrl(url) {
  return serviceFromUrl(url);
}

module.exports = {
  PRIVACY_HOSTS,
  SERVICE_AD_RULES,
  PAGE_AD_SELECTORS,
  hostMatches,
  isServiceCritical,
  matchAdRule,
  isAdUrl,
  isPrivacyUrl,
  isAdblockEnabledFor,
  shouldBlockRequest,
  adServiceFromUrl,
  adblockDebugEnabled,
  debugLog,
};
