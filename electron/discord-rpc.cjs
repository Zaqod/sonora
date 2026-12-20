'use strict';

// ============================================================================
// Sonora — Discord Rich Presence (собственный минимальный IPC-клиент).
//
// Без внешних зависимостей: named pipe discord-ipc-0..9, handshake v1,
// SET_ACTIVITY / clearActivity. Работает только в main-процессе.
//
// Настройки (settings.cjs):
//   discordRpc        — включить/выключить;
//   discordAppId      — свой Discord Application ID (обязателен для работы);
//   discordPausedStatus — на паузе: false — очищать статус, true — «На паузе».
//
// При выключении: немедленно clearActivity(), остановка таймеров и retry.
// Если Discord не запущен/недоступен — тихий retry с backoff (без спама).
// ============================================================================

const net = require('net');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

const RPC_VERSION = 1;
const MIN_UPDATE_INTERVAL_MS = 4000;
const HANDSHAKE_TIMEOUT_MS = 10000;
const RETRY_MIN_MS = 5000;
const RETRY_MAX_MS = 60000;
const REPO_URL = 'https://github.com/Zaqod/sonora';
const RAW_ASSETS = 'https://raw.githubusercontent.com/Zaqod/sonora/main/electron/assets';
const SONORA_LOGO_URL = `${RAW_ASSETS}/logo-mark-96.png`;

const SERVICE_LABELS = {
  yandex: 'Яндекс Музыка',
  ytmusic: 'YouTube Music',
  soundcloud: 'SoundCloud',
  spotify: 'Spotify',
  vk: 'VK Музыка',
};

let desired = { enabled: false, appId: '', pausedStatus: false };
let connection = null; // { socket, ready, buffer, appId, retry }
let status = { state: 'disabled', error: '', appId: '' };
let onStatus = null;
let retryTimer = null;
let retryDelay = RETRY_MIN_MS;
let connectSeq = 0;
let connecting = false;
let latestPresence = null;
let lastKey = '';
let lastSentAt = 0;
let sendTimer = null;
let lastSentState = null;
let closedByUs = false;

function debugLog(...args) {
  if (process.env.SONORA_RPC_DEBUG === '1') {
    try {
      console.debug('[sonora:rpc]', ...args);
    } catch {}
  }
}

