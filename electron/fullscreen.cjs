'use strict';

// ============================================================================
// Sonora — полноэкранный режим (F11 / кнопка / Esc) и восстановление размеров.
//
// Особенности frameless BrowserWindow + WebContentsView:
//  - F11 переключает setFullScreen(true/false); Esc выходит из fullscreen,
//    кроме случая, когда фокус в текстовом поле/редакторе (preload сообщает
//    main.cjs через sonora:focus-editable);
//  - в fullscreen верхняя панель «выпадает» при наведении на узкую полосу
//    сверху (4px); WebContentsView пересчитывается в layoutSiteView();
//  - при выходе из fullscreen восстанавливаются прежние размер и позиция;
//  - последние нормальные границы окна сохраняются в userData и применяются
//    при следующем запуске (Windows/Linux/macOS).
// ============================================================================

const fs = require('fs');

const FS_PEEK_HEIGHT = 4;

const controllers = new WeakMap();

function clampNumber(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function readSavedBounds(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object') return null;
    const width = clampNumber(data.width, 800, 10000);
    const height = clampNumber(data.height, 500, 10000);
    if (!width || !height) return null;
    const x = Number.isFinite(Number(data.x)) ? Math.round(Number(data.x)) : undefined;
    const y = Number.isFinite(Number(data.y)) ? Math.round(Number(data.y)) : undefined;
    const out = { width, height };
    if (typeof x === 'number' && typeof y === 'number') {
      out.x = x;
      out.y = y;
    }
    return out;
  } catch {
    return null;
  }
}

// Проверяет, что сохранённые границы хотя бы частично попадают на экран.
function validateBounds(bounds, screen, minWidth = 900, minHeight = 600) {
  if (!bounds) return null;
  const width = Math.max(minWidth, Math.min(10000, Math.round(Number(bounds.width) || 0)));
  const height = Math.max(minHeight, Math.min(10000, Math.round(Number(bounds.height) || 0)));
  if (!bounds.width || !bounds.height) return null;
  if (typeof bounds.x !== 'number' || typeof bounds.y !== 'number') return { width, height };
  try {
    const displays = screen.getAllDisplays();
    const visible = displays.some((d) => {
      const a = d.workArea;
      return (
        bounds.x + width > a.x + 40 &&
        bounds.x < a.x + a.width - 40 &&
        bounds.y + height > a.y + 40 &&
        bounds.y < a.y + a.height - 40
      );
    });
    if (!visible) return { width, height };
    return { x: Math.round(bounds.x), y: Math.round(bounds.y), width, height };
  } catch {
    return { width, height };
  }
}

function saveWindowBounds(file, win) {
  if (!win || win.isDestroyed()) return;
  try {
    if (win.isFullScreen() || win.isMaximized() || win.isMinimized()) return;
    const bounds = win.getBounds();
    if (!bounds || bounds.width < 100 || bounds.height < 100) return;
    fs.writeFileSync(
      file,
      JSON.stringify({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }, null, 2),
      'utf8'
    );
  } catch {}
}

function getController(win) {
  return (win && controllers.get(win)) || null;
}

function currentState(win, ctrl) {
  const fullscreen = !!(win && !win.isDestroyed() && win.isFullScreen());
  const maximized = !!(win && !win.isDestroyed() && win.isMaximized());
  const fsBarVisible = !fullscreen ? true : !!(ctrl && ctrl.barVisible);
  return { maximized, fullscreen, fsBarVisible };
}

function emitState(win, ctrl) {
  if (!ctrl || typeof ctrl.onState !== 'function') return;
  if (!win || win.isDestroyed()) return;
  try {
    ctrl.onState(currentState(win, ctrl));
  } catch {}
}

