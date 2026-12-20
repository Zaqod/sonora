'use strict';

// ============================================================================
// Sonora — единый реестр поддерживаемых сервисов.
// Пять сервисов: Яндекс Музыка, YouTube Music, SoundCloud, Spotify и VK Музыка.
// Канонический id для YouTube Music — `ytmusic`; `ytm` принимается как алиас
// (старые настройки, дополнения и IPC), чтобы ничего не сломать.
// ============================================================================

// Порядок по умолчанию для вкладок, настроек и списка дополнений.
const SERVICE_LIST = [
  {
    id: 'yandex',
    label: 'Яндекс Музыка',
    shortLabel: 'Яндекс',
    url: 'https://music.yandex.ru/',
    color: '#FFDB4D',
    initial: 'Я',
    hosts: ['music.yandex.ru', 'music.yandex.com', 'music.yandex.kz', 'music.yandex.by', 'music.yandex.uz'],
    popupHosts: [
      'music.yandex.ru', 'music.yandex.com', 'music.yandex.kz', 'music.yandex.by', 'music.yandex.uz',
      'passport.yandex.ru', 'passport.yandex.com', 'oauth.yandex.ru', 'oauth.yandex.com',
    ],
    sameTabHosts: ['music.yandex.ru', 'music.yandex.com', 'music.yandex.kz', 'music.yandex.by', 'music.yandex.uz'],
    serviceUrlPattern: /^https:\/\/music\.yandex\.(?:ru|com|kz|by|uz)(?:\/|$)/i,
  },
  {
    id: 'ytmusic',
    aliases: ['ytm'],
    label: 'YouTube Music',
    shortLabel: 'YouTube Music',
    url: 'https://music.youtube.com/',
    color: '#FF0033',
    initial: 'Y',
    hosts: ['music.youtube.com'],
    popupHosts: [
      'music.youtube.com', 'accounts.google.com', 'accounts.youtube.com',
      'myaccount.google.com', 'consent.google.com', 'consent.youtube.com',
    ],
    sameTabHosts: ['music.youtube.com'],
    serviceUrlPattern: /^https:\/\/music\.youtube\.com(?:\/|$)/i,
  },
  {
    id: 'soundcloud',
    label: 'SoundCloud',
    shortLabel: 'SoundCloud',
    url: 'https://soundcloud.com/',
    color: '#FF5500',
    initial: 'S',
    hosts: ['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'],
    popupHosts: ['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com', 'secure.soundcloud.com', 'facebook.com', 'appleid.apple.com'],
    sameTabHosts: ['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'],
    serviceUrlPattern: /^https:\/\/(?:www\.|m\.)?soundcloud\.com(?:\/|$)/i,
  },
  {
    id: 'spotify',
    label: 'Spotify',
    shortLabel: 'Spotify',
    url: 'https://open.spotify.com/',
    color: '#1DB954',
    initial: 'S',
    hosts: ['open.spotify.com'],
    popupHosts: ['open.spotify.com', 'accounts.spotify.com'],
    sameTabHosts: ['open.spotify.com'],
    serviceUrlPattern: /^https:\/\/open\.spotify\.com(?:\/|$)/i,
  },
  {
    id: 'vk',
    label: 'VK Музыка',
    shortLabel: 'VK Музыка',
    url: 'https://vk.com/music',
    color: '#0077FF',
    initial: 'VK',
    hosts: ['vk.com', 'www.vk.com', 'm.vk.com', 'vk.ru', 'www.vk.ru', 'm.vk.ru'],
    popupHosts: ['vk.com', 'www.vk.com', 'm.vk.com', 'vk.ru', 'www.vk.ru', 'm.vk.ru', 'id.vk.com', 'login.vk.com', 'oauth.vk.com'],
    sameTabHosts: ['vk.com', 'www.vk.com', 'm.vk.com', 'vk.ru', 'www.vk.ru', 'm.vk.ru'],
    serviceUrlPattern: /^https:\/\/(?:(?:www|m)\.)?vk\.(?:com|ru)(?:\/|$)/i,
  },
];

