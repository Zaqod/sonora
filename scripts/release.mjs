#!/usr/bin/env node
// Скрипт релиза Sonora.
//
// Команды:
//   node scripts/release.mjs check            — проверить версию, заметки, README, описание репозитория и установщик
//   node scripts/release.mjs notes            — вывести Release Notes (RU+EN из release-notes/v<версия>.md или автосборка RU)
//   node scripts/release.mjs notes --write    — сохранить автосборку в release-notes/v<версия>.md (если файла ещё нет)
//   node scripts/release.mjs publish [...]    — создать/обновить GitHub Release и загрузить установщик
//
// Флаги publish:
//   --tag v1.2.0        тег релиза (по умолчанию v<версия из package.json>; должен совпадать с версией)
//   --draft             создать релиз как черновик
//   --prerelease        пометить релиз как предварительный (pre-release)
//   --no-assets         не загружать установщик из dist/
//   --no-push-tag       не отправлять тег в origin (например, в GitHub Actions тег уже создан)
//   --no-repo-update    не обновлять описание репозитория через API
//
// Токен GitHub берётся из GITHUB_TOKEN / GH_TOKEN, `gh auth token` или
// Git Credential Manager (`git credential fill`). Токен никогда не печатается.
//
// Формат Release Notes (файл release-notes/v<версия>.md):
//   ## Тип релиза            — Major / Minor / Patch (+ от какой версии)
//   ## Что добавили          — список изменений на русском
//   ## Что не добавили       — что намеренно не вошло в релиз
//   ## English               — необязательный блок с переводом тех же разделов;
//                              если нормального перевода нет, релиз выходит только на русском.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OWNER = 'Zaqod';
const REPO = 'sonora';
const REPO_DESCRIPTION =
  'Sonora — desktop-клиент для Яндекс Музыки, YouTube Music, SoundCloud, Spotify и VK Музыки';
const NOTES_DIR = 'release-notes';
const MAX_COMMITS = 200;

/* ------------------------------------------------------------------ */
/* Аргументы и утилиты                                                 */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const args = argv.slice(2);
  const command = args[0] && !args[0].startsWith('-') ? args[0] : 'check';
  const rest = command === args[0] ? args.slice(1) : args.slice();
  const flags = new Set();
  const options = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        options[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (rest[i + 1] && !rest[i + 1].startsWith('--') && ['tag', 'out', 'type', 'title'].includes(a.slice(2))) {
        options[a.slice(2)] = rest[++i];
      } else {
        flags.add(a.slice(2));
      }
    }
  }
  return { command, flags, options };
}

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    ...opts,
  });
  if (res.error) {
    if (opts.allowFail) return { ok: false, stdout: '', stderr: res.error.message };
    throw res.error;
  }
  const ok = res.status === 0;
  if (!ok && !opts.allowFail) {
    throw new Error(`${cmd} ${args.join(' ')} завершился с кодом ${res.status}: ${(res.stderr || '').trim()}`);
  }
  return { ok, stdout: res.stdout || '', stderr: res.stderr || '' };
}

function git(args, opts = {}) {
  const res = run('git', args, { allowFail: true, ...opts });
  return res.ok ? res.stdout.trim() : opts.fallback ?? '';
}

function readPackage() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
}