function attachFullscreenController(win, options = {}) {
  if (!win || win.isDestroyed()) return null;
  // Внутреннее состояние окна; наружу отдаётся API-объект controller,
  // который и хранится в controllers (чтобы handleFullscreenInput и
  // toggleWindowFullscreen могли вызывать его методы).
  const ctrl = {
    onState: typeof options.onState === 'function' ? options.onState : null,
    barVisible: false,
    restoreBounds: null,
    lastNormalBounds: null,
  };

  const captureNormal = () => {
    if (!win || win.isDestroyed()) return;
    try {
      if (!win.isFullScreen() && !win.isMaximized() && !win.isMinimized()) {
        ctrl.lastNormalBounds = win.getBounds();
      }
    } catch {}
  };
  captureNormal();

  win.on('resize', captureNormal);
  win.on('move', captureNormal);
  win.on('maximize', () => emitState(win, ctrl));
  win.on('unmaximize', () => emitState(win, ctrl));

  win.on('enter-full-screen', () => {
    try {
      if (!ctrl.restoreBounds) {
        ctrl.restoreBounds = ctrl.lastNormalBounds || win.getNormalBounds() || win.getBounds();
      }
    } catch {}
    ctrl.barVisible = false;
    emitState(win, ctrl);
  });

  win.on('leave-full-screen', () => {
    const restore = ctrl.restoreBounds;
    ctrl.restoreBounds = null;
    ctrl.barVisible = true;
    if (restore && !win.isMaximized() && !win.isDestroyed()) {
      try {
        const cur = win.getBounds();
        if (
          cur.x !== restore.x ||
          cur.y !== restore.y ||
          cur.width !== restore.width ||
          cur.height !== restore.height
        ) {
          win.setBounds(restore, false);
        }
      } catch {}
    }
    emitState(win, ctrl);
  });

  win.on('closed', () => {
    controllers.delete(win);
  });

  const controller = {
    isFullscreen: () => !!(win && !win.isDestroyed() && win.isFullScreen()),
    isBarVisible: () => {
      if (!win || win.isDestroyed() || !win.isFullScreen()) return true;
      return !!ctrl.barVisible;
    },
    setFullscreen(value) {
      if (!win || win.isDestroyed()) return;
      const next = !!value;
      if (win.isFullScreen() === next) return;
      if (next) {
        screenshotBeforeEnter(win, ctrl);
      }
      try {
        win.setFullScreen(next);
      } catch {}
      // На некоторых WM событие приходит асинхронно; синхронизируем флаг бара.
      if (next) ctrl.barVisible = false;
      else ctrl.barVisible = true;
    },
    toggle() {
      if (!win || win.isDestroyed()) return;
      this.setFullscreen(!win.isFullScreen());
    },
    setBarVisible(visible) {
      if (!win || win.isDestroyed()) return;
      const next = !!visible;
      if (!win.isFullScreen()) {
        ctrl.barVisible = true;
        return;
      }
      if (ctrl.barVisible === next) return;
      ctrl.barVisible = next;
      emitState(win, ctrl);
    },
    getState: () => currentState(win, ctrl),
    detach() {
      controllers.delete(win);
    },
  };

  controllers.set(win, controller);
  return controller;
}

function screenshotBeforeEnter(win, ctrl) {
  try {
    if (!win.isMaximized()) {
      ctrl.restoreBounds = win.getBounds();
    } else {
      ctrl.restoreBounds = win.getNormalBounds();
    }
  } catch {}
}

// Обработка F11/Esc для before-input-event. Возвращает true, если событие
// обработано и его нужно считать preventDefault.
function handleFullscreenInput(event, input, win, options = {}) {
  if (!win || win.isDestroyed()) return false;
  if (input.type !== 'keyDown') return false;
  const key = String(input.key || '').toLowerCase();
  const code = String(input.code || '').toLowerCase();

  if (key === 'f11' || code === 'f11') {
    event.preventDefault();
    if (!input.isAutoRepeat) toggleWindowFullscreen(win);
    return true;
  }

  if ((key === 'escape' || key === 'esc' || code === 'escape') && win.isFullScreen()) {
    // В текстовых полях Esc не выходит из полноэкранного режима.
    if (options.editable) return false;
    event.preventDefault();
    if (!input.isAutoRepeat) {
      const ctrl = getController(win);
      if (ctrl) ctrl.setFullscreen(false);
      else {
        try {
          win.setFullScreen(false);
        } catch {}
      }
    }
    return true;
  }
  return false;
}

function toggleWindowFullscreen(win) {
  const ctrl = getController(win);
  if (ctrl) {
    ctrl.toggle();
    return;
  }
  if (!win || win.isDestroyed()) return;
  try {
    win.setFullScreen(!win.isFullScreen());
  } catch {}
}

// Регистрирует обработчик F11/Esc на произвольном webContents (включая
// всплывающие окна авторизации). Опции: getWindow(), isEditable().
function registerInputHandler(wc, options = {}) {
  if (!wc || typeof wc.on !== 'function') return;
  wc.on('before-input-event', (event, input) => {
    try {
      if (input.type !== 'keyDown') return;
      const getWindow = typeof options.getWindow === 'function' ? options.getWindow : null;
      let win = getWindow ? getWindow(wc) : null;
      if (!win) {
        const { BrowserWindow } = require('electron');
        win = BrowserWindow.fromWebContents(wc);
      }
      if (!win || win.isDestroyed()) return;
      const editable = typeof options.isEditable === 'function' ? !!options.isEditable(wc) : false;
      handleFullscreenInput(event, input, win, { editable });
    } catch {}
  });
}

module.exports = {
  FS_PEEK_HEIGHT,
  readSavedBounds,
  validateBounds,
  saveWindowBounds,
  attachFullscreenController,
  getController,
  handleFullscreenInput,
  toggleWindowFullscreen,
  registerInputHandler,
};
