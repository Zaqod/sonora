const { THEMES, DEFAULT_THEME } = require('./palettes.cjs');

function vibeStops() {
  const lines = [];
  for (let i = 0; i < 16; i++) {
    const surface = 82 - i * 4;
    const container = 18 + i * 4;
    lines.push(
      `  --vibe-gradient-stop-${i}: color-mix(in srgb, var(--md-surface) ${surface}%, var(--md-primary-container) ${container}%) !important;`
    );
  }
  return lines.join('\n');
}

function buildGlassCss() {
  return `
/* ============================================================
   Sonora — Liquid Glass mode (styles for the service page)
   ============================================================ */
html, body {
  background-color: transparent !important;
  background-image:
    radial-gradient(1100px 760px at 82% -8%, color-mix(in srgb, var(--md-primary) 30%, transparent) 0%, transparent 62%),
    radial-gradient(900px 680px at -6% 104%, color-mix(in srgb, var(--md-tertiary) 24%, transparent) 0%, transparent 60%),
    radial-gradient(700px 520px at 50% 45%, color-mix(in srgb, var(--md-secondary) 12%, transparent) 0%, transparent 70%),
    linear-gradient(160deg, var(--md-surface) 0%, var(--md-surface-container-lowest) 100%) !important;
  background-attachment: fixed !important;
}
[class*="CommonLayout_root"], [class*="Content_root"], [class*="Content_main"],
[class*="DefaultLayout_rootNewVibe"], [class*="MainPage_root"], [class*="VibeSmallView_root"],
[class*="PlaylistPage_root"], [class*="PlaylistPage_content"], [class*="PlaylistPage_wrapper"] {
  background: transparent !important;
}
[class*="VibePage_root"], [class*="PlaylistPage_root"] {
  background: color-mix(in srgb, var(--md-surface) 34%, transparent) !important;
  border: 1px solid rgba(255, 255, 255, .12) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .16), 0 24px 60px rgba(0, 0, 0, .32) !important;
  backdrop-filter: blur(22px) saturate(150%) !important;
}
[class*="CommonLayout_desktopNavbarContainer"] {
  background: color-mix(in srgb, var(--md-surface-container) 46%, transparent) !important;
  border-right: 1px solid rgba(255, 255, 255, .10) !important;
  backdrop-filter: blur(24px) saturate(150%) !important;
  box-shadow: inset -1px 0 0 rgba(255, 255, 255, .05) !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_root"], [class*="VibePlayerBar_root"] {
  background: color-mix(in srgb, var(--md-surface-container) 48%, transparent) !important;
  border: 1px solid rgba(255, 255, 255, .14) !important;
  backdrop-filter: blur(28px) saturate(170%) !important;
  box-shadow: 0 18px 46px rgba(0, 0, 0, .34), inset 0 1px 0 rgba(255, 255, 255, .18) !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_infoCard"]:not(:empty) {
  background: linear-gradient(135deg, rgba(255, 255, 255, .10) 0%, rgba(255, 255, 255, .03) 100%), color-mix(in srgb, var(--md-surface-container-high) 42%, transparent) !important;
  border: 1px solid rgba(255, 255, 255, .16) !important;
  backdrop-filter: blur(22px) saturate(160%) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .20), 0 10px 26px rgba(0, 0, 0, .26) !important;
}
[class*="Pin_root"], [class*="VibeResetButton_root"], [class*="CarouselWithArrows_control"] {
  background: color-mix(in srgb, var(--md-surface-container) 42%, transparent) !important;
  border: 1px solid rgba(255, 255, 255, .13) !important;
  backdrop-filter: blur(18px) saturate(150%) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .16), 0 8px 22px rgba(0, 0, 0, .22) !important;
}
[role="menu"], [class*="Menu_root"], [class*="ContextMenu_root"], [class*="ContextMenu_menu"], [class*="Popup_root"],
[role="dialog"], [class*="Modal_root"], [class*="Toastify__toast"] {
  background: color-mix(in srgb, var(--md-surface-container-high) 62%, transparent) !important;
  border: 1px solid rgba(255, 255, 255, .16) !important;
  backdrop-filter: blur(30px) saturate(170%) !important;
  box-shadow: 0 24px 60px rgba(0, 0, 0, .46), inset 0 1px 0 rgba(255, 255, 255, .18) !important;
}
[class*="WheelItem_coverContainer"] {
  box-shadow: 0 14px 34px rgba(0, 0, 0, .42), 0 0 0 1px rgba(255, 255, 255, .16), inset 0 1px 0 rgba(255, 255, 255, .22) !important;
}
[class*="CommonControlsBar_root"]:hover, [class*="CommonControlsBar_root"]:focus-within,
[class*="SearchPage_input"], [class*="searchContainer"] {
  background: color-mix(in srgb, var(--md-surface-container-high) 50%, transparent) !important;
  border: 1px solid rgba(255, 255, 255, .14) !important;
  backdrop-filter: blur(18px) saturate(150%) !important;
}
button[class*="_root_primary_default"], [class*="CommonPageHeader_playControl"],
[class*="VibePlayerControls_playButton"], [class*="BaseSonataControlsDesktop_sonataButton"][aria-label*="Воспроизв"],
[class*="BaseSonataControlsDesktop_sonataButton"][aria-label*="Пауз"] {
  background: linear-gradient(160deg, color-mix(in srgb, var(--md-primary) 88%, #fff) 0%, var(--md-primary) 52%, color-mix(in srgb, var(--md-primary) 82%, #000) 100%) !important;
  border: 1px solid rgba(255, 255, 255, .34) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .55), inset 0 -2px 4px rgba(0, 0, 0, .16), 0 8px 22px color-mix(in srgb, var(--md-primary) 30%, transparent) !important;
}
[class*="PlayButtonWithCover_playButton"] {
  background: color-mix(in srgb, var(--md-surface-container-highest) 64%, transparent) !important;
  border: 1px solid rgba(255, 255, 255, .26) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .34), 0 8px 20px rgba(0, 0, 0, .30) !important;
  backdrop-filter: blur(14px) saturate(150%) !important;
}
/* YouTube Music */
ytmusic-nav-bar, ytmusic-player-bar, ytmusic-guide-renderer, ytmusic-guide-section-renderer {
  background-color: color-mix(in srgb, var(--md-surface-container) 52%, transparent) !important;
  backdrop-filter: blur(24px) saturate(160%) !important;
}
ytmusic-browse-response, ytmusic-player-page, ytmusic-app { background-color: transparent !important; }
/* SoundCloud */
.playControls__inner {
  background: color-mix(in srgb, var(--md-surface-container) 50%, transparent) !important;
  border-top: 1px solid rgba(255, 255, 255, .14) !important;
  backdrop-filter: blur(26px) saturate(160%) !important;
  box-shadow: 0 -10px 34px rgba(0, 0, 0, .30), inset 0 1px 0 rgba(255, 255, 255, .16) !important;
}
/* Spotify */
[data-testid="global-nav-bar"] {
  background-color: color-mix(in srgb, var(--md-surface-container) 48%, transparent) !important;
  backdrop-filter: blur(22px) saturate(150%) !important;
}
[data-testid="now-playing-bar"] > div {
  background: color-mix(in srgb, var(--md-surface-container) 48%, transparent) !important;
  border: 1px solid rgba(255, 255, 255, .15) !important;
  backdrop-filter: blur(26px) saturate(160%) !important;
  box-shadow: 0 16px 40px rgba(0, 0, 0, .36), inset 0 1px 0 rgba(255, 255, 255, .18) !important;
}
[data-testid="play-button"] {
  background: linear-gradient(160deg, color-mix(in srgb, var(--md-primary) 88%, #fff) 0%, var(--md-primary) 55%, color-mix(in srgb, var(--md-primary) 82%, #000) 100%) !important;
  border: 1px solid rgba(255, 255, 255, .32) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .5), 0 8px 22px color-mix(in srgb, var(--md-primary) 28%, transparent) !important;
}
`;
}