function parseSemver(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

function compareSemver(a, b) {
  const x = parseSemver(a);
  const y = parseSemver(b);
  if (!x || !y) return 0;
  for (const k of ['major', 'minor', 'patch']) {
    if (x[k] !== y[k]) return x[k] - y[k];
  }
  return 0;
}

function bumpType(prev, next) {
  const x = parseSemver(prev);
  const y = parseSemver(next);
  if (!x || !y) return 'Minor';
  if (y.major !== x.major) return 'Major';
  if (y.minor !== x.minor) return 'Minor';
  return 'Patch';
}

function notesPath(version) {
  return path.join(ROOT, NOTES_DIR, `v${version}.md`);
}

/* ------------------------------------------------------------------ */
/* Git: теги и коммиты                                                 */
/* ------------------------------------------------------------------ */

function versionTags() {
  const raw = git(['tag', '--list', 'v*']);
  return raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((t) => parseSemver(t))
    .sort((a, b) => compareSemver(b, a));
}

function previousTag(version) {
  const tags = versionTags();
  const prev = tags.find((t) => compareSemver(t, version) < 0);
  return prev || '';
}

function collectCommits(prevTag) {
  const range = prevTag ? `${prevTag}..HEAD` : 'HEAD';
  const fmt = '%H%x1f%s%x1f%b%x1e';
  const out = git(['log', '--no-merges', `--max-count=${MAX_COMMITS}`, `--format=${fmt}`, range]);
  const commits = [];
  for (const rec of out.split('\x1e')) {
    const chunk = rec.replace(/^\r?\n/, '');
    if (!chunk.trim()) continue;
    const [hash = '', subject = '', body = ''] = chunk.split('\x1f');
    commits.push({ hash: hash.trim(), subject: subject.trim(), body: body.trim() });
  }
  return commits;
}

// Классификация коммитов: feat/add/fix/... → «Что добавили»,
// remove/drop/not-added → «Что не добавили» (намеренно не вошло или убрано).
function classifyCommit(subject) {
  const s = String(subject || '').trim();
  const conv = /^([a-zA-Z]+)(?:\([^)]*\))?!?:\s*(.+)$/.exec(s);
  let type = '';
  let text = s;
  if (conv) {
    type = conv[1].toLowerCase();
    text = conv[2].trim();
  }
  const notAddedTypes = new Set(['remove', 'removed', 'drop', 'not-added', 'skip', 'revert']);
  if (notAddedTypes.has(type) || /^not[- ]added[:!\s]/i.test(s)) {
    return { kind: 'notAdded', text: text.replace(/^not[- ]added[:!\s]+/i, '').trim() };
  }
  return { kind: 'added', text };
}

