# Electron runtime

- `main.cjs` — создаёт frameless-окно с локальной оболочкой Sonora и
  `WebContentsView`, которая открывает реальные музыкальные сервисы
  (Яндекс Музыку по умолчанию; YouTube Music, SoundCloud, Spotify и VK Музыку
  по требованию) в постоянной сессии (`persist:sonora-yandex`). View лежит под
  верхней панелью; открытая панель настроек сужает view, чтобы боковая панель
  была видна. CSS Material You/Glass вставляется из main через
  `webContents.insertCSS` (user origin) в обход CSP страницы. Здесь же
  маршрутизация переключения сервисов, навигации, попапов и входа (Яндекс,
  Google, Spotify, SoundCloud, VK), полноэкранный режим, Discord RPC,
  FckCensor и установка дополнений.
- `shell.html` + `shell-preload.cjs` — локальная Material You оболочка: верхняя
  панель, динамический переключатель сервисов (из `services.cjs`), навигация,
  кнопка «На весь экран», настройки и кнопки окна. В панели настроек:
  - темы (11 палитр) и стиль Material You / Liquid Glass, список «Своя тема для
    сервисов» (`serviceThemes`, по тумблеру на каждый из 5 сервисов);
  - «Вкладки сервисов» — менеджер вкладок (`serviceOrder`, `enabledServices`):
    скрытие/показ (нельзя скрыть все, минимум одна), порядок стрелками и
    drag-and-drop, изменения применяются сразу и сохраняются;
  - «Запуск» — сервис при следующем запуске (`startService`, алиас `ytm`
    нормализуется в `ytmusic`);
  - «Страница» — «Открыть ссылку» (`sonora:open-url`), «В браузере»,
    блокировщик рекламы (`adBlock`), тумблер «Отключить блокировщик для этой
    вкладки» (`adblockOff`, только активный сервис), очистка «Установить
    приложение» и промо (`promoCleanup`);
  - «FckCensor (убрать цензуру)» (`fckCensor`, только Яндекс Музыка, со
    статусом и откатом; в примечании — Hazzz895/FckCensor и MIT);
  - «YouTube Music» — кнопки «Войти через браузер» (`sonora:browser-login` →
    `shell.openExternal`) и «Обновить вкладку» (`sonora:navigate` `reload`) и
    подсказка, что Google-cookie нельзя перенести в `WebContentsView`;
  - «Discord Rich Presence» — тумблер (`discordRpc`), поле Application ID
    (`discordAppId`, только цифры 15–32, пустое = выключено), тумблер
    «Показывать «На паузе»» (`discordPausedStatus`), строка статуса;
  - «Поддержать автора» — карточка с сердечком и ссылкой
    `https://dalink.to/zaqod` (`sonora:open-link`), отдельно кнопка GitHub;
  - «Дополнения» — установка из файла (`sonora:install-extension-file`,
    системный выбор, до 512 КБ) и по ссылке (`sonora:install-extension-url`,
    только http(s), до 512 КБ, проверка `sonora.extend(...)` до сохранения),
    «Папка» и «Обновить». Файлы пишутся в
    `<userData>/extensions/<id>.sonora.js` и сразу включаются.
  Бейджа и его настройки в приложении нет.
- `fullscreen.cjs` — контроллер полноэкранного режима: `attachFullscreenController`
  (`F11`/`Esc`, скрытие кнопок окна, `setFullScreen`, состояние
  `{maximized, fullscreen, fsBarVisible}`), `handleFullscreenInput` /
  `registerInputHandler` (для `WebContentsView` и попапов), `setBarVisible` —
  выпадающая верхняя панель (`FS_PEEK_HEIGHT = 4`), `readSavedBounds` /
  `validateBounds` / `saveWindowBounds` — сохранение и восстановление размера и
  позиции окна в `<userData>/window-bounds.json`. `Esc` не выходит из
  полноэкранного режима, если фокус в текстовом поле (`sonora:focus-editable`).
