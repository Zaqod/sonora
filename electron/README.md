# Electron runtime

- `main.cjs` — creates the frameless window with the local Sonora shell and a
  `WebContentsView` that loads the real music services (Yandex Music by default;
  YouTube Music, SoundCloud and Spotify on demand) in a persistent session
  (`persist:sonora-yandex`). The view sits under the local top bar; opening
  Sonora settings narrows the view so the local side sheet is visible.
  Material You CSS is injected from main via `webContents.insertCSS`
  (user origin), bypassing page CSP. Service switching, navigation and
  popup/login routing (Yandex, Google, Spotify, SoundCloud) live here.
- `shell.html` + `shell-preload.cjs` — local Material You top bar, four-service
  switcher with icons, navigation controls, settings side sheet and window
  buttons. The "open in browser" button lives in the settings side sheet
  (Страница → «В браузере»), not in the top bar. The same sheet has «Запуск»
  (startup service cards: `startService`, applied on the next launch), «Страница
  → Открыть ссылку» (opens any http(s) URL in the embedded `WebContentsView`
  via `sonora:open-url`), and «Дополнения» with install-from-file
  (`sonora:install-extension-file`, native picker, max 512 KB) and
  install-by-URL (`sonora:install-extension-url`, http(s) only, max 512 KB,
  parsed with `sonora.extend(...)` before saving). Installed extensions are
  written to `<userData>/extensions/<id>.sonora.js` and enabled immediately.
  There is no Sonora badge setting or overlay.
- `palettes.cjs` / `site-css.cjs` — Material You palettes (`THEMES`, 11 themes
  incl. Groovebox) plus `STYLES` (`material`, `glass`); `buildSiteCss(theme,
  settings)` builds the CSS layer for the real service pages: Yandex Music
  design-token mapping, headline buttons without purple fills, solid player
  bar background (the "filled progress" pseudo-elements are hidden while the
  real seek slider stays), inline comma-separated artists in the player card,
  playlist capsules and track controls, tints for YouTube Music, SoundCloud
  and Spotify. When `settings.style === 'glass'` it appends the Liquid Glass
  layer (translucent panels, `backdrop-filter`, highlight borders); when
  `settings.adBlock` is on it appends the ad-slot hiding CSS.
- `extensions.cjs` — user add-ons: `*.sonora.js` files in
  `<userData>/extensions` call `sonora.extend({ id, name, description,
  version, icon, services, css, js(ctx) })`. Metadata is parsed in an isolated
  `vm` context (400 ms timeout, no require/process); `css` is applied with
  `insertCSS` and `js(ctx)` runs in the service page after `dom-ready` and on
  SPA navigations. `ctx` provides `service`, `q`, `qa`, `observe(cb, {
  interval })`, `onCleanup(fn)`. Disabling an extension removes its CSS and
  calls its cleanups. `loadExtensions()` also creates the folder and a
  `README.txt` template. `services` limits an extension to `yandex`,
  `ytmusic`, `soundcloud`, `spotify` (empty or `'all'` = every service).
  Arbitrary web links opened from «Открыть ссылку» are not a music service:
  there only `'all'` extensions run and `ctx.service` is `'web'`.
- `preload.cjs` — site-only preload: best-effort media hotkey clicks on real
  player buttons across all four services, local dismissal of optional
  OneTrust cookie banners on SoundCloud/Spotify, and best-effort ad cleanup
  when `adBlock` is on (hides YT Music ad slots/promo dialogs, clicks "Skip
  ad" / fast-forwards muted ad video in YT Music, hides Spotify/SoundCloud ad
  banners and skips SoundCloud ad tracks; toggled live via the
  `sonora:flags` IPC from main; no badge, no site-settings bridge). It also
  makes the embedded Chromium look like desktop Chrome to
  Google sign-in: patches `navigator.userAgentData` in the page's main world
  before page scripts run, and on `google.com` / `youtube.com` hosts fills the
  standard `window.chrome.runtime/app/csi/loadTimes` descriptors and reports
  `outerWidth`/`outerHeight` for `WebContentsView`. Without this,
  `accounts.google.com` answers "this browser or app may not be secure" right
  after the e-mail step. In `main.cjs` the same Chrome identity is applied via
  `siteSession.setUserAgent` + `installClientHints` (User-Agent and
  `sec-ch-ua*` request headers). Login still happens on Google's own pages;
  no OAuth/API is replaced.
