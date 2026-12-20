'use strict';

const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const {
  SERVICE_IDS,
  DEFAULT_SERVICE,
  normalizeServiceId,
  normalizeServiceOrder,
  normalizeEnabledServices,
} = require('./services.cjs');

// Настройки Sonora. Файл: <userData>/sonora-settings.json.
const defaults = {
  privacyFilter: true,
  adBlock: true,
  // Отключение блокировщика для конкретной вкладки-сервиса: { [serviceId]: true }.
  adblockOff: {},
  // FckCensor (убрать цензуру) — только для Яндекс Музыки, по умолчанию выключен.
  fckCensor: false,
  // Скрытие «Установить приложение» и промо-баннеров во всех 5 сервисах.
  promoCleanup: true,
  compactMode: false,
  animations: true,
  startService: 'yandex', // yandex | ytmusic (алиас ytm) | soundcloud | spotify | vk
  theme: 'violet', // см. palettes.cjs: violet | groovebox | ocean | emerald | amber | sunset | rose | aqua | indigo | lime | mono
  style: 'material', // material | glass (Liquid Glass)
  // «Своя тема (Material You / Liquid Glass)» для каждого сервиса.
  // false = дефолтные цвета сервиса (оверрайды темы не инжектятся).
  serviceThemes: { yandex: true, ytmusic: true, soundcloud: true, spotify: true, vk: true },
  // Менеджер вкладок: порядок всех сервисов и список видимых вкладок.
  serviceOrder: SERVICE_IDS.slice(),
  enabledServices: SERVICE_IDS.slice(),
  // Discord Rich Presence (main-процесс). Для кнопки в статусе нужен свой
  // Discord Application ID: https://discord.com/developers/applications
  discordRpc: false,
  discordAppId: '',
  // Что показывать на паузе: false — очищать статус, true — «На паузе».
  discordPausedStatus: false,
  extensions: {}, // { [extensionId]: boolean }
};

const BOOLEAN_KEYS = [
  'privacyFilter',
  'adBlock',
  'fckCensor',
  'promoCleanup',
  'compactMode',
  'animations',
  'discordRpc',
  'discordPausedStatus',
];

function settingsPath() {
  return path.join(app.getPath('userData'), 'sonora-settings.json');
}

function cleanServiceMap(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, val] of Object.entries(value)) {
    const id = normalizeServiceId(key);
    if (id && typeof val === 'boolean') out[id] = val;
  }
  return out;
}

function cleanSettings(data) {
  const out = {
    ...defaults,
    adblockOff: {},
    serviceThemes: { ...defaults.serviceThemes },
    serviceOrder: SERVICE_IDS.slice(),
    enabledServices: SERVICE_IDS.slice(),
    extensions: {},
  };
  if (!data || typeof data !== 'object') return out;

  for (const key of BOOLEAN_KEYS) {
    if (typeof data[key] === 'boolean') out[key] = data[key];
  }

  for (const key of ['theme', 'style']) {
    if (typeof data[key] === 'string' && data[key].length <= 40) out[key] = data[key];
  }

  if (typeof data.startService === 'string') {
    const id = normalizeServiceId(data.startService);
    out.startService = id || DEFAULT_SERVICE;
  }

  if (typeof data.discordAppId === 'string' || typeof data.discordAppId === 'number') {
    // Discord Application ID — числовой snowflake (до 32 цифр); пусто = RPC выключен.
    const digits = String(data.discordAppId).replace(/\D+/g, '').slice(0, 32);
    out.discordAppId = digits;
  }

  // Старый конфиг мог не знать про ВК — добавляем его в порядок и включаем.
  out.serviceOrder = normalizeServiceOrder(data.serviceOrder);
  out.enabledServices = normalizeEnabledServices(
    Array.isArray(data.enabledServices) ? data.enabledServices : SERVICE_IDS.slice(),
    out.serviceOrder
  );

  // Если стартовая вкладка скрыта — при запуске откроется первая видимая (main.cjs).
  const adblockOff = cleanServiceMap(data.adblockOff);
  for (const [id, off] of Object.entries(adblockOff)) {
    if (off) out.adblockOff[id] = true;
  }

  const themes = { ...defaults.serviceThemes, ...cleanServiceMap(data.serviceThemes) };
  for (const id of SERVICE_IDS) {
    if (typeof themes[id] !== 'boolean') themes[id] = true;
  }
  out.serviceThemes = themes;

  if (data.extensions && typeof data.extensions === 'object' && !Array.isArray(data.extensions)) {
    for (const [id, enabled] of Object.entries(data.extensions)) {
      if (typeof id === 'string' && id.length <= 96 && typeof enabled === 'boolean') {
        out.extensions[id] = enabled;
      }
    }
  }
  return out;
}

function loadSettings() {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    return cleanSettings(JSON.parse(raw));
  } catch {
    return cleanSettings(null);
  }
}

function saveSettings(next) {
  const merged = cleanSettings(next);
  fs.writeFileSync(settingsPath(), JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

module.exports = { defaults, loadSettings, saveSettings, settingsPath, cleanSettings };
