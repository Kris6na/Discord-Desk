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
  - **Components V2:** Compose modern layouts using accented containers (with optional spoilers), text blocks with thumbnail or link-button side accessories, image galleries, clickable link button rows with inline URL and emoji controls, and separators.
- **Visual Editor, Live Preview & Direct JSON**
  - Switch seamlessly between the visual form editor, an approximate **Discord Preview**, and a **JSON Payload** editor.
  - Includes undo/redo, JSON validation, export/share, and direct import from Discord or Discohook JSON.
- **Attachments & Smart Delivery**
  - Attach up to 10 photos or files (with optional photo compression and one-tap `attachment://` insertion).
  - Control allowed mentions, silent delivery, and link-preview suppression.
  - **Auto-Split** automatically breaks long text, embeds, or Components V2 layouts into sequential messages while preserving code blocks.
- **Bots, Webhooks & Threads**
  - Send through a **Discord Bot** with one-tap server cache syncing for channels, active threads, roles, emojis, and members.
  - Send through saved **Webhooks** with auto-filled channels, custom username/avatar overrides, and new forum post creation.
- **Templates & Message Editing**
  - Save reusable drafts locally in **Saved Messages**.
  - Reload recently sent messages to update them directly on Discord via **Edit Message**.

## Getting Started

1. Download and install the latest Android APK from the **Releases** section of this repository.
2. Open **Configure** and add either a **Discord Bot Token** or a **Webhook URL**.
3. If using a bot, tap **Refresh Server Cache** to load your server's channels, threads, roles, emojis, and members.
4. Open **Compose**, build your message, check the **Preview**, and tap **Send**.

## Privacy & Security

- Your bot token is stored locally on your device using encrypted storage (`expo-secure-store`).
- Discord Desk communicates directly with Discord's API—no third-party backend or external server is used.

## License

Released under the [MIT License](./LICENSE).
