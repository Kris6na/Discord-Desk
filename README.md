<p align="center">
  <img src="./assets/icon.png" alt="Discord Desk Icon" width="96" />
</p>

<h1 align="center">Discord Desk</h1>

<p align="center">
  A dark-themed mobile studio for composing, previewing, and sending Discord messages via bots or webhooks.
</p>

---

## Features

- **Flexible Message Modes**
  - **Plain Text:** Standard Discord messages with markdown support.
  - **Rich Embeds:** Build multi-embed messages with author headers, custom preset/HSL colors, inline fields, up to 4 grouped images, thumbnails, footers, and timestamps.
  - **Components V2:** Compose modern layouts using accented containers (with optional spoilers), text blocks with thumbnail or link-button side accessories, image galleries with individual image rows (**+ Add Image**), clickable link button rows with inline URL and emoji controls, and separators.
- **Visual Editor, Live Preview & Direct JSON**
  - Switch seamlessly between **Editor**, **JSON**, and **Preview** tabs.
  - Includes undo/redo, JSON validation, export/share, and direct import from Discord or Discohook JSON.
- **Attachments & Smart Delivery**
  - Attach up to 10 photos or files (with optional photo compression, clipboard image paste, spoiler toggles, and one-tap `attachment://` insertion).
  - Control allowed mentions, silent delivery, and link-preview suppression from the composer toolbar (configurable via **Toolbar Options** in **Settings**).
  - **Auto-Split** automatically breaks long text, embeds, or Components V2 layouts into sequential messages while preserving code blocks.
- **Bots, Webhooks & Threads**
  - Manage multiple **Discord Bots** and **Webhooks** in **Credentials**, with default sender toggles, **Edit / Done** removal mode, per-bot **Add Server** lists, default server selection, and one-tap **Sync** for channels, active threads, roles, emojis, and members.
  - Send through saved **Webhooks** with auto-filled channels, custom username/avatar overrides, and new forum post creation.
- **Templates & Sent Message Management**
  - Save reusable drafts locally in **Saved Messages**.
  - Reload or delete recently sent messages directly on Discord from **Sent Messages**.

## Getting Started

1. Download and install the latest Android APK from the **Releases** section of this repository.
2. Open **Credentials**, tap **+ Add** under **Bots** or **Webhooks**, and save your **Discord Bot Token** or **Webhook URL**.
3. If using a bot, tap **Add Server** inside the bot's card to link a server, optionally mark it as **Default**, and tap **Sync** to load its channels, threads, roles, emojis, and members.
4. Open **New Message**, select your sender and destination, build your message, check **Preview**, and tap **Send**.

## Privacy & Security

- Your Discord bot tokens and webhook URLs are stored locally on your device using encrypted storage (`expo-secure-store`).
- Discord Desk communicates directly with Discord's API—and checks **GitHub Releases** (`Kris6na/Discord-Desk`) for optional app updates—with no third-party backend or external server.

## License

Released under the [MIT License](./LICENSE).
