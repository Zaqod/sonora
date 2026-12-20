const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const defaults = {
  privacyFilter: true,
  adBlock: true,
  compactMode: false,
  animations: true,
  startService: 'yandex', // сервис, открываемый при запуске: yandex | ytmusic | soundcloud | spotify
  theme: 'violet', // см. palettes.cjs: violet | groovebox | ocean | emerald | amber | sunset | rose | aqua | indigo | lime | mono
  style: 'material', // material | glass (Liquid Glass)
  extensions: {}, // { [extensionId]: boolean }
};

function settingsPath() {
  return path.join(app.getPath('userData'), 'sonora-settings.json');
}

function cleanSettings(data) {
  const out = { ...defaults, extensions: {} };
  if (data && typeof data === 'object') {
    for (const key of Object.keys(defaults)) {
      if (!(key in data)) continue;
      if (key === 'extensions') {
        if (data.extensions && typeof data.extensions === 'object' && !Array.isArray(data.extensions)) {
          for (const [id, enabled] of Object.entries(data.extensions)) {
            if (typeof id === 'string' && id.length <= 96 && typeof enabled === 'boolean') {
              out.extensions[id] = enabled;
            }
          }
        }
      } else {
        out[key] = data[key];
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
    return { ...defaults, extensions: {} };
  }
}

function saveSettings(next) {
  const merged = cleanSettings(next);
  fs.writeFileSync(settingsPath(), JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

module.exports = { defaults, loadSettings, saveSettings, settingsPath };