function buildAdBlockCss() {
  return `
/* ============================================================
   Sonora — локальный фильтр рекламных блоков
   (выключается переключателем «Блокировщик рекламы»)
   ============================================================ */
ytmusic-ad-slot-renderer, ytmusic-companion-slot-renderer, ytmusic-ad-renderer,
ytmusic-mealbar-promo-renderer, ytmusic-statement-banner-renderer,
ytmusic-brand-video-shelf-renderer, ytmusic-brand-video-singleton-renderer,
#masthead-ad, #player-ads, ytd-banner-promo-renderer, ytd-statement-banner-renderer {
  display: none !important;
}
[data-testid="ad-billboard"], [data-testid="advertisement"],
[data-testid="ad-entity-container"], [data-testid="ad-fallback"],
[data-testid="promo-banner"] {
  display: none !important;
}
.promoBanner, .adBanner, .m-adBanner, .frontHero__adContainer,
[class*="promoBanner"], [class*="adBanner"] {
  display: none !important;
}
.sonora-ad-hidden { display: none !important; }
`;
}

function buildSiteCss(themeName, settings = {}) {
  const key = THEMES[themeName] ? themeName : DEFAULT_THEME;
  const t = THEMES[key];
  const noAnimCss = settings.animations === false
    ? '*, *::before, *::after { transition: none !important; animation: none !important; scroll-behavior: auto !important; }'
    : '';

  return `
/* ============================================================
   Sonora — Material You layer for the real music services
   (Yandex Music, YouTube Music, SoundCloud, Spotify)
   Injected with webContents.insertCSS, so page CSP does not block it.
   ============================================================ */

:root, body, body.ym-dark-theme, body.ym-light-theme {
  --md-primary: ${t.primary} !important;
  --md-on-primary: ${t.onPrimary} !important;
  --md-primary-container: ${t.primaryContainer} !important;
  --md-on-primary-container: ${t.onPrimaryContainer} !important;
  --md-secondary: ${t.secondary} !important;
  --md-on-secondary: ${t.onSecondary} !important;
  --md-secondary-container: ${t.secondaryContainer} !important;
  --md-on-secondary-container: ${t.onSecondaryContainer} !important;
  --md-tertiary: ${t.tertiary} !important;
  --md-on-tertiary: ${t.onTertiary} !important;
  --md-tertiary-container: ${t.tertiaryContainer} !important;
  --md-on-tertiary-container: ${t.onTertiaryContainer} !important;
  --md-surface: ${t.surface} !important;
  --md-on-surface: ${t.onSurface} !important;
  --md-surface-container-lowest: ${t.surfaceContainerLowest} !important;
  --md-surface-container-low: ${t.surfaceContainerLow} !important;
  --md-surface-container: ${t.surfaceContainer} !important;
  --md-surface-container-high: ${t.surfaceContainerHigh} !important;
  --md-surface-container-highest: ${t.surfaceContainerHighest} !important;
  --md-on-surface-variant: ${t.onSurfaceVariant} !important;
  --md-outline: ${t.outline} !important;
  --md-outline-variant: ${t.outlineVariant} !important;
  --md-error: ${t.error} !important;
  --md-error-container: ${t.errorContainer} !important;
  --md-on-error-container: ${t.onErrorContainer} !important;
  --md-glow: ${t.glow} !important;
  --md-primary-hover: color-mix(in srgb, var(--md-primary) 86%, #fff) !important;
  --md-primary-pressed: color-mix(in srgb, var(--md-primary) 74%, #000) !important;
  --md-state-hover: color-mix(in srgb, var(--md-on-surface) 8%, transparent) !important;
  --md-state-pressed: color-mix(in srgb, var(--md-on-surface) 14%, transparent) !important;

  /* ---- Yandex Music design-tokens -> Material You ---- */
  --ym-background-color-primary-enabled-basic: var(--md-surface) !important;
  --ym-background-color-primary-enabled-content: var(--md-surface) !important;
  --ym-background-color-primary-enabled-header: color-mix(in srgb, var(--md-surface) 78%, transparent) !important;
  --ym-background-color-primary-enabled-menu: color-mix(in srgb, var(--md-surface-container) 94%, transparent) !important;
  --ym-background-color-primary-enabled-overlay: rgba(0,0,0,.62) !important;
  --ym-background-color-primary-enabled-player: var(--md-surface-container) !important;
  --ym-background-color-primary-enabled-popover: var(--md-surface-container-high) !important;
  --ym-background-color-primary-enabled-shimmer: linear-gradient(90deg, color-mix(in srgb, var(--md-surface-container-high) 65%, transparent) 40%, color-mix(in srgb, var(--md-surface-container-highest) 90%, transparent) 50%, color-mix(in srgb, var(--md-surface-container-high) 65%, transparent) 60%) !important;
  --ym-background-color-primary-enabled-tooltip: var(--md-surface-container-highest) !important;
  --ym-background-color-primary-enabled-vibe: linear-gradient(180deg, var(--md-surface) 0%, var(--md-surface-container-lowest) 100%) !important;
  --ym-background-color-secondary-enabled-blur: color-mix(in srgb, var(--md-surface-container-high) 88%, transparent) !important;
  --ym-background-color-secondary-enabled-shimmer: linear-gradient(90deg, color-mix(in srgb, var(--md-on-surface) 7%, transparent) 40%, color-mix(in srgb, var(--md-on-surface) 13%, transparent) 50%, color-mix(in srgb, var(--md-on-surface) 7%, transparent) 60%) !important;

  --ym-controls-color-accent-default-enabled: var(--md-primary) !important;
  --ym-controls-color-accent-default-focused_stroke: color-mix(in srgb, var(--md-primary) 40%, transparent) !important;
  --ym-controls-color-accent-default-hovered: var(--md-primary-hover) !important;
  --ym-controls-color-accent-default-pressed: var(--md-primary-pressed) !important;
  --ym-controls-color-accent-on_default-enabled: var(--md-on-primary) !important;

  --ym-controls-color-plus-default-enabled: var(--md-primary) !important;
  --ym-controls-color-plus-default-hovered: var(--md-primary-hover) !important;
  --ym-controls-color-plus-on_default-enabled: var(--md-on-primary) !important;

  --ym-controls-color-primary-default-disabled: color-mix(in srgb, var(--md-on-surface) 22%, var(--md-surface)) !important;
  --ym-controls-color-primary-default-enabled: var(--md-primary) !important;
  --ym-controls-color-primary-default-focused_stroke: color-mix(in srgb, var(--md-primary) 55%, transparent) !important;
  --ym-controls-color-primary-default-hovered: var(--md-primary-hover) !important;
  --ym-controls-color-primary-default-pressed: var(--md-primary-pressed) !important;
  --ym-controls-color-primary-on_default-disabled: color-mix(in srgb, var(--md-on-primary) 45%, transparent) !important;
  --ym-controls-color-primary-on_default-enabled: var(--md-on-primary) !important;
  --ym-controls-color-primary-on_outline-disabled: color-mix(in srgb, var(--md-on-surface) 42%, transparent) !important;
  --ym-controls-color-primary-on_outline-enabled: var(--md-on-surface) !important;
  --ym-controls-color-primary-outline-disabled: color-mix(in srgb, var(--md-outline-variant) 45%, transparent) !important;
  --ym-controls-color-primary-outline-enabled: var(--md-outline-variant) !important;
  --ym-controls-color-primary-outline-focused_stroke: var(--md-primary) !important;
  --ym-controls-color-primary-outline-hovered: color-mix(in srgb, var(--md-primary) 10%, var(--md-surface)) !important;
  --ym-controls-color-primary-outline-hovered_stroke: var(--md-primary) !important;
  --ym-controls-color-primary-outline-pressed: color-mix(in srgb, var(--md-primary) 16%, var(--md-surface)) !important;
  --ym-controls-color-primary-outline-selected_stroke: var(--md-primary) !important;
  --ym-controls-color-primary-text-disabled: color-mix(in srgb, var(--md-on-surface) 38%, transparent) !important;
  --ym-controls-color-primary-text-enabled: var(--md-on-surface-variant) !important;
  --ym-controls-color-primary-text-enabled_variant: var(--md-on-surface) !important;
  --ym-controls-color-primary-text-hovered: var(--md-primary) !important;
  --ym-controls-color-primary-text-hovered_variant: var(--md-on-surface) !important;
  --ym-controls-color-primary-text-vibe: linear-gradient(180deg, var(--md-on-surface) 0%, var(--md-on-surface-variant) 100%) !important;
  --ym-controls-color-primary-text-vibe_icon: var(--md-on-surface-variant) !important;

  --ym-controls-color-secondary-card-disabled: color-mix(in srgb, var(--md-surface-container-high) 60%, transparent) !important;
  --ym-controls-color-secondary-card-enabled: color-mix(in srgb, var(--md-surface-container-high) 92%, transparent) !important;
  --ym-controls-color-secondary-card-hovered: color-mix(in srgb, var(--md-surface-container-highest) 96%, transparent) !important;
  --ym-controls-color-secondary-default-disabled: color-mix(in srgb, var(--md-on-surface) 12%, transparent) !important;
  --ym-controls-color-secondary-default-enabled: var(--md-surface-container-high) !important;
  --ym-controls-color-secondary-default-focused: color-mix(in srgb, var(--md-on-surface) 10%, transparent) !important;
  --ym-controls-color-secondary-default-focused_stroke: var(--md-outline) !important;
  --ym-controls-color-secondary-default-hovered: color-mix(in srgb, var(--md-primary) 12%, var(--md-surface-container-high)) !important;
  --ym-controls-color-secondary-default-pressed: color-mix(in srgb, var(--md-primary) 20%, var(--md-surface-container-high)) !important;
  --ym-controls-color-secondary-on_default-disabled: color-mix(in srgb, var(--md-on-surface) 38%, transparent) !important;
  --ym-controls-color-secondary-on_default-enabled: var(--md-on-surface) !important;
  --ym-controls-color-secondary-on_default-enabled_variant: var(--md-on-surface-variant) !important;
  --ym-controls-color-secondary-on_default-hovered: var(--md-on-surface) !important;
  --ym-controls-color-secondary-on_outline-disabled: color-mix(in srgb, var(--md-on-surface) 38%, transparent) !important;
  --ym-controls-color-secondary-on_outline-enabled: var(--md-on-surface-variant) !important;
  --ym-controls-color-secondary-on_outline-enabled_variant: var(--md-on-surface-variant) !important;
  --ym-controls-color-secondary-outline-disabled_stroke: color-mix(in srgb, var(--md-outline-variant) 40%, transparent) !important;
  --ym-controls-color-secondary-outline-enabled_stroke: var(--md-outline-variant) !important;
  --ym-controls-color-secondary-outline-focused_stroke: var(--md-primary) !important;
  --ym-controls-color-secondary-outline-hovered_stroke: var(--md-outline) !important;
  --ym-controls-color-secondary-outline-pressed: var(--md-secondary-container) !important;
  --ym-controls-color-secondary-outline-selected: var(--md-secondary-container) !important;
  --ym-controls-color-secondary-outline-selected_stroke: var(--md-primary) !important;
  --ym-controls-color-secondary-text-disabled: color-mix(in srgb, var(--md-on-surface) 38%, transparent) !important;
  --ym-controls-color-secondary-text-enabled: var(--md-on-surface-variant) !important;
  --ym-controls-color-secondary-text-enabled_variant: var(--md-on-surface) !important;
  --ym-controls-color-secondary-text-hovered: var(--md-on-surface) !important;
  --ym-controls-color-secondary-text-selected: var(--md-primary) !important;

  --ym-logo-color-primary-back: transparent !important;
  --ym-logo-color-primary-enabled: var(--md-on-surface) !important;
  --ym-logo-color-primary-player: var(--md-primary) !important;
  --ym-logo-color-primary-text: var(--md-primary) !important;
  --ym-logo-color-primary-variant: var(--md-primary) !important;

  --ym-slider-color-primary-disabled: color-mix(in srgb, var(--md-on-surface) 12%, transparent) !important;
  --ym-slider-color-primary-enabled: var(--md-primary) !important;
  --ym-slider-color-primary-progress: color-mix(in srgb, var(--md-primary) 24%, transparent) !important;

  --ym-surface-color-primary-enabled-entity: color-mix(in srgb, var(--md-surface-container-highest) 78%, transparent) !important;
  --ym-surface-color-primary-enabled-list: color-mix(in srgb, var(--md-on-surface) 7%, transparent) !important;

  /* M3 roundness */
  --ym-radius-size-xs: 4px !important;
  --ym-radius-size-s: 8px !important;
  --ym-radius-size-m: 12px !important;
  --ym-radius-size-l: 16px !important;
  --ym-radius-size-xl: 20px !important;
  --ym-radius-size-xxl: 24px !important;
  --ym-radius-size-xxxl: 999px !important;

${vibeStops()}
}

/* ---------- Foundation ---------- */
:root { color-scheme: dark !important; }
html, body {
  background-color: var(--md-surface) !important;
  color: var(--md-on-surface) !important;
}
body, body.ym-font-music, body.ym-font-text {
  font-family: "Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", Roboto, system-ui, sans-serif !important;
}
::selection {
  background: color-mix(in srgb, var(--md-primary) 38%, transparent) !important;
}
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-track { background: transparent !important; }
::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--md-outline) 55%, transparent) !important;
  border-radius: 999px !important;
  border: 2px solid transparent !important;
  background-clip: content-box !important;
}
::-webkit-scrollbar-thumb:hover { background: var(--md-primary) !important; background-clip: content-box !important; }
::-webkit-scrollbar-corner { background: transparent !important; }

/* ---------- Layout / sidebar ---------- */
[class*="CommonLayout_root"] { background-color: var(--md-surface) !important; }
[class*="Content_root"], [class*="Content_main"] { background-color: transparent !important; }
[class*="CommonLayout_desktopNavbarContainer"] {
  background-color: var(--md-surface-container) !important;
  border-right: 1px solid var(--md-outline-variant) !important;
}
[class*="Navbar_root"], [class*="NavbarDesktop_root"], [class*="NavbarDesktop_scrollableContainer"] {
  background-color: transparent !important;
}
nav [class*="_item_"] {
  border-radius: 999px !important;
  color: var(--md-on-surface-variant) !important;
  transition: background-color .16s ease, color .16s ease !important;
}
nav [class*="_item_"]:hover {
  background-color: color-mix(in srgb, var(--md-on-surface) 8%, transparent) !important;
  color: var(--md-on-surface) !important;
}
nav [class*="_item_selected"] {
  background-color: var(--md-secondary-container) !important;
  color: var(--md-on-secondary-container) !important;
}
nav [class*="_item_selected"] svg { color: var(--md-primary) !important; }
[class*="NavbarDesktopUserWidget_userProfile"] {
  border-radius: 999px !important;
}
[class*="NavbarDesktopAnimatedBar_root"] {
  border-radius: 999px !important;
}

/* ---------- Sidebar pins: playlist capsules ---------- */
[class*="PinsList_root"] {
  padding-left: 8px !important;
  padding-right: 8px !important;
}
[class*="PinsList_content"] {
  display: flex !important;
  flex-direction: column !important;
  gap: 6px !important;
}
[class*="Pin_root"] {
  flex: 0 0 auto !important;
  border-radius: 16px !important;
  background: color-mix(in srgb, var(--md-surface-container) 84%, transparent) !important;
  border: 1px solid color-mix(in srgb, var(--md-outline-variant) 38%, transparent) !important;
  box-shadow: none !important;
  transition: background-color .16s ease, border-color .16s ease !important;
  overflow: hidden !important;
}
[class*="Pin_root"]:hover {
  background: var(--md-surface-container-high) !important;
  border-color: color-mix(in srgb, var(--md-outline-variant) 76%, transparent) !important;
}
[class*="Pin_link"],
[class*="Pin_root_withoutLink"] {
  display: flex !important;
  align-items: center !important;
  gap: 10px !important;
  padding: 7px 10px 7px 7px !important;
  min-height: 54px !important;
  box-sizing: border-box !important;
  border-radius: 16px !important;
  background: transparent !important;
  overflow: hidden !important;
}
[class*="Pin_cover"] {
  flex: 0 0 auto !important;
  width: 40px !important;
  height: 40px !important;
}
[class*="PinItem_cover"],
[class*="PinItem_image"] {
  width: 100% !important;
  height: 100% !important;
  border-radius: 12px !important;
  overflow: hidden !important;
  object-fit: cover !important;
  box-shadow: 0 2px 8px rgba(0, 0, 0, .24) !important;
}
[class*="Pin_meta"] {
  min-width: 0 !important;
  flex: 1 1 auto !important;
  display: flex !important;
  align-items: center !important;
  overflow: hidden !important;
  padding-right: 0 !important;
}
[class*="Pin_info"] {
  background: transparent !important;
  border: 0 !important;
  border-radius: 0 !important;
  padding: 0 !important;
  margin: 0 !important;
  min-width: 0 !important;
  width: auto !important;
  max-width: 100% !important;
  flex: 1 1 auto !important;
  display: flex !important;
  flex-direction: column !important;
  align-items: flex-start !important;
  justify-content: center !important;
  gap: 2px !important;
  overflow: hidden !important;
  box-shadow: none !important;
}
[class*="Pin_title"] {
  display: block !important;
  width: 100% !important;
  max-width: 100% !important;
  color: var(--md-on-surface) !important;
  font-size: 12px !important;
  font-weight: 600 !important;
  line-height: 1.3 !important;
}
[class*="Pin_subtitle"] {
  display: block !important;
  width: 100% !important;
  max-width: 100% !important;
  color: var(--md-on-surface-variant) !important;
  font-size: 11px !important;
  font-weight: 500 !important;
  line-height: 1.2 !important;
  opacity: .86 !important;
}
[class*="Pin_contextMenu"] {
  color: var(--md-on-surface-variant) !important;
  right: 4px !important;
  top: 50% !important;
  transform: translateY(-50%) !important;
  opacity: 0 !important;
  pointer-events: none !important;
  transition: opacity .14s ease !important;
  z-index: 2 !important;
}
[class*="Pin_root"]:hover [class*="Pin_contextMenu"],
[class*="Pin_root"]:focus-within [class*="Pin_contextMenu"] {
  opacity: 1 !important;
  pointer-events: auto !important;
}
[class*="Pin_contextMenu"] button {
  width: 28px !important;
  height: 28px !important;
  padding: 5px !important;
  border-radius: 50% !important;
  background: color-mix(in srgb, var(--md-surface-container-high) 92%, transparent) !important;
  color: var(--md-on-surface-variant) !important;
}

/* ---------- Vibe / "Моя волна" wheel + background ---------- */
[class*="DefaultLayout_rootNewVibe"], [class*="MainPage_root"], [class*="VibeSmallView_root"] {
  background-color: transparent !important;
}
[class*="VibePage_root"] {
  background: linear-gradient(180deg, var(--md-surface) 0%, var(--md-surface-container-lowest) 100%) !important;
  border-radius: 28px !important;
  overflow: hidden !important;
}
[class*="VibePage_bigCardPanelBackground"] { display: none !important; }
[class*="VibePage_bigCardPanel"] {
  border: 1px solid color-mix(in srgb, var(--md-outline-variant) 65%, transparent) !important;
  border-radius: 28px !important;
  box-shadow: 0 18px 50px rgba(0, 0, 0, .32) !important;
}
[class*="VibePage_wheel"], [class*="WheelDesktop_root"], [class*="WheelDesktop_wrapper"] {
  background: transparent !important;
}
[class*="WheelItem_root"], [class*="WheelDesktopItem_root"], [class*="WheelDesktopItem_element"] {
  background: transparent !important;
}
[class*="WheelItem_coverContainer"] {
  border-radius: 22px !important;
  overflow: hidden !important;
  background: var(--md-surface-container-high) !important;
  box-shadow: 0 10px 26px rgba(0,0,0,.36), 0 0 0 1px color-mix(in srgb, var(--md-outline-variant) 70%, transparent) !important;
}
[class*="WheelItem_cover"], [class*="WheelItem_cover"] img {
  border-radius: 22px !important;
  overflow: hidden !important;
}
[class*="WheelItem_title"] {
  color: var(--md-on-surface) !important;
  font-weight: 600 !important;
}
[class*="WheelItem_title_accentColor"] { color: var(--md-primary) !important; }
[class*="WheelItem_entityMeta"], [class*="WheelItem_titleContainer"] {
  color: var(--md-on-surface-variant) !important;
}
[class*="VibePage_entityMeta"], [class*="VibePage_text"], [class*="VibePage_important"] {
  color: var(--md-on-surface) !important;
}
[class*="VibePage_meta"] { color: var(--md-on-surface-variant) !important; }
[class*="VibeResetButton_root"] {
  background: var(--md-surface-container-high) !important;
  border: 1px solid var(--md-outline-variant) !important;
  border-radius: 999px !important;
  box-shadow: none !important;
  color: var(--md-on-surface-variant) !important;
}
[class*="VibeResetButton_root"]:hover {
  background: var(--md-secondary-container) !important;
  color: var(--md-on-secondary-container) !important;
}
[class*="VibePageFreemiumBlock_button"] {
  border-radius: 999px !important;
}

/* ---------- Covers / cards / primary play buttons ---------- */
[class*="PlayButtonWithCover_cover"] {
  border-radius: 18px !important;
  overflow: hidden !important;
  background: var(--md-surface-container-high) !important;
}
[class*="PlayButtonWithCover_coverImage"] { border-radius: 18px !important; }
/* Hover play button over a cover: a neutral frosted circle instead of a solid
   accent-colored blob, so it doesn't look like a stray purple spot on artwork. */
[class*="PlayButtonWithCover_playButton"] {
  background: color-mix(in srgb, var(--md-surface-container-highest) 72%, transparent) !important;
  color: var(--md-on-surface) !important;
  border: 1px solid color-mix(in srgb, var(--md-outline-variant) 72%, transparent) !important;
  border-radius: 50% !important;
  box-shadow: 0 4px 14px rgba(0, 0, 0, .34), inset 0 1px 0 rgba(255, 255, 255, .12) !important;
  backdrop-filter: blur(10px) saturate(135%) !important;
  transition: background-color .15s ease, transform .12s ease !important;
}
[class*="PlayButtonWithCover_playButton"]:hover {
  background: color-mix(in srgb, var(--md-surface-container-highest) 90%, transparent) !important;
  color: var(--md-on-surface) !important;
}
[class*="PlayButtonWithCover_playButton"]:active { transform: scale(.95); }
[class*="PlayButtonWithCover_playButton"] svg {
  color: var(--md-on-surface) !important;
  fill: currentColor !important;
}
[class*="PlaylistCard_root"], [class*="HorizontalPlaylistCard_root"], [class*="EntityCard_root"] {
  border-radius: 20px !important;
}
[class*="PlaylistCard_cover"], [class*="PlaylistCard_coverBlock"] img, [class*="PlaylistCard_image"] {
  border-radius: 18px !important;
  overflow: hidden !important;
}
[class*="CarouselBlock_item"] { border-radius: 20px !important; }
[class*="CarouselWithArrows_control"] {
  background: var(--md-surface-container-high) !important;
  color: var(--md-on-surface) !important;
  border: 1px solid var(--md-outline-variant) !important;
  box-shadow: 0 4px 14px rgba(0,0,0,.28) !important;
}

/* ---------- Playlist header / track rows ---------- */
[class*="PlaylistPage_averageColorBackground"] { display: none !important; }
[class*="PlaylistPage_root"], [class*="PlaylistPage_content"], [class*="PlaylistPage_wrapper"] {
  background: transparent !important;
}
[class*="PlaylistPage_root"] {
  background:
    radial-gradient(900px 520px at 78% 0%, color-mix(in srgb, var(--md-primary-container) 44%, transparent) 0%, transparent 65%),
    linear-gradient(180deg, var(--md-surface) 0%, var(--md-surface-container-lowest) 100%) !important;
  border-radius: 28px !important;
  overflow: hidden !important;
}
[class*="PageHeaderPlaylistCover_root"], [class*="PageHeaderPlaylistCover_coverImage"] {
  border-radius: 26px !important;
  overflow: hidden !important;
}
[class*="PageHeaderPlaylistCover_root"] {
  box-shadow: 0 18px 44px rgba(0,0,0,.42) !important;
}
[class*="CommonPageHeader_playControl"], [class*="_root_primary_default"],
button[class*="_root_primary_default"] {
  border-radius: 999px !important;
  background-color: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  box-shadow: none !important;
}
button[class*="_root_primary_default"]:hover {
  background-color: var(--md-primary-hover) !important;
}
button[class*="_root_primary_default"] :is(span, div, svg) {
  color: var(--md-on-primary) !important;
}
button[class*="_root_secondary_default"] {
  border-radius: 999px !important;
  background-color: var(--md-secondary-container) !important;
  color: var(--md-on-secondary-container) !important;
  box-shadow: none !important;
}
button[class*="_root_secondary_default"]:hover {
  background-color: color-mix(in srgb, var(--md-on-secondary-container) 10%, var(--md-secondary-container)) !important;
}
button[class*="_root_secondary_default"] :is(span, div) {
  color: var(--md-on-secondary-container) !important;
}
button[class*="_root_plus_default"] {
  border-radius: 999px !important;
  background: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  box-shadow: none !important;
}
button[class*="_root_plus_default"] :is(span, div, svg) {
  color: var(--md-on-primary) !important;
}
[class*="CommonTrack_root"] {
  border-radius: 16px !important;
  transition: background-color .16s ease !important;
}
[class*="CommonTrack_root"]:hover {
  background-color: color-mix(in srgb, var(--md-on-surface) 6%, transparent) !important;
}
[class*="CommonTrack_root"]:hover [class*="CommonControlsBar_root"] {
  background-color: color-mix(in srgb, var(--md-surface-container-high) 88%, transparent) !important;
  border-color: color-mix(in srgb, var(--md-outline-variant) 55%, transparent) !important;
}
[class*="Meta_title"], [class*="Meta_title"] span, [class*="Meta_albumLink"] {
  color: var(--md-on-surface) !important;
}
[class*="Meta_artistCaption"], [class*="Meta_link"], [class*="Meta_artists"] {
  color: var(--md-on-surface-variant) !important;
}
[class*="CommonControlsBar_root"] {
  display: inline-flex !important;
  align-items: center !important;
  gap: 2px !important;
  height: 40px !important;
  padding: 0 4px 0 6px !important;
  background-color: transparent !important;
  border: 1px solid transparent !important;
  border-radius: 999px !important;
  box-shadow: none !important;
  transition: background-color .16s ease, border-color .16s ease !important;
}
[class*="CommonControlsBar_root"]:hover,
[class*="CommonControlsBar_root"]:focus-within {
  background-color: var(--md-surface-container-high) !important;
  border-color: color-mix(in srgb, var(--md-outline-variant) 62%, transparent) !important;
}
[class*="CommonControlsBar_item"] {
  border-radius: 999px !important;
  color: var(--md-on-surface-variant) !important;
}
[class*="CommonControlsBar_item"]:hover {
  background-color: color-mix(in srgb, var(--md-on-surface) 9%, transparent) !important;
  color: var(--md-on-surface) !important;
}
[class*="CommonControlsBar_likeIcon"][aria-pressed="true"] {
  color: var(--md-primary) !important;
}
[class*="CommonControlsBar_likeIcon"][aria-pressed="true"]:hover {
  background-color: color-mix(in srgb, var(--md-primary) 16%, transparent) !important;
  color: var(--md-primary) !important;
}
[class*="CommonControlsBar_duration"] {
  padding: 0 6px 0 4px !important;
  color: var(--md-on-surface-variant) !important;
  font-size: 12px !important;
  font-weight: 550 !important;
  font-variant-numeric: tabular-nums !important;
  letter-spacing: .2px !important;
}
[class*="CommonControlsBar_contextMenu"] {
  color: var(--md-on-surface-variant) !important;
}

/* ---------- Global player bar (playlists) ---------- */
[class*="CommonLayout_playerBar"] { background: transparent !important; }
[class*="PlayerBarDesktopWithBackgroundProgressBar_root"] {
  --progress-bar-color: var(--md-primary) !important;
  background: var(--md-surface-container) !important;
  border: 1px solid var(--md-outline-variant) !important;
  border-radius: 28px !important;
  margin: 0 12px 10px !important;
  min-height: 80px !important;
  box-shadow: 0 12px 36px rgba(0,0,0,.4) !important;
  overflow: hidden !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_playerBar"] {
  background: transparent !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_info__"] {
  align-items: center !important;
  min-width: 0 !important;
  overflow: hidden !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_infoCard"]:not(:empty) {
  background: var(--md-surface-container-high) !important;
  border: 1px solid var(--md-outline-variant) !important;
  border-radius: 24px !important;
  padding: 6px 14px 6px 8px !important;
  min-height: 64px !important;
  max-height: none !important;
  height: auto !important;
  align-items: center !important;
  color: var(--md-on-surface) !important;
  box-shadow: 0 2px 10px rgba(0,0,0,.22) !important;
  overflow: hidden !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_description"] {
  display: flex !important;
  flex-direction: column !important;
  justify-content: center !important;
  gap: 2px !important;
  min-width: 0 !important;
  padding: 2px 0 !important;
  overflow: hidden !important;
  line-height: 1.3 !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_description"] [class*="Meta_text"],
[class*="PlayerBarDesktopWithBackgroundProgressBar_description"] [class*="Meta_title"] {
  display: block !important;
  max-height: none !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  line-height: 1.35 !important;
}
/* Artists in the player card: keep the service's inline flow so the names
   stay on one line and are separated by commas: "Исполнитель 1, Исполнитель 2". */
[class*="PlayerBarDesktopWithBackgroundProgressBar_description"] [class*="Meta_artistCaption"],
[class*="PlayerBarDesktopWithBackgroundProgressBar_description"] [class*="Meta_link"],
[class*="PlayerBarDesktopWithBackgroundProgressBar_description"] [class*="Meta_artists"],
[class*="PlayerBarDesktopWithBackgroundProgressBar_description"] [class*="SeparatedArtists_root"],
[class*="PlayerBarDesktopWithBackgroundProgressBar_description"] [class*="SeparatedArtists_ellipsis"] {
  display: inline !important;
  max-height: none !important;
  overflow: visible !important;
  text-overflow: clip !important;
  white-space: normal !important;
  line-height: 1.35 !important;
  vertical-align: baseline !important;
  -webkit-line-clamp: unset !important;
  -webkit-box-orient: horizontal !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_infoCard"]:not(:empty) a,
[class*="PlayerBarDesktopWithBackgroundProgressBar_infoCard"]:not(:empty) span {
  color: inherit !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_infoCard"] a[href*="/artist/"],
[class*="PlayerBarDesktopWithBackgroundProgressBar_infoCard"] a[href*="/album/"] {
  color: var(--md-on-surface-variant) !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_infoCard"] a[href*="/album/"] {
  color: var(--md-on-surface) !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_infoCard"] img {
  border-radius: 16px !important;
}
[class*="PlayerBarDesktopWithBackgroundProgressBar_progressBar"],
[class*="ChangeTimecodeBackground_progressbar"] {
  background: var(--md-primary) !important;
  border-radius: 999px !important;
}
/* The player bar must stay a solid surface: hide every "filled progress"
   background layer (player bar, mobile player, Vibe timecode, trailer track)
   while keeping the real seek slider above it untouched. */
[class*="ChangeTimecodeBackground_backgroundProgressbar"]::before,
[class*="PlayerBarMobile_backgroundProgress"]::before,
[class*="VibePlayerbarTimecodeContent_center"]::before,
[class*="TrailerTrack_root_active"]::before {
  content: none !important;
  display: none !important;
  background: none !important;
  opacity: 0 !important;
}
[class*="ChangeTimecodeBackground_root"] {
  --progress-bar-color: var(--md-primary) !important;
}
[class*="ChangeTimecodeBackground_slider"],
[class*="ChangeVolume_slider"] {
  accent-color: var(--md-primary) !important;
}
[class*="BaseSonataControlsDesktop_sonataButton"],
[class*="PlayerBarDesktopWithBackgroundProgressBar_settingsButton"] {
  color: var(--md-on-surface-variant) !important;
  border-radius: 50% !important;
}
[class*="BaseSonataControlsDesktop_sonataButton"]:hover,
[class*="PlayerBarDesktopWithBackgroundProgressBar_settingsButton"]:hover {
  background: var(--md-state-hover) !important;
  color: var(--md-on-surface) !important;
}
[class*="BaseSonataControlsDesktop_sonataButton"][aria-label*="Воспроизв"],
[class*="BaseSonataControlsDesktop_sonataButton"][aria-label*="Пауз"] {
  background: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  border-radius: 50% !important;
}
[class*="BaseSonataControlsDesktop_sonataButton"][aria-label*="Воспроизв"]:hover,
[class*="BaseSonataControlsDesktop_sonataButton"][aria-label*="Пауз"]:hover {
  background: var(--md-primary-hover) !important;
  color: var(--md-on-primary) !important;
}
[class*="BaseSonataControlsDesktop_sonataButton"][aria-label*="Воспроизв"] svg,
[class*="BaseSonataControlsDesktop_sonataButton"][aria-label*="Пауз"] svg {
  color: var(--md-on-primary) !important;
  fill: currentColor !important;
}
[class*="ChangeVolume_button"] { color: var(--md-on-surface-variant) !important; }

/* ---------- Vibe player (inside "Моя волна") ---------- */
[class*="VibePage_playerBlock"] { background: transparent !important; }
[class*="VibePlayerBar_root"] {
  background: color-mix(in srgb, var(--md-surface-container-high) 94%, transparent) !important;
  border: 1px solid var(--md-outline-variant) !important;
  border-bottom: 0 !important;
  border-radius: 24px 24px 0 0 !important;
  box-shadow: 0 -8px 28px rgba(0,0,0,.28) !important;
  backdrop-filter: blur(16px) saturate(120%) !important;
}
[class*="VibePlayerControls_playButton"] {
  background: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  border-radius: 50% !important;
}
[class*="VibePlayerControls_playButton"] svg {
  color: var(--md-on-primary) !important;
  fill: currentColor !important;
}
[class*="VibePlayerControls_skipButton"],
[class*="VibePlayerBar_button"] {
  color: var(--md-on-surface-variant) !important;
}
[class*="VibePlayerControls_skipButton"]:hover,
[class*="VibePlayerBar_button"]:hover {
  background: var(--md-state-hover) !important;
  color: var(--md-on-surface) !important;
}
[class*="VibePlayerbarTimecodeContent_trackName"],
[class*="VibePlayerbarTrackName_trackNameText"] {
  color: var(--md-on-surface) !important;
}
[class*="AlbumCover_root"] { border-radius: 20px !important; }
[class*="VibePage_albumCover"] {
  border-radius: 24px !important;
  overflow: hidden !important;
}
[class*="VibePlayerBar_progress"] { color: var(--md-on-surface-variant) !important; }

/* ---------- Search / inputs / tabs / chips ---------- */
input[type="search"], input[type="text"], [class*="SearchPage_input"], [class*="searchContainer"] {
  border-radius: 999px !important;
  font-family: "Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", sans-serif !important;
}
[class*="SearchPage_input"], [class*="searchContainer"] {
  background: var(--md-surface-container-high) !important;
  border: 1px solid var(--md-outline-variant) !important;
}
[class*="SearchPage_input"]:focus-within, [class*="searchContainer"]:focus-within {
  border-color: var(--md-primary) !important;
}
[class*="Tab_root"] {
  border-radius: 999px !important;
  color: var(--md-on-surface-variant) !important;
}
[class*="Tab_root"]:hover {
  background: var(--md-state-hover) !important;
  color: var(--md-on-surface) !important;
}
[class*="_button_active_"], [class*="Tab_tab_selected"] {
  background: var(--md-secondary-container) !important;
  color: var(--md-on-secondary-container) !important;
}

/* ---------- Menus / popovers / dialogs ---------- */
[role="menu"], [class*="Menu_root"], [class*="ContextMenu_root"], [class*="ContextMenu_menu"], [class*="Popup_root"] {
  background: var(--md-surface-container-high) !important;
  border: 1px solid var(--md-outline-variant) !important;
  border-radius: 18px !important;
  box-shadow: 0 10px 32px rgba(0,0,0,.44) !important;
  color: var(--md-on-surface) !important;
}
[role="menu"] [role="menuitem"]:hover {
  background: var(--md-state-hover) !important;
  border-radius: 12px !important;
}
[role="dialog"], [class*="Modal_root"], [class*="PaywallModal_root"] {
  border-radius: 28px !important;
}
[role="dialog"] {
  background-color: var(--md-surface-container-high) !important;
  color: var(--md-on-surface) !important;
  border: 1px solid var(--md-outline-variant) !important;
}
[class*="Toastify__toast"] {
  border-radius: 18px !important;
  background: var(--md-surface-container-highest) !important;
  color: var(--md-on-surface) !important;
  border: 1px solid var(--md-outline-variant) !important;
}

/* ---------- YouTube Music (light-touch Material You tint) ---------- */
ytmusic-nav-bar, ytmusic-player-bar, ytmusic-guide-renderer, ytmusic-guide-section-renderer {
  background-color: var(--md-surface-container) !important;
}
ytmusic-player-bar {
  border-radius: 24px 24px 0 0 !important;
  border-top: 1px solid var(--md-outline-variant) !important;
}
ytmusic-browse-response, ytmusic-player-page, ytmusic-app {
  background-color: var(--md-surface) !important;
}

/* ---------- SoundCloud (Material You tint + capsule mini-player) ---------- */
body {
  background-color: var(--md-surface) !important;
  color: var(--md-on-surface) !important;
}
.playControls__inner {
  background: var(--md-surface-container) !important;
  border-top: 1px solid var(--md-outline-variant) !important;
  border-radius: 24px 24px 0 0 !important;
  box-shadow: 0 -8px 28px rgba(0, 0, 0, .28) !important;
}
.playControls__bg,
.playControls__wrapper {
  background: transparent !important;
}
.playControls__control {
  color: var(--md-on-surface-variant) !important;
  border-radius: 999px !important;
  transition: background-color .15s ease, color .15s ease !important;
}
.playControls__control:hover {
  background: var(--md-state-hover) !important;
  color: var(--md-on-surface) !important;
}
.playControls__play {
  background: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  border-radius: 50% !important;
}
.playControls__play:hover {
  background: var(--md-primary-hover) !important;
  color: var(--md-on-primary) !important;
}
.playControls__play svg {
  fill: currentColor !important;
}
.playControls__next,
.playControls__prev {
  color: var(--md-on-surface) !important;
}
.playbackSoundBadge__titleLink,
.playbackSoundBadge__titleContextContainer,
.playbackSoundBadge__title {
  color: var(--md-on-surface) !important;
}
.playbackSoundBadge__lightLink,
.playbackSoundBadge__additional {
  color: var(--md-on-surface-variant) !important;
}
.playbackSoundBadge__avatar {
  border-radius: 12px !important;
  overflow: hidden !important;
}
.playbackTimeline__progressWrapper,
.volume__sliderWrapper {
  border-radius: 999px !important;
}
.playbackTimeline__progressBackground,
.volume__sliderProgress {
  background: var(--md-primary) !important;
}
.playbackTimeline__progressWrapper {
  background: color-mix(in srgb, var(--md-on-surface) 14%, transparent) !important;
}
.playbackTimeline__timePassed,
.playbackTimeline__timeLeft,
.volume__button {
  color: var(--md-on-surface-variant) !important;
}
.sc-button {
  border-radius: 999px !important;
}
.sc-button-primary,
.playableTile__playButton .sc-button-play,
.playableTile__playButton .sc-button {
  background: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  border-color: transparent !important;
}
.sc-button-primary:hover,
.playableTile__playButton .sc-button-play:hover {
  background: var(--md-primary-hover) !important;
}
.sc-button-play svg,
.sc-button-primary svg {
  fill: currentColor !important;
}
.sc-button-secondary {
  background: var(--md-secondary-container) !important;
  color: var(--md-on-secondary-container) !important;
  border-color: transparent !important;
}
.sc-button-secondary:hover {
  background: color-mix(in srgb, var(--md-on-secondary-container) 10%, var(--md-secondary-container)) !important;
}
.playableTile__artwork,
.playableTile__artworkLink,
.playableTile__image,
.playableTile__image .image,
.playableTile__image .sc-artwork {
  border-radius: 18px !important;
  overflow: hidden !important;
}
.playableTile__titleLink,
.playableTile__title,
.audibleTile__titleLink,
.audibleTile__title {
  color: var(--md-on-surface) !important;
}
.playableTile__usernameLink,
.playableTile__username,
.audibleTile__usernameLink,
.audibleTile__username {
  color: var(--md-on-surface-variant) !important;
}
.playableTile__titleLink:hover,
.playableTile__usernameLink:hover {
  color: var(--md-primary) !important;
}

/* ---------- Spotify Web Player (Material You tint) ---------- */
:root, body {
  --background-base: var(--md-surface) !important;
  --background-highlight: var(--md-surface-container) !important;
  --background-press: var(--md-surface-container-lowest) !important;
  --background-elevated-base: var(--md-surface-container) !important;
  --background-elevated-highlight: var(--md-surface-container-high) !important;
  --background-elevated-press: var(--md-surface-container-highest) !important;
  --background-tinted-base: var(--md-surface-container) !important;
  --background-tinted-highlight: var(--md-surface-container-high) !important;
  --background-tinted-press: var(--md-surface-container-highest) !important;
  --text-base: var(--md-on-surface) !important;
  --text-subdued: var(--md-on-surface-variant) !important;
  --text-bright-accent: var(--md-primary) !important;
  --essential-base: var(--md-on-surface) !important;
  --essential-subdued: var(--md-on-surface-variant) !important;
  --essential-bright-accent: var(--md-primary) !important;
  --decorative-base: var(--md-on-surface) !important;
  --decorative-subdued: var(--md-surface-container-highest) !important;
}
[data-testid="global-nav-bar"] {
  background-color: var(--md-surface-container) !important;
  border-bottom: 1px solid color-mix(in srgb, var(--md-outline-variant) 65%, transparent) !important;
  box-shadow: none !important;
}
[data-testid="now-playing-bar"] > div {
  background: var(--md-surface-container) !important;
  background-image: none !important;
  border: 1px solid color-mix(in srgb, var(--md-outline-variant) 72%, transparent) !important;
  border-radius: 24px !important;
  box-shadow: 0 10px 30px rgba(0, 0, 0, .32) !important;
}
[data-testid="control-button-playpause"] {
  background-color: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  border-radius: 50% !important;
}
[data-testid="control-button-playpause"]:hover {
  background-color: var(--md-primary-hover) !important;
  color: var(--md-on-primary) !important;
  transform: none !important;
}
[data-testid="control-button-playpause"] svg,
[data-testid="play-button"] svg,
[data-testid="login-button"] svg {
  fill: currentColor !important;
  color: inherit !important;
}
[data-testid="control-button-skip-forward"],
[data-testid="control-button-skip-back"],
[data-testid="control-button-repeat"],
[data-testid="control-button-shuffle"] {
  color: var(--md-on-surface-variant) !important;
  border-radius: 50% !important;
}
[data-testid="control-button-skip-forward"]:hover,
[data-testid="control-button-skip-back"]:hover {
  color: var(--md-on-surface) !important;
}
[data-testid="play-button"] {
  background-color: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  border-radius: 50% !important;
  box-shadow: 0 6px 18px color-mix(in srgb, var(--md-primary) 28%, transparent) !important;
}
[data-testid="play-button"]:hover {
  background-color: var(--md-primary-hover) !important;
  color: var(--md-on-primary) !important;
}
[data-testid="login-button"] {
  background-color: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  border-radius: 999px !important;
}
[data-testid="login-button"]:hover {
  background-color: var(--md-primary-hover) !important;
  color: var(--md-on-primary) !important;
}
[data-testid="signup-button"] {
  color: var(--md-on-surface) !important;
  border-radius: 999px !important;
}
[data-testid="signup-button"]:hover {
  color: var(--md-primary) !important;
}
[data-testid="search-input"] {
  background-color: var(--md-surface-container-high) !important;
  color: var(--md-on-surface) !important;
  border: 1px solid var(--md-outline-variant) !important;
  border-radius: 999px !important;
}
[data-testid="search-input"]::placeholder {
  color: var(--md-on-surface-variant) !important;
}
[data-testid="search-input"]:focus-within,
[data-testid="search-input"]:focus {
  border-color: var(--md-primary) !important;
  outline: none !important;
}
[data-testid="progress-bar-background"] {
  background-color: color-mix(in srgb, var(--md-primary) 24%, transparent) !important;
  border-radius: 999px !important;
}
[data-testid="card-image"] {
  border-radius: 12px !important;
}
[data-encore-id="buttonPrimary"] {
  background-color: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  border-radius: 999px !important;
}
[data-encore-id="buttonPrimary"]:hover {
  background-color: var(--md-primary-hover) !important;
}
[data-testid="volume-bar"] {
  color: var(--md-on-surface-variant) !important;
}

/* ---------- Settings-driven modes ---------- */
${settings.style === 'glass' ? buildGlassCss() : ''}
${settings.adBlock ? buildAdBlockCss() : ''}
${noAnimCss}
`;
}

module.exports = { buildSiteCss };
