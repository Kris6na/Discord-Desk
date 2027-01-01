<div align="center">
  <img src="./assets/icon.png" alt="Discord Desk icon" width="88" />
  <h1>Discord Desk</h1>
  <p><strong>An Android application for composing, previewing, and sending Discord messages through bots and webhooks.</strong></p>
  <p>
    Android (arm64-v8a) &middot; React Native &middot; Expo &middot; MIT License
  </p>
  <p>
    <a href="../../releases">Download Latest APK</a> &middot;
    <a href="#features">Features</a> &middot;
    <a href="#getting-started">Getting Started</a> &middot;
    <a href="#privacy--security">Privacy</a> &middot;
    <a href="#development">Development</a>
  </p>
</div>

---

Discord Desk brings a full Discord message builder to your phone. Craft plain text, multi-embed posts, or **Components V2** layouts, preview how they will render, and publish directly through your own bots or webhooks.

It communicates straight with Discord&rsquo;s API (`discord.com/api/v10`). No backend, no accounts, and no telemetry.

## Features

### Message Modes

| Mode | Capabilities |
| :--- | :--- |
| **Plain Text** | Full Discord markdown, relative/formatted timestamps, mentions, and link-preview suppression. |
| **Embeds** | Multiple rich embeds with author/footer sections, preset or custom HSL accent colors, inline fields, thumbnails, timestamps, and up to 4 grouped images. |
| **Components V2** | Accented containers (with optional spoilers), text blocks with thumbnail or link-button accessories, image galleries, link-button rows with Unicode or server emojis, and separators. |

### Compose, Inspect & Preview

- **Editor, JSON & Preview tabs** &mdash; Switch seamlessly between the visual builder, a plain-text JSON editor (with undo/redo, live validation, one-tap fixes for small syntax mistakes, and Discohook/Discord JSON import & export), and an approximate Discord preview.
- **Smart autocomplete** &mdash; Inline suggestions for `@mentions`, `#channels`, `:emojis:`, and `time:` timestamps, plus a custom date & time picker.
- **Customizable toolbar** &mdash; Quick formatting, insert triggers, clipboard actions, and delivery toggles (mentions, silent delivery, suppress embeds), all configurable in **Settings**.
- **Auto-Split** &mdash; Automatically breaks long text, embeds, or Components V2 layouts into sequential messages while keeping fenced code blocks intact.

### Attachments, Bots & Threads

- **Rich attachments** &mdash; Attach up to 10 photos or files, paste images from the clipboard, toggle spoilers, compress photos, and insert `attachment://` references with one tap.
- **Multi-bot & webhook credentials** &mdash; Save multiple bots and webhooks, pick a default sender, rotate bot tokens without losing synced servers, and customize webhook usernames and avatars.
- **Server sync** &mdash; Sync channels, active threads, roles, emojis, and members per server, with per-server default channels and searchable pickers.
- **Replies & threads** &mdash; Reply by message link, post to active threads, create forum posts, or attach a new thread to an existing or saved message.

### Saved Drafts & History

- **Saved Messages** &mdash; Searchable library of up to 100 reusable templates on your device, with rename, duplicate, JSON backup import/export, and fetch-by-link.
- **Sent Messages** &mdash; Edit live messages on Discord, reuse them as new drafts, copy message links, or delete them directly.
- **Automatic draft recovery** &mdash; Unsent drafts are saved locally as you type so nothing is lost if the app restarts.

### Design & Updates

- **System, Light & Dark themes** with Inter and JetBrains Mono typography.
- **Built-in update checker** that fetches the latest GitHub Release and hands the APK to Android&rsquo;s installer.

---

## Getting Started

