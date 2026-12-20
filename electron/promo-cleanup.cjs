'use strict';

// ============================================================================
// Sonora — scoped-очистка «Установить приложение» и промо-баннеров.
//
// Правила применяются только к DOM соответствующего сервиса (пять сервисов:
// yandex, ytmusic, soundcloud, spotify, vk). Точные селекторы + проверка
// текста/атрибутов; для Spotify дополнительно проверяется, что найденный
// элемент не является контейнером сетки (иначе можно случайно скрыть список
// треков/альбомов). Тумблер: settings.promoCleanup.
//
// main.cjs отдаёт этот конфиг в preload.cjs (page-level очистка) и в
// site-css.cjs (CSS-скрытие). Все селекторы должны быть валидными CSS.
// ============================================================================

const { SERVICE_IDS } = require('./services.cjs');

// Текстовые шаблоны «установить/скачать приложение», «открыть в приложении»,
// промо-апсейлы. Проверка идёт по нормализованному тексту (нижний регистр).
const PROMO_TEXT_PATTERNS = {
  yandex: [
    /установить\s+приложение/i,
    /скачать\s+приложение/i,
    /открыть\s+в\s+приложении/i,
    /приложение\s+яндекс\s+музык/i,
    /яндекс\s+музыка\s+в\s+вашем\s+смартфоне/i,
  ],
  ytmusic: [
    /установить\s+приложение/i,
    /скачать\s+приложение/i,
    /открыть\s+в\s+приложении/i,
    /get\s+(?:the\s+)?youtube\s+music\s+app/i,
    /open\s+in\s+(?:the\s+)?app/i,
    /download\s+(?:the\s+)?app/i,
    /listen\s+on\s+(?:the\s+)?(?:app|mobile)/i,
  ],
  soundcloud: [
    /установить\s+приложение/i,
    /скачать\s+приложение/i,
    /get\s+(?:the\s+)?soundcloud\s+(?:app|mobile)/i,
    /download\s+(?:the\s+)?(?:soundcloud\s+)?app/i,
    /open\s+in\s+(?:the\s+)?app/i,
    /soundcloud\s+go|soundcloud\s+next/i,
  ],
  spotify: [
    /установить\s+приложение/i,
    /скачать\s+приложение/i,
    /открыть\s+в\s+приложении/i,
    /download\s+(?:the\s+)?(?:spotify\s+)?app/i,
    /get\s+(?:the\s+)?spotify\s+app/i,
    /install\s+(?:the\s+)?(?:spotify\s+)?app/i,
    /open\s+(?:in|with)\s+(?:the\s+)?(?:spotify\s+)?app/i,
    /try\s+\d+\s+months?\s+(?:of\s+)?premium\s+free/i,
    /попробовать\s+premium/i,
    /перейти\s+на\s+premium/i,
  ],
  vk: [
    /установить\s+приложение/i,
    /скачать\s+приложение/i,
    /открыть\s+в\s+приложении/i,
    /vk\s+музык[ау]\s+в\s+приложении/i,
    /музыка\s+в\s+приложении/i,
  ],
};

// Точные селекторы-кандидаты (скрываются сразу, без текстовой проверки).
const PROMO_SELECTORS = {
  yandex: [
    '[class*="InstallApp"]',
    '[class*="DownloadApp"]',
    '[class*="AppPromo"]',
    '[class*="PromoBanner"]',
    '[class*="SmartBanner"]',
    '[class*="UpsaleBanner"]',
    '[class*="PlusPromoBanner"]',
  ],
  ytmusic: [
    'ytmusic-mealbar-promo-renderer',
    'ytmusic-statement-banner-renderer',
    'ytmusic-popup-container ytmusic-mealbar-promo-renderer',
    'ytd-banner-promo-renderer',
    'ytd-statement-banner-renderer',
    'ytmusic-guide-entry-renderer[title*="Get app"]',
  ],
  soundcloud: [
    '.promoBanner',
    '.m-adBanner',
    '.smartBanner',
    '.appBanner',
    '[class*="smartBanner"]',
    '[class*="downloadApp"]',
    '[class*="appPromo"]',
    '[class*="appBanner"]',
  ],
  spotify: [
    '[data-testid="promo-banner"]',
    '[data-testid="download-app-banner"]',
    '[data-testid="install-app-banner"]',
    '[data-testid="download-app-button"]',
    '[data-testid="upgrade-button"]',
    '[data-testid="banner"]',
  ],
  vk: [
    '[class*="InstallApp"]',
    '[class*="DownloadApp"]',
    '[class*="AppPromo"]',
    '[class*="PromoBanner"]',
    '[class*="SmartBanner"]',
    '[class*="promo_banner"]',
    '[class*="install_app"]',
  ],
};

// Элементы-кандидаты для текстовой проверки: только баннеры/тосты/кнопки/
// карточки-промо, а не произвольные div (чтобы не задеть контент).
const PROMO_TEXT_CANDIDATES = {
  yandex: ['[class*="Banner"]', '[class*="Promo"]', '[class*="Upsale"]', '[role="dialog"]', 'aside', 'a[href*="/download"], a[href*="app"]'],
  ytmusic: ['ytmusic-mealbar-promo-renderer', 'ytmusic-statement-banner-renderer', 'tp-yt-paper-dialog', 'ytd-popup-container', 'a[href*="music.youtube.com/app"], a[href*="/download"]', 'button'],
  soundcloud: ['.promoBanner', '.m-adBanner', '.smartBanner', '[class*="Banner"]', '[class*="banner"]', '[role="dialog"]', 'a[href*="/download"], a[href*="apps"]', 'button'],
  spotify: ['[data-testid*="banner" i]', '[data-testid*="promo" i]', '[data-testid*="upsell" i]', '[data-testid*="install" i]', '[data-testid*="download" i]', '[role="dialog"]', '[role="alert"]', 'aside', 'button'],
  vk: ['[class*="Banner"]', '[class*="Promo"]', '[class*="banner"]', '[role="dialog"]', 'a[href*="vk.com/app"], a[href*="vk.ru/app"]', 'button'],
};

const PROMO_RULES = {};
for (const id of SERVICE_IDS) {
  PROMO_RULES[id] = {
    selectors: PROMO_SELECTORS[id] || [],
    textCandidates: PROMO_TEXT_CANDIDATES[id] || [],
    // Регулярки нельзя сериализовать в IPC — передаём source/flags.
    textPatterns: (PROMO_TEXT_PATTERNS[id] || []).map((re) => ({ source: re.source, flags: re.flags })),
    // Для Spotify обязательно проверяем, что элемент не является сеткой.
    checkGrid: id === 'spotify',
  };
}

// CSS-скрытие промо (точные селекторы; текстовые совпадения обрабатывает preload).
function buildPromoHideCss(service) {
  const rules = PROMO_SELECTORS[service];
  if (!rules || !rules.length) return '';
  return `
/* Sonora — скрытие «Установить приложение»/промо (${service}) */
${rules.join(',\n')} {
  display: none !important;
}`;
}

module.exports = {
  PROMO_TEXT_PATTERNS,
  PROMO_SELECTORS,
  PROMO_TEXT_CANDIDATES,
  PROMO_RULES,
  buildPromoHideCss,
};
