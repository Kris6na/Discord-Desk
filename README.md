<div align="center">

# 💬 Discord Desk

**A lightweight, mobile-first Discord message studio for Android — inspired by Discohook, built for personal servers.**

`Android APK` • `Expo SDK 54` • `React Native 0.81` • `v1.1.0` • `MIT License`

Send, preview, split, and edit **Plain Text**, **Rich Embeds**, and **Components V2** messages straight from your phone using either a **Discord Bot Token** or **Webhooks** — with direct photo/file uploads, saved templates, and optional **Gemini AI Rewrite**.

</div>

---

## ✨ Key Features

| Category | What's Included |
| :--- | :--- |
| **🔌 Flexible Sending** | Send via **Bot Token** (Discord API v10) or **Multiple Saved Webhooks** with custom display name & avatar overrides, plus built-in **Test** buttons for tokens, webhooks, and Gemini keys. |
| **🎨 Three Message Modes** | **Plain Text**, **Rich Embeds** (author, title, color picker, up to 25 fields, 4 grouped images, thumbnails, footers, timestamps), and **Components V2** (containers, text blocks with accessories, galleries, link buttons, separators). |
| **📎 Direct Phone Uploads** | Multi-select photos, videos, and files (up to 10 attachments) with optional **~80% photo compression**, `SPOILER_` toggle, alt-text descriptions, and one-tap `attachment://` placement into Embeds & V2 Galleries. |
| **✂️ Smart Auto-Split** | Automatically splits long Plain, Embed, and Components V2 drafts at Discord's exact limits—preserving fenced ```` ``` ```` code blocks, configurable break points (paragraph / line / sentence), part labels, max parts, and rate-limit send pacing. |
| **👁️ Live Discord Preview** | Dark-mode Discord preview featuring custom webhook headers (`APP` badge + avatar), Markdown, tappable spoilers, live `<t:...>` timestamp styles (`R`, `t`, `T`, `d`, `D`, `f`, `F`), animated button emojis, multi-image embed grids, and split-part cards. |
| **✨ Format & Mention Helper** | Cursor-aware insertion & selection wrapping for `@everyone`, `@here`, user/role/channel mentions, searchable server custom emojis, dynamic timestamps, and Markdown styles. |
| **🤖 Gemini AI Rewrite** | Optional AI rewrite inside Plain mode with 7 presets + custom prompts, editable preview, primary + 1-model fallback, **Fetch live models**, and custom model ID support. |
| **🕒 Edit & Recover Fast** | **Recent Sent History** (last 15 posts) for 1-tap editing, message-link loader with automatic webhook thread detection, **Saved Templates**, **1-tap Undo** after replacements, and **Discohook JSON Import/Export** with native Android Share. |
| **⚙️ Organized Settings** | Six collapsible sections for defaults, webhooks, safety toggles, auto-split preferences, Gemini AI, and full **Backup & Restore** (excluding secrets by default). |

---

## 🏗️ Building the Android APK with GitHub Actions

No local Android Studio or coding environment is required—GitHub builds and signs the APK automatically.

### 1. Upload the project to GitHub
Create a new repository on GitHub (private recommended) and upload all files from this project, keeping the `.github/workflows/build.yml` folder path intact.

### 2. Add your Android signing secrets
In your GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret** and add these four secrets:

| Secret Name | Description |
| :--- | :--- |
| `KEYSTORE_BASE64` | Base64-encoded contents of your Android `.keystore` / `.jks` signing file |
| `KEYSTORE_PASSWORD` | Password for your keystore |
| `KEY_ALIAS` | Alias name of the signing key inside the keystore |
| `KEY_PASSWORD` | Password for that key alias |

### 3. Run the build & install
1. Push to the `main` branch—or open the **Actions** tab, choose **Build APK**, and click **Run workflow**.
2. Wait for the workflow to finish (npm and Gradle caches speed up repeat builds, and `apksigner verify` validates every APK signature).
3. Download the **`discord-desk-apk`** artifact from the completed run, unzip it on your Android phone, and install `app-release.apk`.

---

## 📱 Quick Start Inside the App

1. Open **Settings** on the home screen.
2. Paste your **Discord Bot Token** (and/or add one or more **Webhook URLs**) and tap **Test** to verify.
3. *(Optional)* Add a **Google Gemini API Key** in Section 5 if you want to use **✨ AI Rewrite**.
4. Tap **Save settings**, then open **New message** to start composing, previewing, and sending.

---

## 📂 Project Structure

```text
discord-desk/
├── .github/
│   └── workflows/
│       └── build.yml      # Automated GitHub Actions Android APK build & verification
├── App.js                 # Navigation shell, encrypted SecureStore + AsyncStorage config, back guard
├── index.js               # Expo root component entry point
├── api.js                 # Discord API v10, multipart uploads, auto-splitter, validator & Gemini API
├── screens.js             # Compose & Settings screens, channel picker, sent history & upload controls
├── modals.js              # AI Rewrite, Format & Mentions, Templates, JSON & Backup modals
├── editors.js             # Rich Embeds & Components V2 form builders
├── preview.js             # Live Discord dark-mode message, Markdown & multi-part preview
├── load.js                # Converts Discord API payloads & Discohook JSON into editor state
├── list.js                # Reorderable, collapsible, deep-cloning card lists
├── color.js               # Discord swatches, 50-shade grid & custom hex color picker
├── ui.js                  # Shared dark theme palette & UI primitives
├── app.json               # Expo app configuration & Android permissions (v1.1.0 / versionCode 2)
├── package.json           # Project dependencies (Expo SDK 54 / React Native 0.81)
├── README.md              # Project overview & GitHub build instructions
└── LICENSE                # MIT License
```

---

## 🔒 Privacy & Security

* **Direct API Connections Only:** Discord Desk has no third-party backend—requests go straight from your phone to Discord (`discord.com/api/v10`) and, if configured, Google's Gemini API (`generativelanguage.googleapis.com`).
* **Encrypted Credential Storage:** Your Bot Token and Gemini API Key are stored in Android's encrypted `expo-secure-store`, and `allowBackup` is disabled in `app.json`.
* **Safe-by-Default Backups:** Exporting an app backup strips your Bot Token, Gemini Key, and Webhook URLs unless you explicitly enable **"Include secrets"**.

---

## 📄 License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

> *Discord Desk is an independent personal utility and is not affiliated with, endorsed by, or connected to Discord Inc. or Discohook.*