1. **Install** &mdash; Download the latest APK from [**Releases**](../../releases) *(built for 64-bit `arm64-v8a` Android devices)* and allow installs from your browser or file manager if prompted.
2. **Add a credential** &mdash; Open **Credentials**, switch to **Bots** or **Webhooks**, and save a Discord bot token or webhook URL.
3. **Sync a server** *(bots only)* &mdash; Tap **Add server** on your bot card, optionally set a default server/channel, and tap **Sync**.
4. **Compose & send** &mdash; Open **New Message**, pick your sender and destination, check **Preview**, and tap **Send**.

> **Bot permissions:** Create your bot in the [Discord Developer Portal](https://discord.com/developers/applications) and grant it permission to view channels and send messages (plus attach files or create threads/forum posts as needed). Enable **Server Members Intent** if you want `@member` autocomplete.

---

## Privacy & Security

- **Encrypted credentials** &mdash; Bot tokens and webhook URLs are stored on-device using `expo-secure-store` and masked in the UI.
- **Local-only data** &mdash; Preferences, drafts, templates, and synced server caches stay on your device in `AsyncStorage`.
- **No third-party servers** &mdash; Network traffic goes only to `discord.com/api/v10` and GitHub Releases (for update checks).
- **Backup protection** &mdash; Android cloud backup is disabled (`allowBackup: false`) so credentials are never copied into device backups.

---

## Development

### Prerequisites

- Node.js 20 & npm
- Expo Go or Android Studio for local testing *(plus JDK 17 for local APK builds)*

### Run & Test Locally

```bash
npm install
npm start        # Launch Expo dev server (press 'a' for Android emulator)
npm test         # Run Jest unit tests
```

<details>
<summary><strong>Project Layout</strong></summary>

The app is plain JavaScript with source files at the repository root and Jest tests in `__tests__/`.

| Area | Files |
| :--- | :--- |
| **Entry & Navigation** | `index.js`, `App.js`, `windows.js` |
| **Composer** | `compose.js`, `composeContext.js`, `composeToolbar.js`, `composeDestinationCards.js`, `sendProgress.js` |
| **Editors & Preview** | `editors.js`, `embedEditor.js`, `blockEditor.js`, `jsonEditor.js`, `editorControls.js`, `buttonline.js`, `preview.js` |
| **Message Logic** | `messageBuilder.js`, `load.js`, `mentions.js`, `suggestions.js`, `attachments.js`, `errors.js`, `linkCheck.js` |
| **Discord API** | `api.js`, `useGuildCache.js` |
| **Storage & State** | `useConfigStorage.js`, `useMessageLists.js`, `configHelpers.js`, `defaults.js` |
| **Screens & Pickers** | `credentials.js`, `settings.js`, `savedMessages.js`, `sentHistory.js`, `pickers.js`, `dialogs.js`, `list.js` |
| **UI & Theming** | `ui.js`, `theme.js`, `color.js` |
| **Updates** | `updates.js` |
| **Tests** | `__tests__/errors.test.js`, `__tests__/load.test.js`, `__tests__/mentions.test.js`, `__tests__/messageBuilder.test.js` |

</details>

<details>
<summary><strong>Release APK Workflow (GitHub Actions)</strong></summary>

Pushes to `main` *(excluding Markdown, `LICENSE`, `.gitignore`, and the workflow file itself)* or manual **Run workflow** triggers run `.github/workflows/build.yml`:

1. Verifies signing secrets (`KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`) and runs `npm test`.
2. Computes the version as `<major>.<minor>.<run_number>` from `VERSION` *(overwriting `app.json` and `package.json` during CI)*.
3. Runs `expo prebuild` and builds a signed `arm64-v8a` release APK.
4. Publishes the APK to GitHub Releases and retains the 5 newest releases.

</details>

### Tech Stack

Expo SDK 54 &middot; React Native 0.81 &middot; React 19 &middot; React Navigation &middot; `expo-secure-store` &middot; `AsyncStorage` &middot; `expo-image-picker` &middot; `expo-document-picker` &middot; `expo-clipboard` &middot; `expo-file-system`

---

<p align="center">
  Released under the <a href="./LICENSE">MIT License</a>.
</p>
