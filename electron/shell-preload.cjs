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

const FALLBACK_SERVICE_IDS = ['yandex', 'ytmusic', 'soundcloud', 'spotify', 'vk'];

const DEFAULT_SETTINGS = {
  privacyFilter: true,
  adBlock: true,
  adblockOff: {},
  fckCensor: false,
  promoCleanup: true,
  compactMode: false,
  animations: true,
  startService: 'yandex',
  theme: 'violet',
  style: 'material',
  serviceThemes: { yandex: true, ytmusic: true, soundcloud: true, spotify: true, vk: true },
  serviceOrder: FALLBACK_SERVICE_IDS.slice(),
  enabledServices: FALLBACK_SERVICE_IDS.slice(),
  discordRpc: false,
  discordAppId: '',
  discordPausedStatus: false,
  extensions: {},
};

const CHECK_SVG_PATH = 'm5 12.5 4.5 4.5L19 7.5';

let themes = {};
let settings = { ...DEFAULT_SETTINGS, adblockOff: {}, serviceThemes: { ...DEFAULT_SETTINGS.serviceThemes } };
let services = {};
let serviceIds = FALLBACK_SERVICE_IDS.slice();
let icons = { logo: '', heart: '', services: {}, colors: {}, supportUrl: 'https://dalink.to/zaqod', repoUrl: 'https://github.com/Zaqod/sonora' };
let extensionData = { dir: '', list: [] };
let nav = {
  service: 'yandex',
  url: '',
  title: '',
  canGoBack: false,
  canGoForward: false,
  loading: false,
};
let discordState = { state: 'disabled', error: '', enabled: false, appId: '' };
let fckState = { enabled: false, ready: false, loading: false, stale: false, error: '', counts: { tracks: 0, albums: 0, artists: 0 } };
let windowState = { maximized: false, fullscreen: false, fsBarVisible: true };
let fsPeekHeight = 4;
let appVersion = '';
let panelOpen = false;
let els = null;
let tabsHintTimer = null;

function byId(id) {
  return document.getElementById(id);
}

function serviceMeta(id) {
  const meta = services[id];
  if (meta && typeof meta === 'object') return meta;
  return { id, label: id, shortLabel: id, url: '', color: '#888888', initial: String(id || '?').slice(0, 2).toUpperCase(), hosts: [] };
}

