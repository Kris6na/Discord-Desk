# Discord Desk

A lightweight, mobile-first Discord message studio for Android — built for personal servers.

**Android APK • Expo SDK 54 • React Native 0.81 • v1.3.0 • MIT License**

Send, preview, split, and edit **Plain Text**, **Rich Embeds**, and **Components V2** messages directly from your phone using either a **Discord Bot Token** or **Webhooks**, with inline `@` and `#` mention autocomplete, direct photo/file uploads, and saved messages.

---

## Key Features

- **Clean 4-Item Home Menu:** **New Message**, **Edit Message**, **Saved Messages**, and **Configure**.
- **Focused Composer:** Sticky title bar + **Normal | JSON | Preview** mode toggle, searchable **Channel** dropdown + **Refresh**, auto-collapsing **+** drawer for optional **Thread** and **Webhook** targets, auto-scaling text panel with inline `@` / `#` mention suggestions, 2×2 configuration grid (**Attachments**, **Mentions**, **Split** up to 100,000 chars, **Flags**), dedicated full-screen **Embed / Components V2** editor, and sticky **Save** & **Send** footer.
- **Direct Phone Uploads:** Multi-select photos, videos, and files (up to 10 attachments) with configurable photo compression and `SPOILER_` toggle.
- **Live Discord Preview:** Dark-mode Discord preview featuring webhook headers, Markdown, tappable spoilers, live `<t:...>` timestamps, multi-image embed grids, and split-part cards.

---

## Building the Android APK with GitHub Actions

1. Upload the updated files from this selective update ZIP to your GitHub repository (delete `boxes.js` and `modals.js` if still present).
2. Open the **Actions** tab on GitHub, select **Build APK**, and click **Run workflow**.
3. The workflow reads `VERSION` (`1.3`) and builds a signed release APK (`v1.3.<run_number>`).
