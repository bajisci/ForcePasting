# ForcePaste (Firefox Extension)

A minimal Firefox extension whose sole purpose is letting you paste text into fields that normally block pasting.

## What It Handles

- Inline `onpaste="return false"` and `element.onpaste` blockers
- `paste` event listeners calling `preventDefault()` (capture or bubble, including inside Shadow DOM and iframes)
- `keydown` / `keypress` blockers targeting `Ctrl+V`, `Cmd+V`, or `Shift+Insert`
- `beforeinput` blockers targeting `insertFromPaste`
- `contextmenu` blockers on standard `<input>` and `<textarea>` fields
- Blocked `contenteditable` fields (while preserving normal rich text editors, code editors, image pasting, and OTP auto-split inputs)

## Ways to Paste

1. **Normal paste** (`Ctrl+V`, `Cmd+V`, `Shift+Insert`, or right-click → Paste) — works automatically once installed.
2. **Right-click → Force Paste** — directly inserts clipboard text into the right-clicked field.
3. **Keyboard shortcut (`Alt+Shift+V`)** — directly inserts clipboard text into the focused field (customizable in `about:addons` → gear icon → *Manage Extension Shortcuts*).
4. **Toolbar popup** — pause globally, disable on a specific website, or click **Force Paste into Focused Field**.

## How to Load in Firefox

### Quick Load (Temporary)
1. Open Firefox and go to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json` in this folder.
3. Click the **ForcePaste** toolbar icon: if Firefox asks for website access (common with MV3 temporary add-ons), click **Grant Website Access** (or enable **Access your data for all websites** under `about:addons` → ForcePaste → **Permissions**).
4. Reload any already-open tab so the `document_start` script attaches.
5. Open `test.html` in Firefox (either directly or via a local server like `npx serve` / `python -m http.server`) and test pasting into every field.

### Permanent Install
Regular Firefox requires extensions to be signed by Mozilla (`addons.mozilla.org` supports free **Unlisted / Self-distributed** signing):
1. Zip the extension files (`manifest.json`, `background.js`, `unblock.js`, `content.js`, `popup.html`, `popup.css`, `popup.js`, `icons/`).
2. Upload the `.zip` as an unlisted add-on at https://addons.mozilla.org/developers/ to get a signed `.xpi`, then drag the `.xpi` into Firefox.
3. *(Alternatively, on Firefox Developer Edition or Nightly, you can set `xpinstall.signatures.required` to `false` in `about:config` and install the `.zip` directly.)*