function orderedServices() {
  const base = Array.isArray(settings.serviceOrder) && settings.serviceOrder.length ? settings.serviceOrder : serviceIds;
  const out = [];
  for (const id of base) {
    if (serviceIds.includes(id) && !out.includes(id)) out.push(id);
  }
  for (const id of serviceIds) {
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function enabledServices() {
  const enabled = Array.isArray(settings.enabledServices) ? settings.enabledServices : serviceIds;
  return orderedServices().filter((id) => enabled.includes(id));
}

function activeService() {
  // Текущий сервис по URL страницы (для произвольных сайтов — пусто).
  if (nav && nav.url && /^https?:/i.test(nav.url)) {
    try {
      const host = new URL(nav.url).hostname.toLowerCase();
      for (const id of orderedServices()) {
        const hosts = serviceMeta(id).hosts || [];
        if (hosts.some((h) => host === h || host.endsWith(`.${h}`))) return id;
      }
      return '';
    } catch {}
  }
  return services[nav.service] ? nav.service : '';
}

/* ------------------------------------------------------------------ */
/* Icons / theme                                                       */
/* ------------------------------------------------------------------ */

function applyIcons() {
  if (!els) return;
  if (els.brandLogo) {
    const logo = icons.logo || icons.services?.yandex || '';
    if (logo) els.brandLogo.src = logo;
  }
  if (els.supportHeart) {
    if (icons.heart) els.supportHeart.src = icons.heart;
    else els.supportHeart.hidden = true;
  }
}

function makeServiceIcon(id) {
  const meta = serviceMeta(id);
  const wrap = document.createElement('span');
  wrap.className = 'svc-icon';
  wrap.setAttribute('aria-hidden', 'true');
  const src = icons.services && icons.services[id];
  if (src) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.draggable = false;
    wrap.appendChild(img);
  } else {
    wrap.textContent = meta.initial || String(meta.label || id).slice(0, 1).toUpperCase();
    wrap.style.background = meta.color || '#888888';
    wrap.style.color = id === 'yandex' ? '#141414' : '#FFFFFF';
  }
  return wrap;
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

/* ------------------------------------------------------------------ */
/* Service tabs (top bar), start cards, per-service themes, tab manager */
/* ------------------------------------------------------------------ */

function renderServiceTabs() {
  if (!els || !els.serviceSwitch) return;
  els.serviceSwitch.textContent = '';
  const enabled = enabledServices();
  for (const id of enabled) {
    const meta = serviceMeta(id);
    const btn = document.createElement('button');
    btn.className = 'svc';
    btn.id = `svc-${id}`;
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.dataset.service = id;
    btn.setAttribute('aria-selected', 'false');
    btn.title = `Открыть ${meta.label}`;
    btn.appendChild(makeServiceIcon(id));
    const label = document.createElement('span');
    label.className = 'svc-label';
    label.textContent = meta.shortLabel || meta.label;
    btn.appendChild(label);
    els.serviceSwitch.appendChild(btn);
  }
}

function renderStartCards() {
  if (!els || !els.startGrid) return;
  els.startGrid.textContent = '';
  for (const id of enabledServices()) {
    const meta = serviceMeta(id);
    const card = document.createElement('button');
    card.className = 'start-card';
    card.type = 'button';
    card.setAttribute('role', 'radio');
    card.dataset.service = id;
    const checked = settings.startService === id;
    card.setAttribute('aria-checked', String(checked));
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = (icons.colors && icons.colors[id]) || meta.color || '#888888';
    dot.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.className = 'start-name';
    text.textContent = meta.label;
    card.append(dot, text);
    els.startGrid.appendChild(card);
  }
}

function renderServiceThemes() {
  if (!els || !els.serviceThemes) return;
  els.serviceThemes.textContent = '';
  const map = settings.serviceThemes || {};
  for (const id of orderedServices()) {
    const meta = serviceMeta(id);
    const row = document.createElement('div');
    row.className = 'svc-theme-row';
    row.dataset.service = id;
    row.appendChild(makeServiceIcon(id));
    const name = document.createElement('span');
    name.className = 'svc-theme-name';
    name.textContent = meta.label;
    const sw = document.createElement('button');
    sw.className = 'switch';
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-label', `Своя тема для ${meta.label}`);
    sw.setAttribute('aria-checked', String(map[id] !== false));
    const thumb = document.createElement('span');
    thumb.className = 'switch-thumb';
    sw.appendChild(thumb);
    row.append(name, sw);
    els.serviceThemes.appendChild(row);
  }
}

function renderTabsManager() {
  if (!els || !els.tabsManager) return;
  els.tabsManager.textContent = '';
  const order = orderedServices();
  const enabled = enabledServices();
  order.forEach((id, index) => {
    const meta = serviceMeta(id);
    const on = enabled.includes(id);
    const row = document.createElement('div');
    row.className = 'tab-row' + (enabled.length <= 1 && on ? ' only-one' : '');
    row.dataset.service = id;
    row.setAttribute('role', 'listitem');
    row.setAttribute('draggable', 'true');

    const handle = document.createElement('span');
    handle.className = 'tab-handle';
    handle.setAttribute('aria-hidden', 'true');
    handle.title = 'Перетащите, чтобы изменить порядок';
    const grip = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    grip.setAttribute('viewBox', '0 0 16 16');
    grip.setAttribute('fill', 'currentColor');
    for (const cy of [3, 8, 13]) {
      for (const cx of [5, 11]) {
        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('cx', String(cx));
        c.setAttribute('cy', String(cy));
        c.setAttribute('r', '1.35');
        grip.appendChild(c);
      }
    }
    handle.appendChild(grip);

    row.appendChild(handle);
    row.appendChild(makeServiceIcon(id));

    const name = document.createElement('span');
    name.className = 'tab-name';
    name.textContent = meta.label;
    row.appendChild(name);

    const orderBox = document.createElement('span');
    orderBox.className = 'tab-order';
    const up = document.createElement('button');
    up.type = 'button';
    up.dataset.tabAction = 'up';
    up.title = 'Переместить выше';
    up.setAttribute('aria-label', `Переместить ${meta.label} выше`);
    up.disabled = index === 0;
    up.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 6-6 6 6"/></svg>';
    const down = document.createElement('button');
    down.type = 'button';
    down.dataset.tabAction = 'down';
    down.title = 'Переместить ниже';
    down.setAttribute('aria-label', `Переместить ${meta.label} ниже`);
    down.disabled = index === order.length - 1;
    down.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    orderBox.append(up, down);
    row.appendChild(orderBox);

    const sw = document.createElement('button');
    sw.className = 'switch';
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.dataset.tabAction = 'toggle';
    sw.setAttribute('aria-label', `Показывать вкладку ${meta.label}`);
    sw.setAttribute('aria-checked', String(on));
    const thumb = document.createElement('span');
    thumb.className = 'switch-thumb';
    sw.appendChild(thumb);
    row.appendChild(sw);

    row.addEventListener('dragstart', (e) => {
      row.classList.add('dragging');
      try {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', id);
      } catch {}
    });
    row.addEventListener('dragend', () => {
      row.classList.remove('dragging');
      els.tabsManager.querySelectorAll('.drag-over').forEach((n) => n.classList.remove('drag-over'));
    });
    row.addEventListener('dragover', (e) => {
      if (!els.tabsManager.querySelector('.tab-row.dragging')) return;
      e.preventDefault();
      try {
        e.dataTransfer.dropEffect = 'move';
      } catch {}
      row.classList.add('drag-over');
    });
    row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      row.classList.remove('drag-over');
      let sourceId = '';
      try {
        sourceId = e.dataTransfer.getData('text/plain');
      } catch {}
      if (!sourceId) {
        const dragging = els.tabsManager.querySelector('.tab-row.dragging');
        sourceId = dragging ? dragging.dataset.service : '';
      }
      if (sourceId && sourceId !== id) dropTab(sourceId, id);
    });

    els.tabsManager.appendChild(row);
  });
}

