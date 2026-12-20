const { ipcRenderer } = require('electron');

// Local shell for Sonora. Exposed to shell.html only (contextIsolation enabled).
// The remote music service lives in a separate WebContentsView managed by main.cjs.

const FALLBACK_THEME = {
  primary: '#D0BCFF',
  onPrimary: '#381E72',
  primaryContainer: '#4F378B',
  onPrimaryContainer: '#EADDFF',
  secondary: '#CCC2DC',
  onSecondary: '#332D41',
  secondaryContainer: '#4A4458',
  onSecondaryContainer: '#E8DEF8',
  tertiary: '#EFB8C8',
  onTertiary: '#492532',
  tertiaryContainer: '#633B48',
  onTertiaryContainer: '#FFD8E4',
  surface: '#141218',
  onSurface: '#E6E0E9',
  surfaceContainerLowest: '#0F0D13',
  surfaceContainerLow: '#1D1B20',
  surfaceContainer: '#211F26',
  surfaceContainerHigh: '#2B2930',
  surfaceContainerHighest: '#36343B',
  onSurfaceVariant: '#CAC4D0',
  outline: '#938F99',
  outlineVariant: '#49454F',
  error: '#F2B8B5',
  errorContainer: '#8C1D18',
  onErrorContainer: '#F9DEDC',
};

// Palette key -> CSS custom property used by shell.html.
const THEME_VAR_MAP = {
  primary: '--md-primary',
  onPrimary: '--md-on-primary',
  primaryContainer: '--md-primary-container',
  onPrimaryContainer: '--md-on-primary-container',
  secondary: '--md-secondary',
  onSecondary: '--md-on-secondary',
  secondaryContainer: '--md-secondary-container',
  onSecondaryContainer: '--md-on-secondary-container',
  tertiary: '--md-tertiary',
  onTertiary: '--md-on-tertiary',
  tertiaryContainer: '--md-tertiary-container',
  onTertiaryContainer: '--md-on-tertiary-container',
  surface: '--md-surface',
  onSurface: '--md-on-surface',
  surfaceContainerLowest: '--md-surface-container-lowest',
  surfaceContainerLow: '--md-surface-container-low',
  surfaceContainer: '--md-surface-container',
  surfaceContainerHigh: '--md-surface-container-high',
  surfaceContainerHighest: '--md-surface-container-highest',
  onSurfaceVariant: '--md-on-surface-variant',
  outline: '--md-outline',
  outlineVariant: '--md-outline-variant',
  error: '--md-error',
  errorContainer: '--md-error-container',
  onErrorContainer: '--md-on-error-container',
};

const DEFAULT_SETTINGS = {
  privacyFilter: true,
  adBlock: true,
  compactMode: false,
  animations: true,
  startService: 'yandex',
  theme: 'violet',
  style: 'material',
  extensions: {},
};

const SERVICE_LABELS = {
  yandex: 'Яндекс Музыка',
  ytmusic: 'YouTube Music',
  soundcloud: 'SoundCloud',
  spotify: 'Spotify',
};

const CHECK_SVG_PATH = 'm5 12.5 4.5 4.5L19 7.5';

let themes = {};
let settings = { ...DEFAULT_SETTINGS, extensions: {} };
let extensionData = { dir: '', list: [] };
let nav = {
  service: 'yandex',
  url: '',
  title: '',
  canGoBack: false,
  canGoForward: false,
  loading: false,
};
let panelOpen = false;
let maximized = false;
let els = null;

function byId(id) {
  return document.getElementById(id);
}

function applyTheme() {
  const root = document.documentElement;
  const theme = themes[settings.theme] || themes.violet || FALLBACK_THEME;
  for (const [key, cssVar] of Object.entries(THEME_VAR_MAP)) {
    if (typeof theme[key] === 'string') {
      root.style.setProperty(cssVar, theme[key]);
    }
  }
  const style = settings.style === 'glass' ? 'glass' : 'material';
  root.dataset.style = style;
  root.classList.toggle('glass', style === 'glass');
}