- `services.cjs` — реестр пяти сервисов (`SERVICES`, `SERVICE_IDS`,
  `normalizeServiceId`, `normalizeServiceOrder`, `normalizeEnabledServices`,
  `serviceFromUrl`, `isKnownServiceUrl`, `publicServices`, `POPUP_HOSTS`,
  `SAME_TAB_HOSTS`, `SERVICE_URL`); `ytmusic` имеет алиас `ytm`.
- `palettes.cjs` / `site-css.cjs` — палитры Material You (`THEMES`, 11 тем,
  включая Groovebox, Lime, Mono) и `STYLES` (`material`, `glass`);
  `buildSiteCss(themeName, settings, service)` собирает CSS-слой для страницы
  сервиса. Для каждого сервиса учитывается `settings.serviceThemes[service]`:
  при выключенной «своей теме» цветовые оверрайды не добавляются, но CSS
  блокировщика и очистки промо остаётся. При `settings.style === 'glass'`
  добавляется Liquid Glass (полупрозрачные панели, `backdrop-filter`, блики);
  для Spotify в стекле оформлены карточки треков/альбомов, «Популярные треки»,
  «Предпросмотр текста» и сведения об исполнителе. Для Яндекс Музыки: солидный
  фон плеера из токенов темы, без «залипшего» прогресса в капсуле, выровненная
  строка метаданных (18+, `...`, авторы через запятую), повторное применение на
  SPA-переходах; для YouTube Music — корректная нижняя полоса
  прогресса/буфера. Для сервиса `''`/`web` тема, adblock и promo CSS не
  собираются.
- `adblock.cjs` — локальный отключаемый блокировщик: `PRIVACY_HOSTS`,
  `SERVICE_AD_RULES` (по сервисам: yandex, ytmusic, soundcloud, spotify, vk),
  `PAGE_AD_SELECTORS`, `hostMatches`, `isServiceCritical` (вход, API
  плейлистов, аудио-CDN — не блокируются), `matchAdRule`, `isAdUrl`,
  `isPrivacyUrl`, `isAdblockEnabledFor`, `shouldBlockRequest(url, {settings,
  service})`, `adServiceFromUrl`, `debugLog` (`SONORA_ADBLOCK_DEBUG=1`).
  `main.cjs` применяет фильтр в `applyRequestFilter` с учётом сервиса
  активной вкладки и `adblockOff` (для попапов сервис определяется по URL).
- `promo-cleanup.cjs` — scoped-очистка «Установить приложение» и промо:
  `PROMO_TEXT_PATTERNS`, `PROMO_SELECTORS`, `PROMO_TEXT_CANDIDATES`,
  `PROMO_RULES` (селекторы, текст, проверка `checkGrid` для Spotify) и
  `buildPromoHideCss(service)`; page-level часть работает в `preload.cjs`.
- `fckcensor.cjs` + `fckcensor-page.cjs` — адаптер FckCensor только для
  `music.yandex.*` (PulseSync не используется): `initFckCensor`,
  `refreshFckCensor`, `getFckCensorPayload`, `buildSpoofData`, `dataIsEmpty`;
  в `fckcensor-page.cjs` — main-world адаптер (`buildFckCensorMainWorldSrc`,
  `FCK_CLEANUP_SCRIPT`). Payload передаётся через `contextBridge.executeInMainWorld`
  в `preload.cjs`; при выключении хуки снимаются и вкладка Яндекса
  перезагружается. Данные основаны на Hazzz895/FckCensorData (MIT).
- `discord-rpc.cjs` — минимальный Discord IPC-клиент в main без внешних
  зависимостей (named pipe `\\?\pipe\discord-ipc-0..9`, `SET_ACTIVITY`,
  `clearActivity`). Экспорт: `REPO_URL`, `RAW_ASSETS`, `MIN_UPDATE_INTERVAL_MS`,
  `SERVICE_LABELS`, `initDiscordRpc`, `configure({enabled, appId,
  pausedStatus})`, `updatePresence`, `getStatus`, `shutdown`, `buildActivity`,
  `isValidAppId` (`/^\d{15,32}$/`). Статус содержит сервис, трек, исполнителя,
  обложку, таймкоды и кнопку «Sonora на GitHub»; при паузе — очистка или «На
  паузе» (`discordPausedStatus`); при выключении — `clearActivity()` и остановка
  таймера/retry. Тихое переподключение с backoff 5–60 с. Application ID
  пустой по умолчанию = RPC выключен (как получить ID — в корневом README).