// Перетаскивание: source встаёт на место target (порядок остальных сохраняется).
function dropTab(sourceId, targetId) {
  const order = orderedServices();
  const from = order.indexOf(sourceId);
  const to = order.indexOf(targetId);
  if (from === -1 || to === -1 || from === to) return;
  order.splice(from, 1);
  order.splice(to, 0, sourceId);
  applyServiceOrder(order);
}

function applyServiceOrder(order) {
  const enabled = enabledServices();
  settings = {
    ...settings,
    serviceOrder: order.slice(),
    enabledServices: order.filter((id) => enabled.includes(id)),
  };
  renderUi();
  ipcRenderer
    .invoke('sonora:set-settings', { serviceOrder: order })
    .then((saved) => {
      if (saved && typeof saved === 'object') {
        mergeSavedSettings(saved);
        renderUi();
      }
    })
    .catch(() => {});
}

function setTabsHint(text, isError) {
  if (!els || !els.tabsHint) return;
  if (tabsHintTimer) clearTimeout(tabsHintTimer);
  els.tabsHint.textContent = text;
  els.tabsHint.classList.toggle('warn', !!isError);
  if (isError) {
    tabsHintTimer = setTimeout(() => {
      tabsHintTimer = null;
      if (!els || !els.tabsHint) return;
      els.tabsHint.classList.remove('warn');
      els.tabsHint.textContent = 'Изменения применяются сразу и сохраняются в настройках.';
    }, 2800);
  }
}

// Минимум одна видимая вкладка: последнюю включённую скрыть нельзя.
function toggleTabVisibility(id, force) {
  const order = orderedServices();
  const enabled = enabledServices();
  const on = enabled.includes(id);
  const nextOn = typeof force === 'boolean' ? force : !on;
  if (nextOn === on) return;
  if (!nextOn && enabled.length <= 1) {
    setTabsHint('Нельзя скрыть все вкладки — оставьте хотя бы одну видимую.', true);
    renderTabsManager();
    return;
  }
  const next = nextOn ? [...enabled, id] : enabled.filter((x) => x !== id);
  settings = { ...settings, enabledServices: order.filter((x) => next.includes(x)) };
  renderUi();
  ipcRenderer
    .invoke('sonora:set-settings', { enabledServices: next })
    .then((saved) => {
      if (saved && typeof saved === 'object') {
        mergeSavedSettings(saved);
        renderUi();
      }
    })
    .catch(() => {});
}

function moveTab(id, delta) {
  const order = orderedServices();
  const index = order.indexOf(id);
  const target = index + delta;
  if (index === -1 || target < 0 || target >= order.length) return;
  order.splice(index, 1);
  order.splice(target, 0, id);
  applyServiceOrder(order);
}

