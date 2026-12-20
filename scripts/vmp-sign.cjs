// Widevine VMP signing hook for CastLabs Electron for Content Security (ECS).
//
// ECS releases published since December 2026 are not VMP-signed, and earlier
// pre-signed releases are signed for development only (Widevine UAT / services
// that accept development clients). Production license servers such as
// Spotify's require a production VMP signature.
//
// This hook runs after electron-builder has edited/signed the packaged
// executable and before the NSIS installer is built. If a CastLabs EVS account
// is configured (cached tokens in ~/.config/evs/config.json or
// EVS_ACCOUNT_NAME/EVS_PASSWD), the packaged app is signed with
// `python -m castlabs_evs.vmp sign-pkg`. Without EVS the build continues with
// a warning, unless SONORA_VMP_STRICT=1 is set.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

function evsConfigPath() {
  const env = process.env.EVS_CONFIG_FILE;
  if (env) return path.resolve(env.replace(/^~(?=$|[\\/])/, os.homedir()));
  return path.join(os.homedir(), '.config', 'evs', 'config.json');
}

function renameStaleDevSignature(appOutDir, productFilename) {
  // electron-builder renames electron.exe to <product>.exe; CastLabs tooling
  // expects the sibling VMP signature file to match the executable name.
  const oldSig = path.join(appOutDir, 'electron.exe.sig');
  const newSig = path.join(appOutDir, `${productFilename}.exe.sig`);
  try {
    if (fs.existsSync(oldSig) && !fs.existsSync(newSig)) {
      fs.renameSync(oldSig, newSig);
    }
  } catch (err) {
    console.warn('[vmp] could not rename development signature:', err.message);
  }
}

module.exports = async function afterSign(context) {
  try {
    const platform = context.electronPlatformName;
    if (platform !== 'win32' && platform !== 'darwin') return;
    const appOutDir = context.appOutDir;
    const productFilename =
      (context.packager && context.packager.appInfo && context.packager.appInfo.productFilename) || 'Sonora Yandex Music';
    if (platform === 'win32') renameStaleDevSignature(appOutDir, productFilename);

    const hasEnvCreds = !!(process.env.EVS_ACCOUNT_NAME && process.env.EVS_PASSWD);
    const hasConfig = fs.existsSync(evsConfigPath());
    if (!hasEnvCreds && !hasConfig) {
      console.warn(
        [
          '[vmp] Production VMP signing skipped: no CastLabs EVS account configured.',
          '[vmp] Spotify playback needs a production VMP signature. Create a free EVS account:',
          '[vmp]   python -m pip install --upgrade castlabs-evs',
          '[vmp]   python -m castlabs_evs.account signup',
          '[vmp] then rebuild with `npm run package:win`.',
        ].join('\n')
      );
      if (process.env.SONORA_VMP_STRICT === '1') throw new Error('VMP signing required (SONORA_VMP_STRICT=1)');
      return;
    }

    const python = process.env.EVS_PYTHON || process.env.SONORA_PYTHON || 'python';
    const check = spawnSync(python, ['-c', 'import castlabs_evs'], { stdio: 'ignore', shell: false });
    if (check.error || check.status !== 0) {
      console.warn(
        `[vmp] castlabs-evs is not installed for "${python}" (pip install --upgrade castlabs-evs); skipping production VMP signing.`
      );
      if (process.env.SONORA_VMP_STRICT === '1') throw new Error('castlabs-evs is not installed (SONORA_VMP_STRICT=1)');
      return;
    }

    console.log(`[vmp] Signing ${appOutDir} with CastLabs EVS (python -m castlabs_evs.vmp sign-pkg)...`);
    // EVS uploads the app executable to S3. A single small connection is
    // heavily throttled on many home links (the upload token then expires
    // before the ~240 MB Electron exe finishes), so upload the executable
    // gzip-compressed with several parallel multipart parts ("-z" + 20 MB
    // parts, 12 connections: ~20 s instead of timing out after ~22 min).
    const gzArgs = process.env.SONORA_VMP_NO_GZIP === '1' ? [] : ['-z'];
    const res = spawnSync(python, ['-m', 'castlabs_evs.vmp', 'sign-pkg', ...gzArgs, appOutDir], {
      stdio: 'inherit',
      shell: false,
      cwd: (context.packager && context.packager.projectDir) || process.cwd(),
      env: {
        ...process.env,
        ...(process.stdin.isTTY ? {} : { EVS_NO_ASK: '1' }),
        EVS_MULTIPART_PART_SIZE: process.env.EVS_MULTIPART_PART_SIZE || '20',
        EVS_MULTIPART_MAX_CONCURRENCY: process.env.EVS_MULTIPART_MAX_CONCURRENCY || '12',
      },
    });
    if (res.error || res.status !== 0) {
      const msg = res.error ? res.error.message : `exit code ${res.status}`;
      console.warn(`[vmp] EVS signing failed (${msg}); packaged app keeps its previous signature.`);
      if (process.env.SONORA_VMP_STRICT === '1') throw new Error('VMP signing failed');
      return;
    }
    console.log('[vmp] EVS signing finished.');
  } catch (err) {
    console.warn('[vmp] hook error:', err && err.message ? err.message : err);
    if (process.env.SONORA_VMP_STRICT === '1') throw err;
  }
};

module.exports.default = module.exports;