- `icons.cjs` + `branding.json` — единый источник логотипа оболочки, сердечка
  поддержки, иконок и цветов пяти сервисов, `supportUrl` и `repoUrl`.
  `initIcons(dir, {fetchImpl})`, `getIcons()` (кэш в `userData`, таймаут,
  fallback), `getIconsSync()`, `getBrandingConfig()`, `fallbackSvg(id)`,
  `fallbackLogo()`, `fallbackHeart()`. В `bootstrap` уходят
  `getIconsSync()`, позже `sonora:icons` догружает кэшированные/удалённые.
- `extensions.cjs` — пользовательские дополнения: `*.sonora.js` в
  `<userData>/extensions` вызывают `sonora.extend({ id, name, description,
  version, icon, services, css, js(ctx) })`. Метаданные разбираются в
  изолированном `vm`-контексте (таймаут 400 мс, без require/process); `css`
  применяется через `insertCSS`, `js(ctx)` выполняется на странице сервиса
  после `dom-ready` и при SPA-переходах. `ctx` даёт `service`, `q`, `qa`,
  `observe(cb, { interval })`, `onCleanup(fn)`. Выключение дополнения удаляет
  CSS и вызывает cleanup. `services` ограничивает дополнение списком `yandex`,
  `ytmusic`, `soundcloud`, `spotify`, `vk` (пусто или `'all'` — все сервисы).
  На произвольных ссылках из «Открыть ссылку» работают только `'all'`
  дополнения, `ctx.service` там `'web'`.
- `preload.cjs` — preload только для страниц сервисов (и попапов): медиа-хоткеи
  (best-effort клики по реальным кнопкам плеера всех пяти сервисов), локальное
  закрытие необязательных cookie-баннеров OneTrust на SoundCloud/Spotify,
  page-level очистка рекламы и промо по флагам из sync `sonora:flags`
  (`adBlock`, `adblockOff` для текущего сервиса, `promoCleanup`,
  `adSelectors`, `promo`), FckCensor (main-world адаптер через
  `contextBridge.executeInMainWorld`, sync `sonora:fckcensor` и push-события), а
  также совместимость встроенного Chromium с desktop Chrome для входа в Google:
  патч `navigator.userAgentData` в main world до скриптов страницы и на
  `google.com` / `youtube.com` заполнение `window.chrome.runtime/app/csi/loadTimes`
  и `outerWidth`/`outerHeight` для `WebContentsView`. В `main.cjs` та же
  идентичность Chrome применяется через `siteSession.setUserAgent` и
  `installClientHints` (User-Agent и `sec-ch-ua*`). Вход по-прежнему идёт на
  страницах Google, OAuth/API не подменяются. Собранные метаданные трека
  (`MediaSession` + DOM fallback) отправляются в main (`sonora:media-state`)
  для Discord RPC.
- `settings.cjs` — локальные настройки в `userData/sonora-settings.json`:
  `privacyFilter`, `adBlock`, `adblockOff` (карта сервисов, где блокировщик
  выключен), `promoCleanup` (по умолчанию `true`), `fckCensor`,
  `discordRpc` (`false`), `discordAppId` (`''`, только цифры до 32),
  `discordPausedStatus` (`false`), `compactMode`, `animations`, `startService`
  (`yandex` по умолчанию; `ytmusic` / `soundcloud` / `spotify` / `vk`, алиас
  `ytm` → `ytmusic`), `theme`, `style`, `serviceThemes` (все `true`),
  `serviceOrder`, `enabledServices` (минимум один сервис), `extensions`
  (`{ [id]: boolean }`). `cleanSettings` гарантирует полный порядок пяти
  сервисов, минимум одну включённую вкладку и отбрасывает `adblockOff` со
  значением `false`. Устаревшие ключи (например, `showBadge`) игнорируются и
  удаляются при сохранении.