function applySwatches(card, theme) {
  card.style.setProperty('--sw-surface', theme.surface);
  card.style.setProperty('--sw-primary', theme.primary);
  card.style.setProperty('--sw-primary-container', theme.primaryContainer);
  card.style.setProperty('--sw-high', theme.surfaceContainerHigh);
  card.style.setProperty('--sw-outline', theme.outline);
}

// Theme cards are generated from the palettes sent by main.cjs (palettes.cjs).
function renderThemeCards() {
  if (!els || !els.themeGrid) return;
  const keys = Object.keys(themes);
  if (!keys.length) return;
  els.themeGrid.textContent = '';
  for (const key of keys) {
    const theme = themes[key];
    const card = document.createElement('button');
    card.className = 'theme-card';
    card.type = 'button';
    card.setAttribute('role', 'radio');
    card.dataset.theme = key;
    card.setAttribute('aria-checked', 'false');
    card.title = theme.label || key;

    const preview = document.createElement('span');
    preview.className = 'theme-preview';
    preview.setAttribute('aria-hidden', 'true');
    for (const cls of ['p-a', 'p-b', 'p-c']) {
      const dot = document.createElement('i');
      dot.className = cls;
      preview.appendChild(dot);
    }

    const name = document.createElement('span');
    name.className = 'theme-name';
    name.textContent = theme.label || key;

    const check = document.createElement('span');
    check.className = 'theme-check';
    check.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '3');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', CHECK_SVG_PATH);
    svg.appendChild(path);
    check.appendChild(svg);

    card.append(preview, name, check);
    applySwatches(card, theme);
    els.themeGrid.appendChild(card);
  }
}

function renderStyleCards() {
  if (!els) return;
  document.querySelectorAll('.style-card').forEach((card) => {
    card.setAttribute('aria-checked', String(card.dataset.style === (settings.style || 'material')));
  });
}

function renderStartCards() {
  if (!els) return;
  document.querySelectorAll('.start-card').forEach((card) => {
    card.setAttribute('aria-checked', String(card.dataset.service === (settings.startService || 'yandex')));
  });
}

function showFormMessage(el, text, isError) {
  if (!el) return;
  if (!text) {
    el.hidden = true;
    el.textContent = '';
    el.classList.remove('error');
    return;
  }
  el.hidden = false;
  el.textContent = text;
  el.classList.toggle('error', !!isError);
}