function buildAutoNotes(version, prevTag) {
  const type = prevTag ? bumpType(prevTag, version) : 'Major';
  const head = prevTag ? `${type} (${prevTag.replace(/^v/, '')} → ${version})` : `${type} (первый релиз ${version})`;
  const added = [];
  const notAdded = [];
  for (const c of collectCommits(prevTag)) {
    const item = classifyCommit(c.subject);
    if (!item.text) continue;
    if (item.kind === 'notAdded') {
      if (!notAdded.includes(item.text)) notAdded.push(item.text);
    } else if (!added.includes(item.text)) {
      added.push(item.text);
    }
  }
  const lines = [];
  lines.push(`# Sonora ${version}`, '');
  lines.push('## Тип релиза', '', head, '');
  lines.push('## Что добавили', '');
  if (added.length) for (const t of added) lines.push(`- ${t}`);
  else lines.push('- Изменения не перечислены в коммитах.');
  lines.push('', '## Что не добавили', '');
  if (notAdded.length) for (const t of notAdded) lines.push(`- ${t}`);
  else lines.push('- В этом релизе нет намеренно исключённых изменений.');
  lines.push('');
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* Release Notes                                                       */
/* ------------------------------------------------------------------ */

function loadNotes(version) {
  const file = notesPath(version);
  if (fs.existsSync(file)) {
    return { text: fs.readFileSync(file, 'utf8').trim() + '\n', source: file };
  }
  const prev = previousTag(version);
  return { text: buildAutoNotes(version, prev), source: 'auto' };
}

function validateNotes(text) {
  const warnings = [];
  const required = [
    ['Тип релиза', /##\s*Тип релиза/i],
    ['Что добавили', /##\s*Что добавили/i],
    ['Что не добавили', /##\s*Что не добавили/i],
  ];
  for (const [name, re] of required) {
    if (!re.test(text)) warnings.push(`В Release Notes нет обязательного раздела «${name}».`);
  }
  if (!/\b(Major|Minor|Patch)\b/i.test(text)) {
    warnings.push('В разделе «Тип релиза» не указан Major / Minor / Patch.');
  }
  if (!/##\s*English\b/i.test(text)) {
    warnings.push('Английский перевод отсутствует — релиз будет опубликован только на русском.');
  }
  return warnings;
}

/* ------------------------------------------------------------------ */
/* README и описание репозитория                                       */
/* ------------------------------------------------------------------ */

// README обновляется только при реальной необходимости: если в примерах
// текущей версии (Sonora X.Y.Z / Setup X.Y.Z.exe) осталась старая версия.
function checkReadme(version, { write = false } = {}) {
  const file = path.join(ROOT, 'README.md');
  if (!fs.existsSync(file)) return { changed: false, missing: true, notes: ['README.md не найден'] };
  const before = fs.readFileSync(file, 'utf8');
  const current = parseSemver(version);
  const staleVersions = new Set();
  const collect = (re) => {
    for (const m of before.matchAll(re)) {
      const v = m[1];
      if (v !== version && parseSemver(v) && current && compareSemver(v, version) < 0) staleVersions.add(v);
    }
  };
  collect(/Sonora\s+(\d+\.\d+\.\d+)/g);
  collect(/Setup[ .](\d+\.\d+\.\d+)/g);

  let after = before;
  for (const old of staleVersions) {
    const esc = old.replace(/\./g, '\\.');
    after = after
      .replace(new RegExp(`(Sonora\\s+)${esc}`, 'g'), `$1${version}`)
      .replace(new RegExp(`(Setup[ .])${esc}`, 'g'), `$1${version}`);
  }
  const hasCurrent = new RegExp(`(Sonora\\s+${version.replace(/\./g, '\\.')}|Setup[ .]${version.replace(/\./g, '\\.')})`).test(after);
  const changed = after !== before;
  if (changed && write) fs.writeFileSync(file, after, 'utf8');
  const notes = [];
  if (changed) {
    notes.push(`README: версия обновлена ${[...staleVersions].join(', ')} → ${version}${write ? '' : ' (черновик, запустите с записью)'}.`);
  } else if (hasCurrent) {
    notes.push(`README: актуален (указана версия ${version}).`);
  } else {
    notes.push(`README: не найдено упоминание текущей версии ${version} — проверьте вручную.`);
  }
  return { changed, missing: false, staleVersions: [...staleVersions], notes };
}

/* ------------------------------------------------------------------ */
/* GitHub API                                                          */
/* ------------------------------------------------------------------ */

let cachedToken = null;

function getToken() {
  if (cachedToken !== null) return cachedToken;
  if (process.env.GITHUB_TOKEN) return (cachedToken = process.env.GITHUB_TOKEN.trim());
  if (process.env.GH_TOKEN) return (cachedToken = process.env.GH_TOKEN.trim());

  // Git Credential Manager: токен уже сохранён после входа в GitHub.
  try {
    const res = spawnSync('git', ['credential', 'fill'], {
      cwd: ROOT,
      input: 'protocol=https\nhost=github.com\n\n',
      encoding: 'utf8',
      timeout: 15000,
    });
    if (res.status === 0) {
      for (const line of String(res.stdout || '').split(/\r?\n/)) {
        if (line.startsWith('password=')) {
          const token = line.slice('password='.length).trim();
          if (token) return (cachedToken = token);
        }
      }
    }
  } catch {}

  try {
    const res = spawnSync('gh', ['auth', 'token'], { cwd: ROOT, encoding: 'utf8', timeout: 10000 });
    if (res.status === 0 && String(res.stdout || '').trim()) {
      return (cachedToken = String(res.stdout).trim());
    }
  } catch {}

  return (cachedToken = '');
}

async function api(url, { method = 'GET', token, body, headers = {}, allow404 = false, raw = false } = {}) {
  const auth = token || getToken();
  if (!auth) throw new Error('Нет токена GitHub (GITHUB_TOKEN / GH_TOKEN / git credential / gh).');
  const isUpload = url.startsWith('https://uploads.github.com');
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${auth}`,
      'User-Agent': 'Sonora-Release-Script',
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body !== undefined && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body),
  });
  if (res.status === 404 && allow404) return null;
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = data && data.message ? data.message : text.slice(0, 200);
    const hint = isUpload ? ' (загрузка ассета)' : '';
    throw new Error(`GitHub API ${method} ${url}${hint}: ${res.status} ${msg}`);
  }
  return raw ? res : data;
}

async function checkRepoDescription({ token, update = false } = {}) {
  const auth = token || getToken();
  if (!auth) return { changed: false, skipped: true, notes: ['Описание репозитория: нет токена GitHub — проверка пропущена.'] };
  const repo = await api(`https://api.github.com/repos/${OWNER}/${REPO}`, { token: auth });
  if (!repo) return { changed: false, skipped: true, notes: ['Описание репозитория: репозиторий не найден.'] };
  const current = String(repo.description || '').trim();
  const desired = REPO_DESCRIPTION.trim();
  if (current === desired) {
    return { changed: false, notes: ['Описание репозитория: актуально.'] };
  }
  if (!update) {
    return {
      changed: true,
      notes: [`Описание репозитория устарело: «${current || '(пусто)'}» → «${desired}».`],
    };
  }
  await api(`https://api.github.com/repos/${OWNER}/${REPO}`, {
    method: 'PATCH',
    token: auth,
    body: { description: desired },
  });
  return { changed: true, notes: [`Описание репозитория обновлено: «${desired}».`] };
}

/* ------------------------------------------------------------------ */
/* Установщик                                                          */
/* ------------------------------------------------------------------ */

function findInstallers(version) {
  const dist = path.join(ROOT, 'dist');
  if (!fs.existsSync(dist)) return [];
  const out = [];
  const esc = version.replace(/\./g, '\\.');
  const re = new RegExp(`Setup[ ._-]*${esc}\\.exe$`, 'i');
  for (const name of fs.readdirSync(dist)) {
    if (re.test(name)) {
      const full = path.join(dist, name);
      try {
        if (fs.statSync(full).isFile()) out.push(full);
      } catch {}
    }
  }
  return out.sort();
}

/* ------------------------------------------------------------------ */
/* Команды                                                             */
/* ------------------------------------------------------------------ */

async function cmdCheck(options) {
  const pkg = readPackage();
  const version = String(pkg.version || '');
  if (!parseSemver(version)) throw new Error(`Некорректная версия в package.json: ${version}`);
  const prev = previousTag(version);
  const type = prev ? bumpType(prev, version) : 'Major';
  const notes = loadNotes(version);
  const warnings = validateNotes(notes.text);
  const readme = checkReadme(version, { write: false });
  const installers = findInstallers(version);
  let repo = { skipped: true, notes: [] };
  try {
    repo = await checkRepoDescription({ update: false });
  } catch (err) {
    repo = { skipped: true, notes: [`Описание репозитория: ошибка проверки (${err.message}).`] };
  }
  console.log(`Версия:      ${version}`);
  console.log(`Тег:         v${version}${prev ? ` (предыдущий: ${prev})` : ' (первый релиз)'}`);
  console.log(`Тип релиза:  ${type}`);
  console.log(`Заметки:     ${notes.source === 'auto' ? 'автосборка из коммитов (только RU)' : path.relative(ROOT, notes.source)}`);
  for (const w of warnings) console.log(`  ! ${w}`);
  for (const n of [...readme.notes, ...repo.notes]) console.log(n);
  console.log(
    installers.length
      ? `Установщик:  ${installers.map((f) => path.relative(ROOT, f)).join(', ')}`
      : `Установщик:  dist/*Setup ${version}.exe не найден (соберите: npm run package:win)`
  );
  return 0;
}

async function cmdNotes(options, flags) {
  const version = String(readPackage().version || '');
  const notes = loadNotes(version);
  if (options.out) {
    const out = path.resolve(ROOT, options.out);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, notes.text, 'utf8');
    console.log(`Release Notes записаны: ${out}`);
    return 0;
  }
  if (flags.has('write')) {
    if (notes.source !== 'auto') {
      console.log(`Файл уже существует: ${path.relative(ROOT, notes.source)} (не перезаписываю).`);
      return 0;
    }
    const file = notesPath(version);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, notes.text, 'utf8');
    console.log(`Release Notes записаны: ${path.relative(ROOT, file)}`);
    return 0;
  }
  for (const w of validateNotes(notes.text)) console.error(`[warn] ${w}`);
  process.stdout.write(notes.text);
  return 0;
}

// GitHub заменяет пробелы в имени ассета на точки (Setup 1.2.0.exe →
// Setup.1.2.0.exe), поэтому при поиске дубликата сравниваем нормализованные имена.
function normalizeAssetName(name) {
  return String(name || '').replace(/ /g, '.');
}

// Загрузка через curl: Node fetch (undici) иногда обрывает отправку больших
// установщиков с ошибкой «fetch failed»; curl льёт файл с диска потоком.
function uploadAssetViaCurl(uploadUrl, filePath, token) {
  const curl = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const res = spawnSync(
    curl,
    [
      '-sS',
      '--max-time',
      '3600',
      '-X',
      'POST',
      '-H',
      `Authorization: Bearer ${token}`,
      '-H',
      'Accept: application/vnd.github+json',
      '-H',
      'Content-Type: application/octet-stream',
      '-H',
      'User-Agent: Sonora-Release-Script',
      '--data-binary',
      `@${filePath}`,
      uploadUrl,
    ],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 3600000 }
  );
  if (res.error) throw res.error;
  let data = null;
  try {
    data = JSON.parse(String(res.stdout || ''));
  } catch {}
  if (res.status !== 0 || !data || !data.id) {
    const msg = (data && data.message) || String(res.stderr || res.stdout || '').trim().slice(0, 300) || `код ${res.status}`;
    throw new Error(`curl не смог загрузить ассет: ${msg}`);
  }
  return data;
}

async function uploadAsset(uploadUrl, filePath, token) {
  const data = fs.readFileSync(filePath);
  try {
    return await api(uploadUrl, {
      method: 'POST',
      token,
      body: data,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(data.length),
      },
      raw: true,
    });
  } catch (err) {
    console.warn(`[warn] загрузка через fetch не удалась (${(err && err.message) || err}), пробую curl…`);
    return uploadAssetViaCurl(uploadUrl, filePath, token);
  }
}