- `assets/` — логотип Sonora: `logo.png` (оригинал), `icon.png` (512×512),
  `icon.ico` (мультиразмерный, для окна, панели задач, ярлыков и NSIS через
  `build.win.icon`), `logo-mark.png` / `logo-mark-96.png`, `heart.svg`,
  `assets/services/{yandex,ytmusic,soundcloud,spotify,vk}.{svg,png}` и
  `assets/services/sonora.png`.

Блокировка рекламы локальная, best-effort и отключаемая (`settings.adBlock` и
`settings.adblockOff`): `applyRequestFilter` в `main.cjs` отменяет запросы,
которые `adblock.cjs` помечает рекламными/трекерскими и не критичными для
сервиса, а DOM/page-level очистка выполняется в `preload.cjs`. Приоритет — не
сломать вход, API плейлистов, аудио-CDN, DRM и подписку. Для отладки правил:
`SONORA_ADBLOCK_DEBUG=1`.

## Widevine / Spotify

- `main.cjs` вызывает `components.whenReady()` и ждёт до 15 с Widevine CDM перед
  первым окном; рантайм — CastLabs Electron for Content Security
  (`github:castlabs/electron-releases#v45.2.1+wvcus`), поэтому
  `navigator.requestMediaKeySystemAccess('com.widevine.alpha', ...)` работает, а
  CDM устанавливается в `userData/WidevineCdm/<version>`.
- Этот релиз предподписан только для **development** VMP. Production
  license-endpoint Spotify
  (`gew1-spclient.spotify.com/widevine-license/v1/audio/license`) отвечает
  `HTTP 500` на development-подпись (и `HTTP 403` на неподписанную новую ECS
  сборку). Для production-воспроизведения нужна production VMP-подпись:
  `scripts/vmp-sign.cjs` (`build.afterSign`) запускает
  `python -m castlabs_evs.vmp sign-pkg <appOutDir>` после правки exe
  electron-builder'ом и до упаковки NSIS. Хук активируется при настроенном
  аккаунте CastLabs EVS (`~/.config/evs/config.json` или `EVS_ACCOUNT_NAME` /
  `EVS_PASSWD`); `SONORA_VMP_STRICT=1` делает отсутствие/ошибку подписи ошибкой
  сборки. `npm start` использует development-подписанный бинарник, поэтому
  защищённые треки Spotify играют только в EVS-подписанном установленном
  приложении.
- Текущее состояние: EVS-аккаунт `sonora` зарегистрирован
  (`~/.config/evs/config.json`), `dist/win-unpacked` и установщик
  VMP-подписаны (`python -m castlabs_evs.vmp verify-pkg dist/win-unpacked` →
  `Signature is valid`). Проверено на подписанной сборке: Spotify license POST
  возвращает `200`, воспроизведение идёт (`0:02` → `0:26`), `isCurrentlyAudible`
  — true.

`main.cjs` отменяет запросы только к известным standalone analytics/ad хостам
(и рекламным правилам сервисов при включённом блокировщике); остальные запросы
сервисов не трогаются, фильтр отключается в настройках. Это не гарантирует
полное отсутствие телеметрии самих сервисов, потому что сайты и API
контролируются сервисами. Приложение не обходит DRM, авторизацию, подписки и
ограничения сервисов.

## Релизы

- `scripts/release.mjs` — проверка и публикация релиза (`check`, `notes`,
  `publish`); заметки в `release-notes/v<версия>.md` (разделы «Тип релиза»,
  «Что добавили», «Что не добавили»; RU + EN, при отсутствии нормального EN —
  только RU). README и описание репозитория обновляются только при реальных
  отличиях.
- `.github/workflows/release.yml` — сборка установщика и публикация GitHub
  Release по тегу `v*` или вручную (Actions → Release). Для production
  VMP-подписи добавьте секреты `EVS_ACCOUNT_NAME` и `EVS_PASSWD`; без них
  workflow не собирает и не загружает неподписанный установщик, а только
  создаёт/обновляет Release с заметками (`publish --no-assets`).
- `scripts/vmp-sign.cjs` — `afterSign`-хук подписи CastLabs EVS (см. выше).

`src/` — не связанный локальный демо-UI, Electron-рантайм его не использует.