function renderExtensions() {
  if (!els || !els.extList) return;
  const list = Array.isArray(extensionData.list) ? extensionData.list : [];
  els.extList.textContent = '';
  const userOff = settings.extensions || {};

  if (!list.length) {
    const empty = document.createElement('p');
    empty.className = 'ext-empty';
    empty.textContent = 'Пока нет дополнений. Положите файл *.sonora.js в папку дополнений и нажмите «Обновить» — он появится здесь с переключателем.';
    els.extList.appendChild(empty);
  }

  for (const ext of list) {
    const card = document.createElement('div');
    card.className = 'ext-card' + (ext.error ? ' error' : '');
    card.dataset.extId = ext.id;

    const head = document.createElement('div');
    head.className = 'ext-head';

    const icon = document.createElement('span');
    icon.className = 'ext-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = ext.icon || '🧩';

    const meta = document.createElement('div');
    meta.className = 'ext-meta';
    const name = document.createElement('span');
    name.className = 'ext-name';
    name.textContent = ext.name || ext.id;
    const sub = document.createElement('span');
    sub.className = 'ext-sub';
    const version = ext.version ? `v${ext.version} · ` : '';
    sub.textContent = `${version}${ext.file || ''}`;
    meta.append(name, sub);

    const sw = document.createElement('button');
    sw.className = 'switch';
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-label', `Включить дополнение ${ext.name || ext.id}`);
    const enabled = !ext.error && userOff[ext.id] !== false;
    sw.setAttribute('aria-checked', String(enabled));
    if (ext.error) sw.disabled = true;
    const thumb = document.createElement('span');
    thumb.className = 'switch-thumb';
    sw.appendChild(thumb);
    sw.addEventListener('click', () => {
      if (ext.error) return;
      const next = sw.getAttribute('aria-checked') !== 'true';
      setExtension(ext.id, next);
    });

    head.append(icon, meta, sw);
    card.appendChild(head);

    if (ext.description) {
      const desc = document.createElement('p');
      desc.className = 'ext-desc';
      desc.textContent = ext.description;
      card.appendChild(desc);
    }

    const tags = document.createElement('div');
    tags.className = 'ext-tags';
    const services = Array.isArray(ext.services) ? ext.services : [];
    for (const svc of services) {
      const chip = document.createElement('span');
      chip.className = `ext-chip svc-${svc}`;
      chip.textContent = SERVICE_LABELS[svc] || svc;
      tags.appendChild(chip);
    }
    if (ext.hasCss) {
      const chip = document.createElement('span');
      chip.className = 'ext-chip kind';
      chip.textContent = 'CSS';
      tags.appendChild(chip);
    }
    if (ext.hasJs) {
      const chip = document.createElement('span');
      chip.className = 'ext-chip kind';
      chip.textContent = 'JS';
      tags.appendChild(chip);
    }
    if (ext.error) {
      const err = document.createElement('p');
      err.className = 'ext-error';
      err.textContent = `Ошибка: ${ext.error}`;
      card.appendChild(err);
    }
    if (tags.childNodes.length) card.appendChild(tags);
    els.extList.appendChild(card);
  }

  if (els.extDirHint) {
    els.extDirHint.textContent = extensionData.dir ? `Папка: ${extensionData.dir}` : '';
    els.extDirHint.title = extensionData.dir || '';
  }
}

function renderSettings() {
  if (!els) return;
  document.documentElement.classList.toggle('no-anim', settings.animations === false);

  els.swPrivacy.setAttribute('aria-checked', String(!!settings.privacyFilter));
  els.swAdblock.setAttribute('aria-checked', String(!!settings.adBlock));
  els.swCompact.setAttribute('aria-checked', String(!!settings.compactMode));
  els.swAnim.setAttribute('aria-checked', String(settings.animations !== false));

  document.querySelectorAll('.theme-card').forEach((card) => {
    card.setAttribute('aria-checked', String(card.dataset.theme === settings.theme));
  });
  renderStyleCards();
  renderStartCards();

  els.note.classList.toggle('off', !settings.privacyFilter);
  els.noteText.textContent = settings.privacyFilter
    ? 'Фильтр включён. Запросы к известным аналитическим и рекламным хостам отменяются локально.'
    : 'Фильтр выключен. Все запросы страницы обрабатываются как обычно.';

  if (els.adblockNote) {
    els.adblockNote.textContent = settings.adBlock
      ? 'Блокировщик включён: рекламные хосты и баннеры YouTube Music, SoundCloud и Spotify скрываются локально. Это best-effort — рекламные вставки, которые сервис отдаёт вместе с аудиопотоком, могут остаться; переключите, если что-то сломалось.'
      : 'Блокировщик выключен: рекламные запросы и баннеры сервисов не фильтруются.';
  }

  applyTheme();

  if (els.panelCaption) {
    const styleName = settings.style === 'glass' ? 'Liquid Glass' : 'Material You';
    els.panelCaption.textContent = `Sonora · ${styleName}`;
  }
}

function renderNav() {
  if (!els) return;
  const activeService = nav.service || 'yandex';
  els.svcButtons.forEach((btn) => {
    const on = btn.dataset.service === activeService;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
  });

  els.navBack.disabled = !nav.canGoBack;
  els.navForward.disabled = !nav.canGoForward;

  const loading = !!nav.loading;
  els.topbar.classList.toggle('loading', loading);
  const reloadTitle = loading ? 'Остановить загрузку' : 'Обновить (F5)';
  els.navReload.title = reloadTitle;
  els.navReload.setAttribute('aria-label', loading ? 'Остановить загрузку' : 'Обновить');

  const title = nav.title || '';
  els.pageTitle.textContent = title;
  els.pageTitle.title = title;
  if (title) document.title = `${title} — Sonora`;
  else document.title = 'Sonora';
}