/* ------------------------------------------------------------------ */
/* Extensions                                                          */
/* ------------------------------------------------------------------ */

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
    const extServices = Array.isArray(ext.services) ? ext.services : [];
    for (const svc of extServices) {
      const chip = document.createElement('span');
      chip.className = `ext-chip svc-${svc}`;
      chip.textContent = serviceMeta(svc).label || svc;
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

/* ------------------------------------------------------------------ */
/* Settings UI                                                         */
/* ------------------------------------------------------------------ */

function discordStatusView() {
  const extra = 'https://github.com/Zaqod/sonora';
  if (!settings.discordRpc) return { text: 'Discord RPC выключен', cls: '' };
  const id = String(settings.discordAppId || '');
  if (!/^\d{15,32}$/.test(id)) {
    return { text: `Укажите Discord Application ID (15–32 цифры). Кнопка «Sonora на GitHub»: ${extra}`, cls: 'warn' };
  }
  const st = discordState || {};
  switch (st.state) {
    case 'connected':
      return { text: 'Подключено к Discord — статус обновляется по текущему треку.', cls: 'ok' };
    case 'connecting':
      return { text: 'Подключение к Discord…', cls: 'warn' };
    case 'retrying':
      return { text: `Discord не запущен или недоступен — тихий повтор подключения${st.error ? ` (${st.error})` : ''}.`, cls: 'warn' };
    case 'invalid-id':
      return { text: 'Некорректный Discord Application ID — нужен числовой ID из Discord Developer Portal.', cls: 'err' };
    case 'no-id':
      return { text: 'Discord Application ID не указан — RPC не подключён.', cls: 'warn' };
    default:
      return { text: st.error ? `Discord RPC: ${st.error}` : 'Ожидание подключения к Discord…', cls: '' };
  }
}

function fckStatusView() {
  if (!settings.fckCensor) return { text: 'FckCensor выключен — используется оригинальные метаданные Яндекса.', cls: '' };
  const st = fckState || {};
  const counts = st.counts || { tracks: 0, albums: 0, artists: 0 };
  if (st.error && !st.ready) return { text: `Не удалось загрузить данные FckCensor: ${st.error}`, cls: 'err' };
  if (st.loading && !st.ready) return { text: 'Загрузка данных FckCensor…', cls: 'warn' };
  if (st.ready) {
    const base = `Данные FckCensor: треки ${counts.tracks}, альбомы ${counts.albums}, исполнители ${counts.artists}.`;
    if (st.stale) return { text: `${base} Кэш устарел — обновление при следующей загрузке.`, cls: 'warn' };
    return { text: `${base} Адаптер активен на вкладке Яндекс Музыки.`, cls: 'ok' };
  }
  return { text: st.error ? `Ошибка FckCensor: ${st.error}` : 'Данные FckCensor ещё не загружены — включите вкладку Яндекс Музыки.', cls: 'warn' };
}

function renderServiceContext() {
  if (!els) return;
  const active = activeService();
  // Подсветка активной вкладки в верхней панели.
  if (els.serviceSwitch) {
    els.serviceSwitch.querySelectorAll('.svc').forEach((btn) => {
      const on = btn.dataset.service === (nav.service || 'yandex');
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    });
  }
  // Секция YouTube Music видна только на вкладке YouTube Music.
  if (els.grpYtmusic) els.grpYtmusic.hidden = active !== 'ytmusic';

  // Тумблер «Отключить блокировщик для этой вкладки».
  if (els.swAdblockTab) {
    if (!active) {
      els.swAdblockTab.disabled = true;
      els.swAdblockTab.setAttribute('aria-checked', 'false');
      if (els.adblockTabDesc) {
        els.adblockTabDesc.textContent = 'Откройте вкладку одного из 5 сервисов, чтобы отключить блокировщик только для неё.';
      }
    } else if (!settings.adBlock) {
      els.swAdblockTab.disabled = true;
      els.swAdblockTab.setAttribute('aria-checked', 'false');
      if (els.adblockTabDesc) {
        els.adblockTabDesc.textContent = `Глобальный блокировщик выключен, поэтому для «${serviceMeta(active).label}» он и так не действует.`;
      }
    } else {
      const off = !!(settings.adblockOff && settings.adblockOff[active] === true);
      els.swAdblockTab.disabled = false;
      els.swAdblockTab.setAttribute('aria-checked', String(off));
      if (els.adblockTabDesc) {
        els.adblockTabDesc.textContent = off
          ? `Для «${serviceMeta(active).label}» блокировщик отключён: реклама и трекеры на этой вкладке не фильтруются. Остальные вкладки не затронуты.`
          : `Действует только на «${serviceMeta(active).label}»: его запросы и page-level очистка не блокируются, остальные вкладки не затрагиваются.`;
      }
    }
  }
}

function renderSettings() {
  if (!els) return;
  document.documentElement.classList.toggle('no-anim', settings.animations === false);

  els.swPrivacy.setAttribute('aria-checked', String(!!settings.privacyFilter));
  els.swAdblock.setAttribute('aria-checked', String(!!settings.adBlock));
  els.swCompact.setAttribute('aria-checked', String(!!settings.compactMode));
  els.swAnim.setAttribute('aria-checked', String(settings.animations !== false));
  if (els.swPromo) els.swPromo.setAttribute('aria-checked', String(settings.promoCleanup !== false));
  if (els.swFck) els.swFck.setAttribute('aria-checked', String(!!settings.fckCensor));
  if (els.swDiscord) els.swDiscord.setAttribute('aria-checked', String(!!settings.discordRpc));
  if (els.swDiscordPaused) els.swDiscordPaused.setAttribute('aria-checked', String(!!settings.discordPausedStatus));

  if (els.inputDiscordId && document.activeElement !== els.inputDiscordId) {
    els.inputDiscordId.value = String(settings.discordAppId || '');
  }

  document.querySelectorAll('.theme-card').forEach((card) => {
    card.setAttribute('aria-checked', String(card.dataset.theme === settings.theme));
  });
  renderStyleCards();

  if (els.startGrid) {
    els.startGrid.querySelectorAll('.start-card').forEach((card) => {
      card.setAttribute('aria-checked', String(card.dataset.service === settings.startService));
    });
  }

  if (els.note && els.noteText) {
    els.note.classList.toggle('off', !settings.privacyFilter);
    els.noteText.textContent = settings.privacyFilter
      ? 'Фильтр включён. Запросы к известным аналитическим и рекламным хостам отменяются локально.'
      : 'Фильтр выключен. Все запросы страницы обрабатываются как обычно.';
  }

  if (els.adblockNote && els.adblockNoteText) {
    els.adblockNote.classList.toggle('off', !settings.adBlock);
    els.adblockNoteText.textContent = settings.adBlock
      ? 'Блокировщик включён для всех 5 сервисов: рекламные и трекерские запросы отменяются локально, баннеры скрываются, реклама YouTube Music ускоряется/пропускается, SoundCloud переключает рекламный трек, Spotify глушит и пропускает рекламные вставки. Это best-effort: реклама, склеенная сервером в аудиопоток (Spotify), может остаться — переключите, если что-то сломалось.'
      : 'Блокировщик выключен: рекламные запросы, баннеры и page-level адаптеры сервисов не применяются.';
  }

  if (els.discordStatus) {
    const view = discordStatusView();
    els.discordStatus.textContent = view.text;
    els.discordStatus.classList.toggle('ok', view.cls === 'ok');
    els.discordStatus.classList.toggle('warn', view.cls === 'warn');
    els.discordStatus.classList.toggle('err', view.cls === 'err');
  }

  if (els.fckStatus) {
    const view = fckStatusView();
    els.fckStatus.textContent = view.text;
    els.fckStatus.classList.toggle('ok', view.cls === 'ok');
    els.fckStatus.classList.toggle('warn', view.cls === 'warn');
    els.fckStatus.classList.toggle('err', view.cls === 'err');
  }

  if (els.aboutVersion) {
    els.aboutVersion.textContent = appVersion ? `Sonora ${appVersion} · Electron` : 'Sonora · Electron';
  }

  applyTheme();

  if (els.panelCaption) {
    const styleName = settings.style === 'glass' ? 'Liquid Glass' : 'Material You';
    const themeName = (themes[settings.theme] && themes[settings.theme].label) || settings.theme || '';
    els.panelCaption.textContent = `Sonora · ${themeName} · ${styleName}`;
  }

  renderServiceContext();
}

function renderNav() {
  if (!els) return;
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

  renderServiceContext();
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
  const root = document.documentElement;
  root.classList.toggle('maximized', !!windowState.maximized);
  root.classList.toggle('fs', !!windowState.fullscreen);
  // В полноэкранном режиме панель показывается только при fsBarVisible.
  root.classList.toggle('fs-bar', !windowState.fullscreen || !!windowState.fsBarVisible);
  if (els.winMax) {
    els.winMax.title = windowState.maximized ? 'Восстановить' : 'Развернуть';
    els.winMax.setAttribute('aria-label', windowState.maximized ? 'Восстановить' : 'Развернуть');
  }
  if (els.winFs) {
    const fs = !!windowState.fullscreen;
    els.winFs.title = fs ? 'Выйти из полноэкранного режима (F11 / Esc)' : 'На весь экран (F11)';
    els.winFs.setAttribute('aria-label', fs ? 'Выйти из полноэкранного режима' : 'На весь экран');
  }
}

function renderUi() {
  if (!els || !els.serviceSwitch) return;
  renderServiceTabs();
  renderStartCards();
  renderServiceThemes();
  renderTabsManager();
  renderSettings();
  renderNav();
  renderExtensions();
}

function mergeSavedSettings(saved) {
  if (!saved || typeof saved !== 'object') return;
  settings = {
    ...settings,
    ...saved,
    adblockOff: { ...(saved.adblockOff || {}) },
    serviceThemes: { ...DEFAULT_SETTINGS.serviceThemes, ...(saved.serviceThemes || {}) },
    extensions: { ...(saved.extensions || {}) },
  };
}

function setPanelOpen(open) {
  panelOpen = !!open;
  renderPanel();
  ipcRenderer.invoke('sonora:panel', { open: panelOpen }).catch(() => {});
}

function updateSetting(key, value) {
  if (key === 'serviceThemes') {
    settings = { ...settings, serviceThemes: { ...DEFAULT_SETTINGS.serviceThemes, ...(settings.serviceThemes || {}), ...(value || {}) } };
  } else if (key === 'adblockOff') {
    settings = { ...settings, adblockOff: { ...(value || {}) } };
  } else {
    settings = { ...settings, [key]: value };
  }
  renderUi();
  ipcRenderer
    .invoke('sonora:set-settings', { [key]: value })
    .then((saved) => {
      if (saved && typeof saved === 'object') {
        mergeSavedSettings(saved);
        renderUi();
      }
    })
    .catch(() => {});
}

function setExtension(id, enabled) {
  ipcRenderer
    .invoke('sonora:set-extension', { id, enabled: !!enabled })
    .then((res) => {
      if (!res || typeof res !== 'object') return;
      if (res.settings && typeof res.settings === 'object') mergeSavedSettings(res.settings);
      if (res.extensions && typeof res.extensions === 'object') extensionData = res.extensions;
      renderUi();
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
  if (res.settings && typeof res.settings === 'object') mergeSavedSettings(res.settings);
  if (res.extensions && typeof res.extensions === 'object') extensionData = res.extensions;
  renderUi();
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

function saveDiscordAppId() {
  const input = els.inputDiscordId;
  if (!input) return;
  const digits = String(input.value || '').replace(/\D+/g, '').slice(0, 32);
  input.value = digits;
  if (digits === String(settings.discordAppId || '')) return;
  updateSetting('discordAppId', digits);
}

function openLink(url) {
  if (!url) return;
  ipcRenderer.invoke('sonora:open-link', url).catch(() => {});
}

function navigate(action) {
  ipcRenderer.invoke('sonora:navigate', action).catch(() => {});
}

function selectService(service) {
  if (panelOpen) setPanelOpen(false);
  navigate(service);
}

/* ------------------------------------------------------------------ */
/* Fullscreen helpers                                                  */
/* ------------------------------------------------------------------ */

let fsBarPending = false;

function requestFullscreenBar(visible) {
  if (!windowState.fullscreen) return;
  if (!!windowState.fsBarVisible === !!visible) return;
  if (fsBarPending) return;
  fsBarPending = true;
  ipcRenderer
    .invoke('sonora:fullscreen-bar', !!visible)
    .then((state) => {
      if (state && typeof state === 'object') {
        windowState = { ...windowState, ...state };
        renderWindowState();
      }
    })
    .catch(() => {})
    .finally(() => {
      fsBarPending = false;
    });
}

/* ------------------------------------------------------------------ */
/* Focus reporting (Esc in fullscreen: не выходить из поля ввода)       */
/* ------------------------------------------------------------------ */

function isEditableElement(target) {
  try {
    if (!target || target.nodeType !== 1) return false;
    const tag = String(target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (target.isContentEditable) return true;
    const ce = target.getAttribute('contenteditable');
    return ce === '' || ce === 'true' || ce === 'plaintext-only';
  } catch {
    return false;
  }
}

function reportEditable(value) {
  try {
    ipcRenderer.send('sonora:focus-editable', !!value);
  } catch {}
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

function wireEvents() {
  // Вкладки сервисов (делегирование: перерисовываются динамически).
  els.serviceSwitch.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('.svc') : null;
    if (btn && btn.dataset.service) selectService(btn.dataset.service);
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
  if (els.winFs) {
    els.winFs.addEventListener('click', () => {
      ipcRenderer
        .invoke('sonora:fullscreen', 'toggle')
        .then((state) => {
          if (state && typeof state === 'object') {
            windowState = { ...windowState, ...state };
            renderWindowState();
          }
        })
        .catch(() => {});
    });
  }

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

  if (els.swPromo) els.swPromo.addEventListener('click', () => updateSetting('promoCleanup', settings.promoCleanup === false));
  if (els.swFck) els.swFck.addEventListener('click', () => updateSetting('fckCensor', !settings.fckCensor));
  if (els.swDiscord) els.swDiscord.addEventListener('click', () => updateSetting('discordRpc', !settings.discordRpc));
  if (els.swDiscordPaused) {
    els.swDiscordPaused.addEventListener('click', () => updateSetting('discordPausedStatus', !settings.discordPausedStatus));
  }

  if (els.swAdblockTab) {
    els.swAdblockTab.addEventListener('click', () => {
      const svc = activeService();
      if (!svc || els.swAdblockTab.disabled) return;
      const currentlyOff = !!(settings.adblockOff && settings.adblockOff[svc] === true);
      const nextMap = { ...(settings.adblockOff || {}), [svc]: !currentlyOff };
      updateSetting('adblockOff', nextMap);
    });
  }

  if (els.serviceThemes) {
    els.serviceThemes.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.svc-theme-row .switch') : null;
      if (!btn) return;
      const row = btn.closest('.svc-theme-row');
      const id = row && row.dataset.service;
      if (!id) return;
      const next = btn.getAttribute('aria-checked') !== 'true';
      updateSetting('serviceThemes', { ...(settings.serviceThemes || {}), [id]: next });
    });
  }

  if (els.tabsManager) {
    els.tabsManager.addEventListener('click', (e) => {
      const actionBtn = e.target && e.target.closest ? e.target.closest('[data-tab-action]') : null;
      if (!actionBtn || actionBtn.disabled) return;
      const row = actionBtn.closest('.tab-row');
      const id = row && row.dataset.service;
      if (!id) return;
      const action = actionBtn.dataset.tabAction;
      if (action === 'up') moveTab(id, -1);
      else if (action === 'down') moveTab(id, 1);
      else if (action === 'toggle') toggleTabVisibility(id, actionBtn.getAttribute('aria-checked') !== 'true');
    });
  }

  if (els.startGrid) {
    els.startGrid.addEventListener('click', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('.start-card') : null;
      if (card && card.dataset.service) updateSetting('startService', card.dataset.service);
    });
  }

  if (els.btnYtmLogin) {
    els.btnYtmLogin.addEventListener('click', () => {
      ipcRenderer.invoke('sonora:browser-login', 'ytmusic').catch(() => {});
    });
  }
  if (els.btnYtmReload) {
    els.btnYtmReload.addEventListener('click', () => navigate('reload'));
  }

  if (els.btnSupport) {
    els.btnSupport.addEventListener('click', () => openLink(icons.supportUrl || 'https://dalink.to/zaqod'));
  }
  if (els.btnRepo) {
    els.btnRepo.addEventListener('click', () => openLink(icons.repoUrl || 'https://github.com/Zaqod/sonora'));
  }

  if (els.btnDiscordSave) els.btnDiscordSave.addEventListener('click', saveDiscordAppId);
  if (els.inputDiscordId) {
    els.inputDiscordId.addEventListener('input', () => {
      const clean = els.inputDiscordId.value.replace(/\D+/g, '').slice(0, 32);
      if (clean !== els.inputDiscordId.value) els.inputDiscordId.value = clean;
    });
    els.inputDiscordId.addEventListener('change', saveDiscordAppId);
    els.inputDiscordId.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveDiscordAppId();
        els.inputDiscordId.blur();
      }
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
            renderUi();
          }
        })
        .catch(() => {});
    });
  }

  // Полноэкранная выпадающая панель: наведение на верхнюю полоску (4px)
  // показывает топбар, уход мыши с топбара — скрывает (если настройки закрыты).
  document.addEventListener('mousemove', (e) => {
    if (!windowState.fullscreen || windowState.fsBarVisible) return;
    if (e.clientY <= (fsPeekHeight || 4) + 2) requestFullscreenBar(true);
  });
  els.topbar.addEventListener('mouseleave', () => {
    if (!windowState.fullscreen || !windowState.fsBarVisible) return;
    if (panelOpen) return;
    requestFullscreenBar(false);
  });

  window.addEventListener('keydown', (e) => {
    if (isEditableElement(e.target)) return;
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

  // Отчёт о фокусе в полях ввода (main.cjs: Esc в fullscreen не выходит из поля).
  document.addEventListener('focusin', (e) => reportEditable(isEditableElement(e.target)), true);
  document.addEventListener(
    'focusout',
    () => {
      setTimeout(() => reportEditable(isEditableElement(document.activeElement)), 0);
    },
    true
  );

  ipcRenderer.on('sonora:settings', (_e, next) => {
    if (!next || typeof next !== 'object') return;
    mergeSavedSettings(next);
    renderUi();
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
    if (!state || typeof state !== 'object') return;
    windowState = { ...windowState, ...state };
    renderWindowState();
  });

  ipcRenderer.on('sonora:icons', (_e, next) => {
    if (!next || typeof next !== 'object') return;
    icons = { ...icons, ...next };
    applyIcons();
    renderUi();
  });

  ipcRenderer.on('sonora:discord-status', (_e, next) => {
    if (!next || typeof next !== 'object') return;
    discordState = { ...discordState, ...next };
    renderSettings();
  });

  ipcRenderer.on('sonora:fck-status', (_e, next) => {
    if (!next || typeof next !== 'object') return;
    fckState = { ...fckState, ...next };
    renderSettings();
  });
}

async function init() {
  els = {
    topbar: byId('topbar'),
    serviceSwitch: byId('service-switch'),
    brandLogo: byId('brand-logo'),
    navBack: byId('nav-back'),
    navForward: byId('nav-forward'),
    navReload: byId('nav-reload'),
    pageTitle: byId('page-title'),
    btnExternal: byId('btn-external'),
    btnSettings: byId('btn-settings'),
    winMin: byId('win-min'),
    winMax: byId('win-max'),
    winClose: byId('win-close'),
    winFs: byId('win-fs'),
    panel: byId('panel'),
    panelClose: byId('panel-close'),
    panelCaption: byId('panel-caption'),
    themeGrid: byId('theme-grid'),
    serviceThemes: byId('service-themes'),
    tabsManager: byId('tabs-manager'),
    tabsHint: byId('tabs-hint'),
    swPrivacy: byId('sw-privacy'),
    swAdblock: byId('sw-adblock'),
    swAdblockTab: byId('sw-adblock-tab'),
    adblockTabDesc: byId('adblock-tab-desc'),
    swPromo: byId('sw-promo'),
    swFck: byId('sw-fck'),
    fckStatus: byId('fck-status'),
    swCompact: byId('sw-compact'),
    swAnim: byId('sw-anim'),
    swDiscord: byId('sw-discord'),
    swDiscordPaused: byId('sw-discord-paused'),
    inputDiscordId: byId('input-discord-id'),
    btnDiscordSave: byId('btn-discord-save'),
    discordStatus: byId('discord-status'),
    note: byId('privacy-note'),
    noteText: byId('privacy-note-text'),
    adblockNote: byId('adblock-note'),
    adblockNoteText: byId('adblock-note-text'),
    extList: byId('ext-list'),
    extDirHint: byId('ext-dir-hint'),
    btnExtFolder: byId('btn-ext-folder'),
    btnExtRefresh: byId('btn-ext-refresh'),
    startGrid: byId('start-grid'),
    grpYtmusic: byId('grp-ytmusic'),
    btnYtmLogin: byId('btn-ytm-login'),
    btnYtmReload: byId('btn-ytm-reload'),
    btnSupport: byId('btn-support'),
    btnRepo: byId('btn-repo'),
    supportHeart: byId('support-heart'),
    aboutVersion: byId('about-version'),
    inputUrl: byId('input-url'),
    btnOpenUrl: byId('btn-open-url'),
    urlMsg: byId('url-msg'),
    btnExtInstall: byId('btn-ext-install'),
    inputExtUrl: byId('input-ext-url'),
    btnExtUrl: byId('btn-ext-url'),
    extMsg: byId('ext-msg'),
  };

  wireEvents();
  applyIcons();
  renderUi();
  renderPanel();
  renderWindowState();

  try {
    const boot = await ipcRenderer.invoke('sonora:get-bootstrap');
    if (boot && typeof boot === 'object') {
      if (boot.themes && typeof boot.themes === 'object') themes = boot.themes;
      if (boot.services && typeof boot.services === 'object') services = boot.services;
      if (Array.isArray(boot.serviceIds)) serviceIds = boot.serviceIds.slice();
      if (boot.icons && typeof boot.icons === 'object') icons = { ...icons, ...boot.icons };
      if (boot.settings && typeof boot.settings === 'object') mergeSavedSettings(boot.settings);
      if (boot.extensions && typeof boot.extensions === 'object') extensionData = boot.extensions;
      if (boot.nav && typeof boot.nav === 'object') nav = { ...nav, ...boot.nav };
      if (boot.discord && typeof boot.discord === 'object') discordState = { ...discordState, ...boot.discord };
      if (boot.fck && typeof boot.fck === 'object') fckState = { ...fckState, ...boot.fck };
      if (boot.windowState && typeof boot.windowState === 'object') windowState = { ...windowState, ...boot.windowState };
      if (boot.version) appVersion = String(boot.version);
      if (boot.fsPeekHeight) fsPeekHeight = Number(boot.fsPeekHeight) || 4;

      const rootStyle = document.documentElement.style;
      if (boot.topBarHeight) rootStyle.setProperty('--topbar-h', `${boot.topBarHeight}px`);
      if (boot.panelWidth) rootStyle.setProperty('--panel-w', `${boot.panelWidth}px`);

      applyIcons();
      renderThemeCards();
      renderUi();
      renderWindowState();
    }
  } catch {}

  try {
    const state = await ipcRenderer.invoke('sonora:window-state');
    if (state && typeof state === 'object') {
      windowState = { ...windowState, ...state };
      renderWindowState();
    }
  } catch {}

  // Удалённые иконки из кэша/userData могли докачаться позже bootstrap.
  try {
    const remoteIcons = await ipcRenderer.invoke('sonora:icons');
    if (remoteIcons && typeof remoteIcons === 'object') {
      icons = { ...icons, ...remoteIcons };
      applyIcons();
      renderUi();
    }
  } catch {}
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
