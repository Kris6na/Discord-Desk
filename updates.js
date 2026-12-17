import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';

const LATEST = 'https://api.github.com/repos/Kris6na/Discord-Desk/releases/latest';

const parseVersion = (v) => {
  const clean = String(v || '').trim().replace(/^v/i, '').split('+')[0];
  const [core, ...preParts] = clean.split('-');
  const nums = core.split('.').map((n) => parseInt(n, 10) || 0);
  return { nums, pre: preParts.join('-') };
};

const isNewer = (a, b) => {
  const x = parseVersion(a);
  const y = parseVersion(b);
  const len = Math.max(x.nums.length, y.nums.length);
  for (let i = 0; i < len; i++) {
    const xv = x.nums[i] || 0;
    const yv = y.nums[i] || 0;
    if (xv !== yv) return xv > yv;
  }
  if (!x.pre && y.pre) return true;
  if (x.pre && !y.pre) return false;
  return x.pre > y.pre;
};

// Delete APKs left over from earlier updates
async function cleanupUpdates() {
  try {
    const files = await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory);
    await Promise.all(
      files
        .filter((f) => /^update-.*\.apk$/.test(f))
        .map((f) => FileSystem.deleteAsync(FileSystem.cacheDirectory + f, { idempotent: true }))
    );
  } catch {
    // Nothing to clean, or the cache can't be read
  }
}

// The newer release if there is one, otherwise null
export async function findUpdate() {
  if (Platform.OS !== 'android') return null;
  const res = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}. Try again later.`);
  const data = await res.json();
  const apk = (data.assets || []).find((a) => a.name.endsWith('.apk'));
  const current = Application.nativeApplicationVersion || '0';
  if (!apk || !isNewer(data.tag_name, current)) return null;
  return { tag: data.tag_name, url: apk.browser_download_url, size: apk.size };
}

// State and actions for the Updates row on the main menu
export function useUpdater() {
  const isAndroid = Platform.OS === 'android';
  const current = Application.nativeApplicationVersion || '0';
  const [release, setRelease] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  // Quiet check on launch: says nothing if offline or GitHub is unavailable
  useEffect(() => {
    if (!isAndroid) return;
    cleanupUpdates();
    findUpdate().then(setRelease).catch(() => {});
  }, [isAndroid]);

  const run = async (task) => {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      setStatus(e.message || 'Something went wrong. Try again.');
    }
    setBusy(false);
  };

  const check = () =>
    run(async () => {
      setRelease(null);
      setStatus('Checking…');
      const found = await findUpdate();
      setRelease(found);
      const sizeLabel =
        found && found.size > 0 ? ` (${(found.size / 1048576).toFixed(0)} MB)` : '';
      setStatus(
        found ? `${found.tag} is available${sizeLabel}.` : 'You have the latest version.'
      );
    });

  const install = () =>
    run(async () => {
      setStatus('Starting download…');
      const path = `${FileSystem.cacheDirectory}update-${release.tag}.apk`;
      const download = FileSystem.createDownloadResumable(release.url, path, {}, (p) => {
        const total = release.size || p.totalBytesExpectedToWrite || 0;
        if (total > 0) {
          const percent = Math.min(100, Math.floor((p.totalBytesWritten / total) * 100));
          setStatus(`Downloading ${percent}%`);
        } else {
          setStatus('Downloading…');
        }
      });
      const result = await download.downloadAsync();
      const info = await FileSystem.getInfoAsync(path);
      if (
        result?.status !== 200 ||
        !info.exists ||
        (release.size > 0 && info.size !== release.size)
      ) {
        await FileSystem.deleteAsync(path, { idempotent: true });
        throw new Error('The download was incomplete. Try again.');
      }
      setStatus('Confirm the install in the Android window.');
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: await FileSystem.getContentUriAsync(path),
        flags: 1, // lets the installer read the file
        type: 'application/vnd.android.package-archive',
      });
    });

  return {
    subtitle: !isAndroid
      ? `v${current}`
      : status || (release ? `Tap to install ${release.tag}` : `v${current} · Tap to check`),
    dot: isAndroid && !!release,
    busy: !isAndroid || !!busy,
    press: !isAndroid || busy ? () => {} : release ? install : check,
  };
}