function renderPanel() {
  if (!els) return;
  els.panel.classList.toggle('open', panelOpen);
  els.panel.setAttribute('aria-hidden', String(!panelOpen));
  els.btnSettings.classList.toggle('active', panelOpen);
  els.btnSettings.setAttribute('aria-expanded', String(panelOpen));
}

function renderWindowState() {
  if (!els) return;
  document.documentElement.classList.toggle('maximized', !!maximized);
  els.winMax.title = maximized ? 'Восстановить' : 'Развернуть';
  els.winMax.setAttribute('aria-label', maximized ? 'Восстановить' : 'Развернуть');
}

function setPanelOpen(open) {
  panelOpen = !!open;
  renderPanel();
  ipcRenderer.invoke('sonora:panel', { open: panelOpen }).catch(() => {});
}

function updateSetting(key, value) {
  settings = { ...settings, [key]: value };
  renderSettings();
  ipcRenderer
    .invoke('sonora:set-settings', { [key]: value })
    .then((saved) => {
      if (saved && typeof saved === 'object') {
        settings = { ...settings, ...saved };
        renderSettings();
      }
    })
    .catch(() => {});
}

function setExtension(id, enabled) {
  ipcRenderer
    .invoke('sonora:set-extension', { id, enabled: !!enabled })
    .then((res) => {
      if (!res || typeof res !== 'object') return;
      if (res.settings && typeof res.settings === 'object') settings = { ...settings, ...res.settings };
      if (res.extensions && typeof res.extensions === 'object') extensionData = res.extensions;
      renderSettings();
      renderExtensions();
    })
    .catch(() => {});
}

function submitOpenUrl() {
  const input = els.inputUrl;
  const raw = input ? input.value.trim() : '';
  if (!raw) {
    showFormMessage(els.urlMsg, 'Введите ссылку, например https://example.com', true);
    if (input) input.focus();
    return;
  }
  const btn = els.btnOpenUrl;
  if (btn) btn.disabled = true;
  showFormMessage(els.urlMsg, 'Открываю…', false);
  ipcRenderer
    .invoke('sonora:open-url', raw)
    .then((res) => {
      if (res && res.ok) {
        if (input) input.value = '';
        showFormMessage(els.urlMsg, '', false);
      } else {
        showFormMessage(els.urlMsg, (res && res.error) || 'Не удалось открыть ссылку', true);
      }
    })
    .catch((err) => showFormMessage(els.urlMsg, `Ошибка: ${(err && err.message) || err}`, true))
    .finally(() => {
      if (btn) btn.disabled = false;
    });
}

function applyInstallResult(res) {
  if (!res || typeof res !== 'object' || res.canceled) return;
  if (res.settings && typeof res.settings === 'object') settings = { ...settings, ...res.settings };
  if (res.extensions && typeof res.extensions === 'object') extensionData = res.extensions;
  renderSettings();
  renderExtensions();
  const installed = Array.isArray(res.installed) ? res.installed : [];
  const errors = Array.isArray(res.errors) ? res.errors.filter(Boolean) : [];
  const parts = [];
  if (installed.length) {
    parts.push(`Установлено: ${installed.map((e) => e.name || e.id).join(', ')}. Дополнение включено.`);
  }
  if (errors.length) parts.push(`Не удалось: ${errors.join('; ')}`);
  if (!parts.length) parts.push('Готово.');
  showFormMessage(els.extMsg, parts.join(' '), errors.length > 0);
}

function installExtensionFromFile() {
  showFormMessage(els.extMsg, '', false);
  ipcRenderer
    .invoke('sonora:install-extension-file')
    .then(applyInstallResult)
    .catch((err) => showFormMessage(els.extMsg, `Ошибка установки: ${(err && err.message) || err}`, true));
}

