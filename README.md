<p align="center">
  <img src="./assets/icon.png" alt="Discord Desk icon" width="96" />
</p>

<h1 align="center">Discord Desk</h1>

<p align="center">
  A mobile studio for composing, previewing, and sending Discord messages through bots or webhooks.
</p>

<p align="center">
  Android · React Native · Expo · MIT licensed
</p>

---

## Overview

Discord Desk lets you build rich Discord messages from your phone, check exactly how they will look, and send them through a bot or a webhook. It talks straight to Discord's API. There is no backend and no account to create.

## Features

### Three message modes

| Mode | What you can build |
| --- | --- |
| **Plain Text** | Standard messages with Discord markdown. |
| **Embeds** | Multiple embeds with author headers, preset or HSL colors, inline fields, up to 4 grouped images, thumbnails, footers, and timestamps. |
| **Components V2** | Accented containers (optionally spoilered), text blocks with a thumbnail or link-button accessory, image galleries, link-button rows with URL and emoji controls, and separators. |

### Editing and preview

- Switch between **Editor**, **JSON**, and **Preview** tabs.
- Undo and redo, JSON validation, and export or share.
- Import existing messages as Discord or Discohook JSON.
- Autocomplete for mentions (`@`), channels (`#`), emojis (`:`), and timestamps (`time:`).

### Attachments and delivery

- Attach up to 10 photos or files, with optional photo compression, clipboard image paste, spoiler toggles, and one-tap `attachment://` insertion.
- Composer toolbar controls for allowed mentions (users, roles, `@everyone` and `@here`), silent delivery, and embed suppression. Choose which toolbar buttons appear under **Settings → Toolbar Options**.
- **Auto-Split** breaks long text, embeds, or Components V2 layouts into sequential messages. It keeps code blocks intact and splits by paragraph, line, or word.

### Bots, webhooks, and threads

- Save multiple bots and webhooks under **Credentials**, and mark one as the default sender.
- For each bot, add servers, pick a default server, and tap **Sync** to load channels, active threads, roles, emojis, and members.
- Send through webhooks with auto-filled channels and custom username and avatar overrides.
- Reply in existing threads or create new forum posts.

### Saved and sent messages

- **Saved Messages** keeps reusable drafts on your device. You can rename, duplicate, import, and delete them, or load one by link.
- **Sent Messages** lists what you recently sent, so you can reload a message into the editor or delete it on Discord.

### Appearance

- System, light, and dark themes.
- Inter and JetBrains Mono typography.

## Getting started

1. Download the latest APK from the [**Releases**](../../releases) page and install it (built for 64-bit `arm64-v8a` Android devices). Android may ask you to allow installs from your browser or file manager.
2. Open **Credentials**, tap **+ Add** under **Bots** or **Webhooks**, and save a Discord bot token or webhook URL.
3. If you added a bot, tap **Add Server** on its card, optionally set it as **Default**, and tap **Sync**.
4. Open **New Message**, choose a sender and destination, build your message, check **Preview**, and tap **Send**.

### Bot requirements

Create a bot in the [Discord Developer Portal](https://discord.com/developers/applications), invite it to your server, and give it permission to view the target channels and send messages. Posting to forum channels, creating threads, and attaching files each need the matching permission. If Discord rejects a send, Discord Desk shows the underlying reason, such as missing permissions, an unknown channel, a revoked token, or a rate limit.

## Privacy and security

- Bot tokens and webhook URLs are stored on your device in encrypted storage (`expo-secure-store`).
- Preferences and cached server data (channels, roles, emojis, members) are stored locally with AsyncStorage.
- The app contacts only Discord (`discord.com/api/v10`) and GitHub Releases (to check for updates). No third-party servers are involved.
- Android backup is disabled (`allowBackup: false`), so credentials are not copied into device backups.

## Updates

Discord Desk checks this repository's latest GitHub Release. When a newer version exists, it can download the APK and hand it to Android's installer. The app requests the `REQUEST_INSTALL_PACKAGES` permission for this.

## Development

### Prerequisites

- Node.js 20
- npm
- Android Studio or a device with Expo Go for local testing, plus JDK 17 if you build the APK locally

### Run locally

```bash
npm install
npm start
```

Open the project in Expo Go, or press `a` to launch an Android emulator.

### Tests

```bash
npm test
```

Unit tests live in `__tests__/` and cover message building, mention handling, Discohook import, and error classification. They run on Jest with the `jest-expo` preset, and the build workflow runs them before every release.

### Project layout

The app is plain JavaScript with all source files at the repository root.

| Area | Files |
| --- | --- |
| Entry and navigation | `index.js`, `App.js`, `screens.js`, `windows.js` |
| Composer | `compose.js`, `composeContext.js`, `composeToolbar.js`, `composeDestinationCards.js`, `sendProgress.js` |
| Editors | `editors.js`, `embedEditor.js`, `blockEditor.js`, `jsonEditor.js`, `editorControls.js`, `buttonline.js`, `preview.js` |
| Message logic | `messageBuilder.js`, `threadBuilder.js`, `load.js`, `mentions.js`, `suggestions.js`, `attachments.js`, `errors.js`, `linkCheck.js` |
| Discord API | `api.js`, `useGuildCache.js` |
| Storage and state | `useConfigStorage.js`, `useMessageLists.js`, `configHelpers.js`, `defaults.js` |
| Screens and lists | `credentials.js`, `settings.js`, `savedMessages.js`, `sentHistory.js`, `pickers.js`, `dialogs.js`, `list.js` |
| UI and theming | `ui.js`, `theme.js`, `color.js` |
| Updates | `updates.js` |

## Building a release APK

Pushes to `main` trigger the **Build APK** workflow in `.github/workflows/build.yml`. You can also run it manually with **Run workflow**. It:

1. Checks the signing secrets, then runs the tests.
2. Sets the version to `<major>.<minor>.<run number>`, taking major and minor from the `VERSION` file.
3. Generates the native Android project with `expo prebuild` and builds a release APK for `arm64-v8a`.
4. Signs and verifies the APK.
5. Publishes it as a GitHub Release and keeps only the five newest releases.

Pushes that only change Markdown files, `LICENSE`, `.gitignore`, or the workflow itself do not trigger a build.

Signing needs these repository secrets: `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, and `KEY_PASSWORD`. The build fails immediately if any of them is missing.

The `version` fields in `app.json` and `package.json` are overwritten during CI. Change the version by editing `VERSION`.

## Tech stack

Expo SDK 54 · React Native 0.81 · React 19 · React Navigation (native stack) · `expo-secure-store` · AsyncStorage · `expo-image-picker` · `expo-document-picker` · `expo-clipboard` · `expo-file-system`

## License

Released under the [MIT License](./LICENSE).