- `settings.cjs` — local settings stored in `userData/sonora-settings.json`
  (`privacyFilter`, `adBlock`, `compactMode`, `animations`, `startService`
  (default `yandex`; also `ytmusic` / `soundcloud` / `spotify`), `theme`,
  `style`, `extensions` map of `{ [id]: boolean }`). Legacy keys such as
  `showBadge` are ignored and dropped on save. `main.cjs` validates
  `startService` and loads `SERVICES[startService].url` when the site view is
  created.
- `assets/` — Sonora logo: `logo.png` (original), `icon.png` (512×512),
  `icon.ico` (multi-size, used for the window, taskbar, shortcuts and NSIS
  installer via `build.win.icon`), `logo-mark.png` / `logo-mark-96.png` (mark
  in the top bar, inlined as a data URI in `shell.html`).

Ad blocking is local, best-effort and toggleable (`settings.adBlock`): in
`main.cjs` `applyRequestFilter` adds `AD_HOSTS` / `AD_URL_PATTERNS`
(ad-serving hosts and ad endpoints of YouTube Music, SoundCloud and Spotify)
to the cancellation check, and the DOM cleanup described above runs in
`preload.cjs`.

## Widevine / Spotify

- `main.cjs` calls `components.whenReady()` and waits up to 15 s for the
  Widevine CDM before the first window; the runtime is CastLabs Electron for
  Content Security (`github:castlabs/electron-releases#v45.2.1+wvcus`), so
  `navigator.requestMediaKeySystemAccess('com.widevine.alpha', ...)` works and
  the CDM is installed into `userData/WidevineCdm/<version>`.
- That release is pre-signed for **development** VMP only. Spotify's
  production license endpoint (`gew1-spclient.spotify.com/widevine-license/v1/audio/license`)
  answers `HTTP 500` for the development signature (and `HTTP 403` for the
  unsigned newer ECS build), so DRM-protected tracks are skipped while only
  unprotected ad audio plays. Production playback requires a production VMP
  signature: `scripts/vmp-sign.cjs` (`build.afterSign`) runs
  `python -m castlabs_evs.vmp sign-pkg <appOutDir>` after electron-builder has
  edited the exe and before NSIS packages it. It activates when a CastLabs EVS
  account is configured (`~/.config/evs/config.json`, or `EVS_ACCOUNT_NAME` /
  `EVS_PASSWD`); `SONORA_VMP_STRICT=1` turns a missing/failed signature into a
  build error. `npm start` keeps using the development-signed binary, so
  protected Spotify tracks only play in the EVS-signed packaged app.
- Current state: the EVS account `sonora` is registered
  (`~/.config/evs/config.json`), `dist/win-unpacked` and the installer are
  VMP-signed (`python -m castlabs_evs.vmp verify-pkg dist/win-unpacked` →
  `Signature is valid`). Verified on the signed package: Spotify license POST
  returns `200`, playback advances (`0:02` → `0:26`) and `isCurrentlyAudible`
  is true.

`main.cjs` cancels requests only to known standalone analytics/ad hosts; service
requests are untouched, and the filter can be disabled in settings. This cannot
guarantee that the services' own telemetry is completely absent, because the
services control their websites and APIs. It also does not bypass DRM,
authentication, subscriptions, or service restrictions.

`src/` is an unrelated local demo UI and is not used by the Electron runtime.
