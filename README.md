# Discord Desk (v1.4.1)

Mobile Discord bot and webhook message composer built with Expo and React Native.

## v1.4.1 Patch
- **Startup Crash Fix (`preview.js`, `color.js`, `ui.js`):** Fixed an undefined `fonts` import in `preview.js` and `color.js` so both modules import and use `FONT` from `ui.js`, and added a `fonts` compatibility export in `ui.js` to prevent launch crashes.

## v1.4.0 Highlights
- **Symmetrical Layout & Uniform Button Heights:** Full-width Channel and `+ Thread / Webhook` buttons, 50/50 `Save` & `Send` footer buttons, and a uniform 2×3 configuration grid (`Attachments x/10`, `Mentions On/Off`, `Split On/Off`, `Flags On/Off`, `Embed`, `Components`).
- **Mutual Exclusion & Dedicated Layout Windows:** Enabling `Embed` grays out `Components` (and vice versa). Once enabled, tapping the tile opens its dedicated editor window, which includes a top-bar `Disable` button to clear data and turn off that mode.
- **Auto-Collapsing Option Cards:** Tapping outside any expanded option panel automatically collapses it unless it is actively in use.
- **Webhook Auto-Channel Fill & Send Guard:** Selecting a saved webhook automatically fills its target channel name; `Send` stays disabled until a channel or webhook is selected.
- **Direct JSON Editor:** Includes `Undo` and `Redo` icon buttons above the editor and a symmetrical `Import`, `Export`, `Apply`, and `Cancel` button row below it.
- **One-Tap Server Cache Refresh in Configure:** Removes redundant default channel/sending mode controls in favor of a single `Refresh Server Cache` button.