function installExtensionFromUrl() {
  const input = els.inputExtUrl;
  const raw = input ? input.value.trim() : '';
  if (!raw) {
    showFormMessage(els.extMsg, 'Вставьте ссылку на файл *.sonora.js', true);
    if (input) input.focus();
    return;
  }
  const btn = els.btnExtUrl;
  const label = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Загружаю…';
  }
  showFormMessage(els.extMsg, 'Скачиваю дополнение…', false);
  ipcRenderer
    .invoke('sonora:install-extension-url', raw)
    .then((res) => {
      applyInstallResult(res);
      if (res && res.ok && input) input.value = '';
    })
    .catch((err) => showFormMessage(els.extMsg, `Ошибка установки: ${(err && err.message) || err}`, true))
    .finally(() => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = label;
      }
    });
}

function navigate(action) {
  ipcRenderer.invoke('sonora:navigate', action).catch(() => {});
}

function selectService(service) {
  if (panelOpen) setPanelOpen(false);
  navigate(service);
}

function wireEvents() {
  els.svcButtons.forEach((btn) => {
    btn.addEventListener('click', () => selectService(btn.dataset.service));
  });

  els.navBack.addEventListener('click', () => navigate('back'));
  els.navForward.addEventListener('click', () => navigate('forward'));
  els.navReload.addEventListener('click', () => navigate(nav.loading ? 'stop' : 'reload'));

  els.btnExternal.addEventListener('click', () => {
    ipcRenderer.invoke('sonora:open-external').catch(() => {});
  });

  els.btnSettings.addEventListener('click', () => setPanelOpen(!panelOpen));
  els.panelClose.addEventListener('click', () => setPanelOpen(false));

  els.winMin.addEventListener('click', () => {
    ipcRenderer.invoke('sonora:window', 'minimize').catch(() => {});
  });
  els.winMax.addEventListener('click', () => {
    ipcRenderer.invoke('sonora:window', 'maximize').catch(() => {});
  });
  els.winClose.addEventListener('click', () => {
    ipcRenderer.invoke('sonora:window', 'close').catch(() => {});
  });

  if (els.themeGrid) {
    els.themeGrid.addEventListener('click', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('.theme-card') : null;
      if (card && card.dataset.theme) updateSetting('theme', card.dataset.theme);
    });
  }

  document.querySelectorAll('.style-card').forEach((card) => {
    card.addEventListener('click', () => updateSetting('style', card.dataset.style === 'glass' ? 'glass' : 'material'));
  });

  els.swPrivacy.addEventListener('click', () => updateSetting('privacyFilter', !settings.privacyFilter));
  els.swAdblock.addEventListener('click', () => updateSetting('adBlock', !settings.adBlock));
  els.swCompact.addEventListener('click', () => updateSetting('compactMode', !settings.compactMode));
  els.swAnim.addEventListener('click', () => updateSetting('animations', settings.animations === false));

  if (els.startGrid) {
    els.startGrid.addEventListener('click', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('.start-card') : null;
      if (card && card.dataset.service) updateSetting('startService', card.dataset.service);
    });
  }

  if (els.btnOpenUrl) els.btnOpenUrl.addEventListener('click', submitOpenUrl);
  if (els.inputUrl) {
    els.inputUrl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitOpenUrl();
      }
    });
  }

  if (els.btnExtInstall) els.btnExtInstall.addEventListener('click', installExtensionFromFile);
  if (els.btnExtUrl) els.btnExtUrl.addEventListener('click', installExtensionFromUrl);
  if (els.inputExtUrl) {
    els.inputExtUrl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        installExtensionFromUrl();
      }
    });
  }

  if (els.btnExtFolder) {
    els.btnExtFolder.addEventListener('click', () => {
      ipcRenderer.invoke('sonora:open-extensions-folder').catch(() => {});
    });
  }
  if (els.btnExtRefresh) {
    els.btnExtRefresh.addEventListener('click', () => {
      ipcRenderer
        .invoke('sonora:refresh-extensions')
        .then((state) => {
          if (state && typeof state === 'object') {
            extensionData = state;
            renderExtensions();
          }
        })
        .catch(() => {});
    });
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panelOpen) {
      e.preventDefault();
      setPanelOpen(false);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      ipcRenderer.invoke('sonora:media', e.key === 'ArrowRight' ? 'next' : 'prev').catch(() => {});
    }
  });

  ipcRenderer.on('sonora:settings', (_e, next) => {
    if (!next || typeof next !== 'object') return;
    settings = { ...settings, ...next };
    renderSettings();
    renderExtensions();
  });

  ipcRenderer.on('sonora:extensions', (_e, next) => {
    if (!next || typeof next !== 'object') return;
    extensionData = next;
    renderExtensions();
  });

  ipcRenderer.on('sonora:nav-state', (_e, next) => {
    if (!next || typeof next !== 'object') return;
    nav = { ...nav, ...next };
    renderNav();
  });

  ipcRenderer.on('sonora:panel-state', (_e, payload) => {
    panelOpen = !!(payload && payload.open);
    renderPanel();
  });

  ipcRenderer.on('sonora:window-state', (_e, state) => {
    maximized = !!(state && state.maximized);
    renderWindowState();
  });
}