async function cmdPublish(options, flags) {
  const token = getToken();
  if (!token) throw new Error('Нет токена GitHub: задайте GITHUB_TOKEN/GH_TOKEN, войдите через gh или Git Credential Manager.');
  const pkg = readPackage();
  const version = String(pkg.version || '');
  if (!parseSemver(version)) throw new Error(`Некорректная версия в package.json: ${version}`);
  const tag = (options.tag || `v${version}`).trim();
  const m = /^v(\d+\.\d+\.\d+)$/.exec(tag);
  if (!m || m[1] !== version) {
    throw new Error(`Тег ${tag} не совпадает с версией package.json (${version}). Сначала обновите версию.`);
  }

  // README: правим только если в примерах осталась старая версия.
  const readme = checkReadme(version, { write: true });
  for (const n of readme.notes) console.log(n);

  // Описание репозитория: PATCH только если отличается.
  if (!flags.has('no-repo-update')) {
    const repo = await checkRepoDescription({ token, update: true });
    for (const n of repo.notes) console.log(n);
  }

  // Заметки релиза.
  const notes = loadNotes(version);
  const warnings = validateNotes(notes.text);
  for (const w of warnings) console.warn(`[warn] ${w}`);
  fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
  const notesFile = path.join(ROOT, 'dist', `release-notes-${tag}.md`);
  fs.writeFileSync(notesFile, notes.text, 'utf8');

  // Тег: создаём и отправляем в origin, если его ещё нет.
  if (!flags.has('no-push-tag')) {
    const localTag = git(['tag', '--list', tag]);
    if (!localTag) {
      run('git', ['tag', '-a', tag, '-m', `Sonora ${version}`]);
      console.log(`Создан тег ${tag}.`);
    }
    const remoteTag = git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`]);
    if (!remoteTag) {
      run('git', ['push', 'origin', `refs/tags/${tag}`]);
      console.log(`Тег ${tag} отправлен в origin.`);
    }
  }

  const draft = flags.has('draft');
  const prerelease = flags.has('prerelease');
  const releaseName = `Sonora ${version}`;

  let release = await api(`https://api.github.com/repos/${OWNER}/${REPO}/releases/tags/${tag}`, {
    token,
    allow404: true,
  });
  if (!release) {
    release = await api(`https://api.github.com/repos/${OWNER}/${REPO}/releases`, {
      method: 'POST',
      token,
      body: {
        tag_name: tag,
        name: releaseName,
        body: notes.text,
        draft,
        prerelease,
      },
    });
    console.log(`Создан релиз: ${release.html_url}`);
  } else {
    release = await api(`https://api.github.com/repos/${OWNER}/${REPO}/releases/${release.id}`, {
      method: 'PATCH',
      token,
      body: {
        name: releaseName,
        body: notes.text,
        draft: draft || !!release.draft,
        prerelease: prerelease || !!release.prerelease,
      },
    });
    console.log(`Обновлён существующий релиз: ${release.html_url}`);
  }

  // Ассеты: заменяем установщик с тем же именем, чтобы не плодить дубликаты.
  if (!flags.has('no-assets')) {
    const installers = findInstallers(version);
    if (!installers.length) {
      console.warn(`[warn] Установщик dist/*Setup ${version}.exe не найден — релиз опубликован без ассета.`);
    }
    const assets = Array.isArray(release.assets) ? release.assets.slice() : [];
    for (const file of installers) {
      const name = path.basename(file);
      const existing = assets.find(
        (a) => a.name === name || normalizeAssetName(a.name) === normalizeAssetName(name)
      );
      if (existing) {
        await api(`https://api.github.com/repos/${OWNER}/${REPO}/releases/assets/${existing.id}`, {
          method: 'DELETE',
          token,
        });
        console.log(`Удалён старый ассет ${name}.`);
      }
      const sizeMb = (fs.statSync(file).size / (1024 * 1024)).toFixed(1);
      console.log(`Загружаю ${name} (${sizeMb} МБ)…`);
      const uploadUrl = `https://uploads.github.com/repos/${OWNER}/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`;
      const asset = await uploadAsset(uploadUrl, file, token);
      console.log(`Ассет загружен: ${asset.browser_download_url || asset.name}`);
    }
  }

  console.log(`Готово: ${release.html_url}`);
  return 0;
}

async function main() {
  const { command, flags, options } = parseArgs(process.argv);
  if (command === 'check') return cmdCheck(options);
  if (command === 'notes') return cmdNotes(options, flags);
  if (command === 'publish') return cmdPublish(options, flags);
  console.error(`Неизвестная команда: ${command}\nИспользуйте: check | notes | publish`);
  return 2;
}

main()
  .then((code) => {
    process.exitCode = code || 0;
  })
  .catch((err) => {
    console.error(`[release] ошибка: ${(err && err.message) || err}`);
    process.exitCode = 1;
  });
