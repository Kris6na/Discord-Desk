import { useState } from 'react';
import { Text } from 'react-native';
import * as Application from 'expo-application';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { s, Button, Section } from './ui';

const LATEST = 'https://api.github.com/repos/Kris6na/Discord-Desk/releases/latest';

const isNewer = (a, b) => {
  const x = a.replace(/^v/i, '').split('.').map(Number);
  const y = b.replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
};

// Delete APKs left over from earlier updates. Call once when the app starts.
export async function cleanupUpdates() {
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
  const res = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}. Try again later.`);
  const data = await res.json();
  const apk = (data.assets || []).find((a) => a.name.endsWith('.apk'));
  const current = Application.nativeApplicationVersion || '0';
  if (!apk || !isNewer(data.tag_name, current)) return null;
  return { tag: data.tag_name, url: apk.browser_download_url, size: apk.size };
}

export function UpdatesSection() {
  const current = Application.nativeApplicationVersion || '0';
  const [release, setRelease] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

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
      setStatus(
        found
          ? `${found.tag} is available (${(found.size / 1048576).toFixed(0)} MB).`
          : 'You have the latest version.'
      );
    });

  const install = () =>
    run(async () => {
      const path = `${FileSystem.cacheDirectory}update-${release.tag}.apk`;
      const download = FileSystem.createDownloadResumable(release.url, path, {}, (p) => {
        const percent = Math.floor((p.totalBytesWritten / release.size) * 100);
        setStatus(`Downloading ${percent}%`);
      });
      const result = await download.downloadAsync();
      const info = await FileSystem.getInfoAsync(path);
      if (result?.status !== 200 || info.size !== release.size) {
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

  return (
    <Section title="Updates" start>
      <Text style={s.text}>Installed version: {current}</Text>
      {status ? <Text style={s.muted}>{status}</Text> : null}
      <Button
        title={release ? `Install ${release.tag}` : 'Check for updates'}
        icon={release ? 'download' : 'refresh-cw'}
        onPress={busy ? () => {} : release ? install : check}
      />
    </Section>
  );
}