function truncate(text, max) {
  const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(0, max - 1))}…`;
}

function isValidAppId(appId) {
  return /^\d{15,32}$/.test(String(appId || ''));
}

function setStatus(next) {
  const merged = { ...status, ...next };
  if (merged.state === status.state && merged.error === status.error && merged.appId === status.appId) return;
  status = merged;
  try {
    if (typeof onStatus === 'function') onStatus({ ...status });
  } catch {}
}

function pipeCandidates() {
  const out = [];
  if (process.platform === 'win32') {
    for (let i = 0; i < 10; i++) out.push(`\\\\?\\pipe\\discord-ipc-${i}`);
    return out;
  }
  let base = '';
  if (process.platform === 'darwin') {
    base = process.env.TMPDIR || os.tmpdir() || '/tmp';
  } else {
    base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || os.tmpdir() || '/tmp';
  }
  base = base.replace(/[\\/]+$/, '');
  for (let i = 0; i < 10; i++) out.push(path.join(base, `discord-ipc-${i}`));
  return out;
}

function encodeFrame(op, payloadObj) {
  let body;
  if (Buffer.isBuffer(payloadObj)) body = payloadObj;
  else if (typeof payloadObj === 'string') body = Buffer.from(payloadObj, 'utf8');
  else body = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(op, 0);
  header.writeInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function rawSend(op, payload) {
  const conn = connection;
  if (!conn || !conn.socket || conn.socket.destroyed) return false;
  try {
    conn.socket.write(encodeFrame(op, payload));
    return true;
  } catch (err) {
    debugLog('write error:', (err && err.message) || err);
    return false;
  }
}

function sendActivityFrame(activity) {
  const args = { pid: process.pid };
  if (activity) args.activity = activity;
  else args.activity = null;
  return rawSend(OP_FRAME, {
    cmd: 'SET_ACTIVITY',
    args,
    nonce: crypto.randomUUID(),
  });
}

function clearActivityNow() {
  const conn = connection;
  if (!conn || !conn.ready || !conn.socket || conn.socket.destroyed) return false;
  const ok = sendActivityFrame(null);
  lastKey = '';
  lastSentState = null;
  return ok;
}

function serviceIconUrl(service) {
  const id = String(service || '').toLowerCase();
  if (!SERVICE_LABELS[id]) return SONORA_LOGO_URL;
  return `${RAW_ASSETS}/services/${id}.png`;
}

function sanitizeImageUrl(value) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (!/^https?:\/\//i.test(url)) return '';
  if (url.length > 512) return '';
  return url;
}

// Строит объект activity для SET_ACTIVITY. Возвращает null, если статус нужно очистить.
function buildActivity(state, pausedStatus) {
  if (!state || typeof state !== 'object') return null;
  const service = String(state.service || 'yandex').toLowerCase();
  const serviceLabel = state.serviceLabel || SERVICE_LABELS[service] || 'Sonora';
  const title = truncate(state.title || '', 120);
  const artist = truncate(state.artist || '', 120);
  const playing = !!state.playing && !state.paused;
  const paused = !!state.paused;

  const assets = {
    large_image: sanitizeImageUrl(state.artwork) || serviceIconUrl(service),
    large_text: truncate(title ? `${title}${artist ? ` — ${artist}` : ''}` : `Sonora · ${serviceLabel}`, 128),
    small_image: SONORA_LOGO_URL,
    small_text: 'Sonora',
  };
  const buttons = [{ label: 'Sonora на GitHub', url: REPO_URL }];

  if (paused && !pausedStatus) return null;

  if (paused) {
    return {
      details: truncate(`Sonora · ${serviceLabel}`, 128),
      state: truncate(title ? `На паузе · ${title}${artist ? ` — ${artist}` : ''}` : 'На паузе', 128),
      assets,
      buttons,
      instance: false,
    };
  }

  if (!title) {
    return {
      details: truncate(`Sonora · ${serviceLabel}`, 128),
      state: 'Ничего не воспроизводится',
      assets,
      buttons,
      instance: false,
    };
  }

  const activity = {
    details: truncate(`Sonora · ${serviceLabel}`, 128),
    state: truncate(`${title}${artist ? ` — ${artist}` : ''}`, 128),
    assets,
    buttons,
    instance: false,
  };

  const duration = Number(state.duration);
  const position = Number(state.position);
  if (playing) {
    const nowSec = Math.floor(Date.now() / 1000);
    if (Number.isFinite(duration) && duration > 0) {
      const pos = Number.isFinite(position) ? Math.min(Math.max(position, 0), duration) : 0;
      const start = nowSec - Math.floor(pos);
      activity.timestamps = { start, end: start + Math.max(1, Math.floor(duration)) };
    } else if (Number.isFinite(position) && position > 0) {
      activity.timestamps = { start: nowSec - Math.floor(position) };
    }
  }
  return activity;
}

function presenceKey(state, pausedStatus) {
  if (!state || typeof state !== 'object') return 'none';
  const paused = !!state.paused;
  if (paused && !pausedStatus) return 'clear-paused';
  return JSON.stringify({
    s: state.service || '',
    t: state.title || '',
    a: state.artist || '',
    p: paused,
    play: !!state.playing && !paused,
    art: state.artwork || '',
    d: Math.round(Number(state.duration) || 0),
    ps: !!pausedStatus,
  });
}

function canSendNow() {
  const now = Date.now();
  return now - lastSentAt >= MIN_UPDATE_INTERVAL_MS;
}

function flushPresence(force = false) {
  if (!desired.enabled || !desired.appId) return;
  const conn = connection;
  if (!conn || !conn.ready) return;
  const key = presenceKey(latestPresence, desired.pausedStatus);
  if (!force && key === lastKey) return;
  const now = Date.now();
  if (!force && !canSendNow()) {
    if (!sendTimer) {
      const wait = Math.max(200, MIN_UPDATE_INTERVAL_MS - (now - lastSentAt));
      sendTimer = setTimeout(() => {
        sendTimer = null;
        flushPresence(false);
      }, wait);
      if (sendTimer.unref) sendTimer.unref();
    }
    return;
  }
  if (sendTimer) {
    clearTimeout(sendTimer);
    sendTimer = null;
  }
  const activity = buildActivity(latestPresence, desired.pausedStatus);
  if (key === lastKey && !force) return;
  const ok = sendActivityFrame(activity);
  if (ok) {
    lastKey = key;
    lastSentAt = now;
    lastSentState = latestPresence ? { ...latestPresence } : null;
    debugLog('activity sent', activity ? 'presence' : 'clear');
  }
}

function notifyRetryable(error) {
  if (!desired.enabled || !isValidAppId(desired.appId)) return;
  setStatus({ state: retryTimer ? 'retrying' : 'connecting', error: error || '' });
}

function scheduleReconnect(reason) {
  if (!desired.enabled || !isValidAppId(desired.appId)) return;
  if (retryTimer) return;
  const delay = retryDelay;
  setStatus({ state: 'retrying', error: reason || 'Discord не найден' });
  debugLog(`retry in ${delay} ms:`, reason || 'unavailable');
  retryTimer = setTimeout(() => {
    retryTimer = null;
    retryDelay = Math.min(RETRY_MAX_MS, Math.round(retryDelay * 1.6));
    connectNow();
  }, delay);
  if (retryTimer.unref) retryTimer.unref();
}

function destroyConnection(conn, { clear = false, delay = 0 } = {}) {
  if (!conn) return;
  const sock = conn.socket;
  if (clear && sock && !sock.destroyed) {
    try {
      if (conn.ready) sendActivityFrame(null);
    } catch {}
  }
  const finish = () => {
    try {
      if (sock && !sock.destroyed) sock.destroy();
    } catch {}
  };
  if (delay > 0) {
    const t = setTimeout(finish, delay);
    if (t.unref) t.unref();
  } else {
    finish();
  }
  if (connection === conn) connection = null;
}

function handleFrame(conn, op, payload) {
  if (op === OP_PING) {
    rawSend(OP_PONG, payload);
    return;
  }
  if (op === OP_CLOSE) {
    let info = null;
    try {
      info = JSON.parse(payload.toString('utf8'));
    } catch {}
    const code = info && Number(info.code);
    debugLog('discord closed connection', code, info && info.message);
    if (code === 4000) {
      // Неверный Application ID — повторять бессмысленно, пока конфиг не изменят.
      if (connection === conn) connection = null;
      try {
        conn.socket.destroy();
      } catch {}
      setStatus({ state: 'invalid-id', error: 'Discord отклонил Application ID' });
      return;
    }
    try {
      conn.socket.destroy();
    } catch {}
    return;
  }
  if (op !== OP_FRAME) return;
  let msg;
  try {
    msg = JSON.parse(payload.toString('utf8'));
  } catch {
    return;
  }
  if (msg && msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
    if (connection !== conn) return;
    conn.ready = true;
    retryDelay = RETRY_MIN_MS;
    setStatus({ state: 'connected', error: '', appId: conn.appId });
    lastKey = '';
    flushPresence(true);
  } else if (msg && msg.evt === 'ERROR') {
    debugLog('discord error frame', msg.data && msg.data.message);
  }
}

function attachSocket(socket, conn) {
  let handshakeTimer = null;
  socket.on('connect', () => {
    try {
      socket.write(encodeFrame(OP_HANDSHAKE, { v: RPC_VERSION, client_id: String(desired.appId) }));
    } catch (err) {
      debugLog('handshake write error:', (err && err.message) || err);
      try {
        socket.destroy();
      } catch {}
      return;
    }
    handshakeTimer = setTimeout(() => {
      if (connection === conn && !conn.ready) {
        debugLog('handshake timeout');
        try {
          socket.destroy();
        } catch {}
      }
    }, HANDSHAKE_TIMEOUT_MS);
    if (handshakeTimer.unref) handshakeTimer.unref();
  });
  socket.on('data', (chunk) => {
    if (connection !== conn) return;
    conn.buffer = Buffer.concat([conn.buffer, chunk]);
    while (conn.buffer.length >= 8) {
      const op = conn.buffer.readInt32LE(0);
      const length = conn.buffer.readInt32LE(4);
      if (length < 0 || length > 1024 * 1024) {
        try {
          socket.destroy();
        } catch {}
        return;
      }
      if (conn.buffer.length < 8 + length) break;
      const payload = conn.buffer.subarray(8, 8 + length);
      conn.buffer = conn.buffer.subarray(8 + length);
      handleFrame(conn, op, payload);
      if (connection !== conn) return;
    }
  });
  socket.on('error', (err) => {
    debugLog('socket error:', (err && err.message) || err);
  });
  socket.on('close', () => {
    if (handshakeTimer) {
      clearTimeout(handshakeTimer);
      handshakeTimer = null;
    }
    if (connection === conn) connection = null;
    if (closedByUs) return;
    if (desired.enabled && isValidAppId(desired.appId) && status.state !== 'invalid-id') {
      scheduleReconnect('Discord закрыл соединение');
    }
  });
}

function connectNow() {
  if (!desired.enabled || !isValidAppId(desired.appId)) return;
  if (connection || connecting) return;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  closedByUs = false;
  connecting = true;
  const seq = ++connectSeq;
  const appId = String(desired.appId);
  const pipes = pipeCandidates();
  let index = 0;

  const tryNext = () => {
    if (seq !== connectSeq || !desired.enabled || String(desired.appId) !== appId) {
      connecting = false;
      return;
    }
    if (index >= pipes.length) {
      connecting = false;
      scheduleReconnect('Discord не найден');
      return;
    }
    const pipe = pipes[index++];
    let settled = false;
    const socket = net.createConnection(pipe);
    const fail = () => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {}
      tryNext();
    };
    socket.once('error', fail);
    socket.once('connect', () => {
      if (settled) {
        try {
          socket.destroy();
        } catch {}
        return;
      }
      settled = true;
      socket.removeListener('error', fail);
      connecting = false;
      if (seq !== connectSeq || !desired.enabled || String(desired.appId) !== appId) {
        try {
          socket.destroy();
        } catch {}
        return;
      }
      // Убираем временный обработчик ошибок до подключения постоянных.
      socket.removeAllListeners('error');
      const conn = { socket, ready: false, buffer: Buffer.alloc(0), appId };
      connection = conn;
      attachSocket(socket, conn);
      // attachSocket вешает 'connect' повторно — вызываем логику подключения вручную.
      try {
        socket.write(encodeFrame(OP_HANDSHAKE, { v: RPC_VERSION, client_id: appId }));
      } catch {}
      // Таймаут рукопожатия (attachSocket уже мог повесить свой, но мы его не вызвали).
      const handshakeTimer = setTimeout(() => {
        if (connection === conn && !conn.ready) {
          try {
            socket.destroy();
          } catch {}
        }
      }, HANDSHAKE_TIMEOUT_MS);
      if (handshakeTimer.unref) handshakeTimer.unref();
      socket.once('close', () => clearTimeout(handshakeTimer));
      setStatus({ state: 'connecting', error: '', appId });
    });
    // Быстрый таймаут на попытку подключения к несуществующему pipe.
    const connectTimer = setTimeout(() => {
      if (!settled) fail();
    }, 400);
    if (connectTimer.unref) connectTimer.unref();
    socket.once('connect', () => clearTimeout(connectTimer));
    socket.once('error', () => clearTimeout(connectTimer));
  };
  tryNext();
}

function disable({ silent = false } = {}) {
  closedByUs = true;
  connectSeq += 1;
  connecting = false;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (sendTimer) {
    clearTimeout(sendTimer);
    sendTimer = null;
  }
  const conn = connection;
  connection = null;
  if (conn) {
    // Немедленная очистка статуса, затем аккуратное закрытие сокета.
    closeWithClear(conn);
  }
  lastKey = '';
  lastSentState = null;
  lastSentAt = 0;
  retryDelay = RETRY_MIN_MS;
  if (!silent) {
    if (!desired.enabled) setStatus({ state: 'disabled', error: '', appId: '' });
    else if (!isValidAppId(desired.appId)) setStatus({ state: 'no-id', error: '', appId: String(desired.appId || '') });
  }
}

function closeWithClear(conn) {
  const sock = conn && conn.socket;
  if (!sock || sock.destroyed) return;
  try {
    if (conn.ready) {
      sock.write(
        encodeFrame(OP_FRAME, {
          cmd: 'SET_ACTIVITY',
          args: { pid: process.pid, activity: null },
          nonce: crypto.randomUUID(),
        })
      );
    }
  } catch {}
  if (conn.ready) {
    const t = setTimeout(() => {
      try {
        sock.destroy();
      } catch {}
    }, 180);
    if (t.unref) t.unref();
  } else {
    try {
      sock.destroy();
    } catch {}
  }
}

function configure(options = {}) {
  const next = {
    enabled: options.enabled === undefined ? desired.enabled : !!options.enabled,
    appId: options.appId === undefined ? desired.appId : String(options.appId || '').replace(/\D+/g, '').slice(0, 32),
    pausedStatus: options.pausedStatus === undefined ? desired.pausedStatus : !!options.pausedStatus,
  };
  const changed =
    next.enabled !== desired.enabled ||
    next.appId !== desired.appId ||
    next.pausedStatus !== desired.pausedStatus;
  if (!changed) return getStatus();
  desired = next;

  if (!desired.enabled) {
    closeWithClearAndDisable();
    return getStatus();
  }
  if (!isValidAppId(desired.appId)) {
    disable({ silent: true });
    setStatus({ state: 'no-id', error: '', appId: String(desired.appId || '') });
    return getStatus();
  }

  const sameId = connection && connection.appId === desired.appId;
  if (connection && !sameId) {
    // Сменился Application ID — переподключаемся с нуля.
    disable({ silent: true });
    retryDelay = RETRY_MIN_MS;
  } else if (connection && !connection.ready) {
    // Подключение уже идёт к тому же ID.
  } else if (!connection) {
    retryDelay = RETRY_MIN_MS;
    setStatus({ state: 'connecting', error: '', appId: desired.appId });
    connectNow();
  }
  if (connection && connection.ready) flushPresence(false);
  return getStatus();
}

function closeWithClearAndDisable() {
  closedByUs = true;
  connectSeq += 1;
  connecting = false;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (sendTimer) {
    clearTimeout(sendTimer);
    sendTimer = null;
  }
  const conn = connection;
  connection = null;
  if (conn) closeWithClear(conn);
  lastKey = '';
  lastSentState = null;
  lastSentAt = 0;
  retryDelay = RETRY_MIN_MS;
  setStatus({ state: 'disabled', error: '', appId: '' });
}

function updatePresence(state) {
  latestPresence = state && typeof state === 'object' ? { ...state } : null;
  if (!desired.enabled || !isValidAppId(desired.appId)) return;
  const conn = connection;
  if (!conn || !conn.ready) return;
  // Если позиция сильно разошлась с ожидаемой (перемотка) — обновим таймкоды.
  if (latestPresence && lastSentState && latestPresence.playing && !latestPresence.paused) {
    const elapsed = (Date.now() - lastSentAt) / 1000;
    const expected = Number(lastSentState.position || 0) + elapsed;
    const actual = Number(latestPresence.position || 0);
    if (Number.isFinite(actual) && Math.abs(actual - expected) > 4) lastKey = '';
  }
  flushPresence(false);
}

function initDiscordRpc(options = {}) {
  if (typeof options.onStatus === 'function') onStatus = options.onStatus;
  return getStatus();
}

function getStatus() {
  return { ...status, enabled: desired.enabled, appId: desired.appId, pausedStatus: desired.pausedStatus };
}

function shutdown() {
  desired = { enabled: false, appId: '', pausedStatus: false };
  closeWithClearAndDisable();
}

module.exports = {
  REPO_URL,
  RAW_ASSETS,
  MIN_UPDATE_INTERVAL_MS,
  SERVICE_LABELS,
  initDiscordRpc,
  configure,
  updatePresence,
  getStatus,
  shutdown,
  buildActivity,
  isValidAppId,
};