const SERVICE_IDS = SERVICE_LIST.map((s) => s.id);
const SERVICES = Object.fromEntries(SERVICE_LIST.map((s) => [s.id, s]));
const DEFAULT_SERVICE = 'yandex';

// Алиасы старых/альтернативных идентификаторов.
const SERVICE_ALIASES = {};
for (const svc of SERVICE_LIST) {
  for (const alias of svc.aliases || []) SERVICE_ALIASES[alias] = svc.id;
}

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hostPattern(hosts) {
  const list = Array.from(new Set((hosts || []).filter(Boolean).map((h) => String(h).toLowerCase())));
  if (!list.length) return /$a/;
  return new RegExp(`(^|\\.)(?:${list.map(escapeRegex).join('|')})$`, 'i');
}

// Регулярные выражения для маршрутизации ссылок и попапов (строятся один раз).
const POPUP_HOSTS = hostPattern(SERVICE_LIST.flatMap((s) => s.popupHosts || []));
const SAME_TAB_HOSTS = hostPattern(SERVICE_LIST.flatMap((s) => s.sameTabHosts || []));
const SERVICE_URL = new RegExp(
  `^(?:${SERVICE_LIST.map((s) => s.serviceUrlPattern.source.replace(/^\^/, '').replace(/\$$/, '')).join('|')})`,
  'i'
);

function normalizeServiceId(value) {
  const raw = String(value == null ? '' : value).trim().toLowerCase();
  if (!raw) return '';
  const id = SERVICE_ALIASES[raw] || raw;
  return Object.prototype.hasOwnProperty.call(SERVICES, id) ? id : '';
}

// Приводит порядок вкладок к полному списку из 5 сервисов:
// присланные валидные id идут первыми, недостающие добавляются в порядке по умолчанию.
function normalizeServiceOrder(value) {
  const out = [];
  for (const item of Array.isArray(value) ? value : []) {
    const id = normalizeServiceId(item);
    if (id && !out.includes(id)) out.push(id);
  }
  for (const id of SERVICE_IDS) {
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

// Нормализует список включённых вкладок. Скрыть все сервисы нельзя:
// если список пуст, остаётся первый сервис из порядка (минимум одна вкладка).
function normalizeEnabledServices(value, order) {
  const fullOrder = normalizeServiceOrder(order);
  const out = [];
  for (const item of Array.isArray(value) ? value : []) {
    const id = normalizeServiceId(item);
    if (id && !out.includes(id)) out.push(id);
  }
  if (!out.length) out.push(fullOrder[0] || DEFAULT_SERVICE);
  // Храним включённые в порядке вкладок.
  return fullOrder.filter((id) => out.includes(id));
}

function serviceFromUrl(url) {
  let host = '';
  try {
    host = new URL(String(url || '')).hostname.toLowerCase();
  } catch {
    return null;
  }
  for (const svc of SERVICE_LIST) {
    if ((svc.hosts || []).some((h) => host === h || host.endsWith(`.${h}`))) return svc.id;
  }
  return null;
}

function isKnownServiceUrl(url) {
  return typeof url === 'string' && SERVICE_URL.test(url);
}

function serviceById(value) {
  const id = normalizeServiceId(value);
  return id ? SERVICES[id] : null;
}

// Метаданные сервисов для shell (без функций/регулярок — только сериализуемые поля).
function publicServices() {
  const out = {};
  for (const svc of SERVICE_LIST) {
    out[svc.id] = {
      id: svc.id,
      label: svc.label,
      shortLabel: svc.shortLabel,
      url: svc.url,
      color: svc.color,
      initial: svc.initial,
      hosts: (svc.hosts || []).slice(),
    };
  }
  return out;
}

module.exports = {
  SERVICE_LIST,
  SERVICE_IDS,
  SERVICES,
  DEFAULT_SERVICE,
  SERVICE_ALIASES,
  POPUP_HOSTS,
  SAME_TAB_HOSTS,
  SERVICE_URL,
  normalizeServiceId,
  normalizeServiceOrder,
  normalizeEnabledServices,
  serviceFromUrl,
  serviceById,
  isKnownServiceUrl,
  publicServices,
};