async function init() {
  els = {
    topbar: byId('topbar'),
    svcButtons: Array.from(document.querySelectorAll('.svc')),
    navBack: byId('nav-back'),
    navForward: byId('nav-forward'),
    navReload: byId('nav-reload'),
    pageTitle: byId('page-title'),
    btnExternal: byId('btn-external'),
    btnSettings: byId('btn-settings'),
    winMin: byId('win-min'),
    winMax: byId('win-max'),
    winClose: byId('win-close'),
    panel: byId('panel'),
    panelClose: byId('panel-close'),
    panelCaption: byId('panel-caption'),
    themeGrid: byId('theme-grid'),
    swPrivacy: byId('sw-privacy'),
    swAdblock: byId('sw-adblock'),
    swCompact: byId('sw-compact'),
    swAnim: byId('sw-anim'),
    note: byId('privacy-note'),
    noteText: byId('privacy-note-text'),
    adblockNote: byId('adblock-note'),
    extList: byId('ext-list'),
    extDirHint: byId('ext-dir-hint'),
    btnExtFolder: byId('btn-ext-folder'),
    btnExtRefresh: byId('btn-ext-refresh'),
    startGrid: byId('start-grid'),
    inputUrl: byId('input-url'),
    btnOpenUrl: byId('btn-open-url'),
    urlMsg: byId('url-msg'),
    btnExtInstall: byId('btn-ext-install'),
    inputExtUrl: byId('input-ext-url'),
    btnExtUrl: byId('btn-ext-url'),
    extMsg: byId('ext-msg'),
  };

  wireEvents();
  renderSettings();
  renderNav();
  renderPanel();
  renderWindowState();

  try {
    const boot = await ipcRenderer.invoke('sonora:get-bootstrap');
    if (boot && typeof boot === 'object') {
      if (boot.themes && typeof boot.themes === 'object') themes = boot.themes;
      if (boot.settings && typeof boot.settings === 'object') {
        settings = { ...settings, ...boot.settings, extensions: { ...(boot.settings.extensions || {}) } };
      }
      if (boot.extensions && typeof boot.extensions === 'object') extensionData = boot.extensions;
      if (boot.nav && typeof boot.nav === 'object') nav = { ...nav, ...boot.nav };

      const rootStyle = document.documentElement.style;
      if (boot.topBarHeight) rootStyle.setProperty('--topbar-h', `${boot.topBarHeight}px`);
      if (boot.panelWidth) rootStyle.setProperty('--panel-w', `${boot.panelWidth}px`);

      renderThemeCards();
      renderSettings();
      renderExtensions();
      renderNav();
    }
  } catch {}

  try {
    const state = await ipcRenderer.invoke('sonora:window-state');
    if (state && typeof state === 'object') {
      maximized = !!state.maximized;
      renderWindowState();
    }
  } catch {}
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
