# Discord Desk

A lightweight, mobile-first Discord message studio for Android — built for personal servers.

**Android APK • Expo SDK 54 • React Native 0.81 • v1.2.0 • MIT License**

Send, preview, split, and edit **Plain Text**, **Rich Embeds**, and **Components V2** messages directly from your phone using either a **Discord Bot Token** or **Webhooks**, with direct photo/file uploads, saved drafts & templates, and granular mention controls.

---

## Key Features

- **Organized 3-Tier Navigation:** Collapsible home menu for **Plain Text**, **Embed**, and **Components V2** (each with **New**, **Drafts**, **Templates**, and **Recent Sent & Edit**) plus **Config / Settings**.
- **Dedicated Composer Windows:** Clean, empty message composers by default with inline Discord-style character meters, auto-scaling text boxes, and an **Add +** menu for optional sections (**Thread**, **Profile**, **Attachments**, **Mention Options**, **Auto-Split**, and **Message Flags**).
- **Direct Phone Uploads:** Multi-select photos, videos, and files (up to 10 attachments) with optional ~80% photo compression, `SPOILER_` toggle, alt-text descriptions, and one-tap `attachment://` placement into Embeds & V2 Galleries.
- **Smart Auto-Split:** Automatically splits long Plain, Embed, and Components V2 drafts at Discord's exact limits while preserving fenced code blocks.
- **Live Discord Preview:** Dark-mode Discord preview featuring webhook headers, Markdown, tappable spoilers, live `<t:...>` timestamps, multi-image embed grids, and split-part cards.
- **Dedicated Tool Windows:** Full-screen **Format & Mentions**, **JSON Editor** (with Word Wrap & Prettify), **Accent Color Picker**, and **App Backup & Restore** (excluding secrets by default).

---

## Building the Android APK with GitHub Actions

1. Upload all updated files to your GitHub repository (remove the legacy `modals.js` file if upgrading from v1.1).
2. Open the **Actions** tab on GitHub, select **Build APK**, and click **Run workflow**.
3. The workflow reads `VERSION` (`1.2`) and builds a signed release APK (`v1.2.<run_number>`).
