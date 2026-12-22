<div align="center">

# Secure Vault

**An offline, locally encrypted password manager for Windows.**

Argon2id + XChaCha20-Poly1305 · Electron + React + TypeScript · single portable executable

![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-1C1A17?style=flat-square)
[![Electron](https://img.shields.io/badge/Electron-45-1C1A17?style=flat-square)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-1C1A17?style=flat-square)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-1C1A17?style=flat-square)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/license-MIT-8C2F1F?style=flat-square)](#license)

</div>

Secure Vault keeps your logins in a single encrypted file on your own computer. There is no
network code in the app, no accounts, no telemetry, no cloud, and no auto-update — every font,
icon, and script is bundled, and the app cancels all outbound requests at the Electron session
level.

It combines audited pure-JS cryptography with a careful Electron hardening setup (sandboxed
renderer, strict CSP, Electron fuses, main-process policy enforcement) and an editorial
interface designed to be pleasant to use every day.

## Screenshots

| Paper (light) | Ink (dark) |
| --- | --- |
| ![Vault view in the Paper theme](docs/screenshots/vault-light.png) | ![Vault view in the Ink dark theme](docs/screenshots/vault-dark.png) |
| **Entry editor** | **Password generator** |
| ![Entry editor with strength meter](docs/screenshots/editor.png) | ![Password generator](docs/screenshots/generator.png) |
| **Password health** | **Command palette** |
| ![Password health report](docs/screenshots/health.png) | ![Command palette](docs/screenshots/command-palette.png) |

## Highlights

- **Offline by construction** — zero network code; every HTTP(S)/WS request is cancelled in the
  main process; the production CSP sets `connect-src 'none'`.
- **Strong encryption** — Argon2id (64 MiB, t=3, p=1, 16-byte random salt) derives the key;
  XChaCha20-Poly1305 with a fresh 24-byte nonce encrypts every save.
- **Hardened Electron** — sandboxed renderer, context isolation, no Node integration, a narrow
  preload IPC bridge, all permissions denied, navigation and new windows blocked, DevTools off
  in packaged builds, and fuses that disable `RunAsNode`, Node CLI inspect arguments, and
  `NODE_OPTIONS`, while requiring ASAR-only loading with embedded integrity validation.
- **Password generator** — random passwords (20 characters by default, guaranteed one character
  from every selected set, rejection-sampled uniform output) and passphrases from the full EFF
  large wordlist (7776 words, 12.9 bits/word, 6 words by default ≈ 77.5 bits) with a true entropy
  readout.
- **Password health report** — disjoint weak / reused / over-a-year-old categories plus entries
  with no password saved; an entry counts as healthy only when it has a strong, unique, recent
  password.
- **Thoughtful UX** — command palette, keyboard shortcuts, unsaved-changes confirmation, a
  fixed-width password mask (dots never reveal length), reveal auto-hide (15 s, window blur, tab
  hide, or entry switch), and a renderer error boundary with a reload action.
- **Clipboard hygiene** — sensitive copies auto-clear after a configured timeout and are cleared
  immediately on lock, window close, and quit. Sensitive copies also carry Windows
  clipboard-history exclusion formats.
- **Auto-lock and recovery** — idle lock (default 5 minutes; mouse, pointer, wheel, scroll, and
  key activity count), lock when Windows locks or suspends, manual lock, encrypted backup
  export/import, and restore-from-backup on the lock screen.
- **Portable** — one `SecureVault.exe`; the encrypted vault lives beside it.

## Getting started

### Use the portable app

1. Download `SecureVault.exe` from the [latest release](../../releases/latest) (or
   [build it yourself](#build-from-source)).
2. Put the executable in a folder you control and run it. Nothing is installed.
3. Create a master password and confirm it. The strength meter guides you and the same policy
   is enforced by the main process: at least 8 characters, at most 1024, zxcvbn score ≥ 2.
4. Your vault is created as `securevault.pmv` next to `SecureVault.exe`.

> **Keep a backup of `securevault.pmv`.** There is no recovery if you forget the master
> password. Back up the encrypted file (and, if you want the previous version, the `.bak`
> file). The `.bak` file can be restored from the lock screen.

The executable is not code-signed, so Windows SmartScreen may show a warning on first launch
("More info" → "Run anyway"). If you prefer, build it from source with the commands below.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` | Command palette (search entries and run actions) |
| `Ctrl+N` | New entry |
| `Ctrl+F` | Focus the entry filter |
| `Ctrl+E` | Edit the selected entry |
| `Ctrl+Shift+C` | Copy the selected entry's password |
| `Ctrl+B` | Copy the selected entry's username |
| `Ctrl+G` | Open the password generator |
| `Ctrl+,` | Open settings |
| `Ctrl+L` | Lock the vault |
| `↑` / `↓` | Move through the entry list |
| `Esc` | Close a modal/editor (asks first if there are unsaved changes) or clear the filter |

The command palette (`Ctrl+K`) searches entries and offers actions: New entry, Open generator,
Password health, Favorites, All items, Export encrypted backup, Settings, and Lock vault. Use
`↑`/`↓` to choose, `Enter` to run, `Esc` to close.

## Security design

| Layer | Implementation |
| --- | --- |
| Key derivation | Argon2id, 64 MiB memory, t=3, p=1, 16-byte random salt (`@noble/hashes`) |
| Encryption | XChaCha20-Poly1305, fresh 24-byte random nonce on every save (`@noble/ciphers`) |
| AAD | `secure-vault:v1`; changing the salt, nonce, or KDF parameters fails key derivation or authentication |
| Vault file | JSON envelope: version, KDF params, salt, nonce, base64 ciphertext |
| KDF input bounds | `m` 8192–262,144 KiB, `t` 1–10, `p` 1–4 (integers), validated **before** key derivation so crafted or imported files cannot cause a KDF denial of service |
| Error classification | Wrong password or tampered ciphertext → `WrongPasswordError`; authenticated non-JSON plaintext and malformed envelopes → `VaultFormatError` |
| Master password policy | 8–1024 characters and zxcvbn score ≥ 2, defined once in `src/lib/strength.ts` and enforced in the main process on create and change — bypassing the UI does not bypass the policy |
| Password change | Requires the current password, re-encrypts under a fresh salt/key, writes without keeping the old-key `.bak`, and zeroes the previous session key |
| Wrong-password throttle | 250 ms delay doubling to an 8 s cap, persisted across restarts, shared by unlock, change-password, and import; reset on success |
| File writes | Temp file + atomic rename; the previous version is kept as `.bak` on normal saves and removed on create, password change, and import |
| Concurrency & locking | All vault mutations and file writes are serialized in the main process; async work aborts if a lock occurred while it was pending; single-instance lock prevents two windows writing the vault |
| Memory | The master password is never stored; derived keys are zeroed on lock, re-unlock, password change, and failed attempts |

Offline and process hardening:

- `session.webRequest.onBeforeRequest` cancels every request except local `file:` assets and,
  in development only, the exact Vite dev server origin (`URL.origin` comparison).
- The production build injects a strict CSP (`default-src 'self'; connect-src 'none'`, no inline
  scripts); fonts and icons are bundled, not fetched.
- The renderer runs sandboxed with `contextIsolation: true`, `nodeIntegration: false`,
  `webSecurity: true`, and `spellcheck: false`; the preload script exposes a narrow
  `window.vaultApi` bridge only.
- Navigation, new windows, and webview attachment are denied. DevTools and the application menu
  are disabled in packaged builds.
- All permission requests and permission checks are denied.
- The vault locks when Windows fires `lock-screen` or `suspend`, and the pending sensitive
  clipboard is cleared on lock, window close, and quit.
- Import paths come only from a main-process native dialog; the renderer sends only the backup
  password, and import requires an unlocked vault.
- Electron fuses applied to the packaged executable: `runAsNode: false`,
  `enableNodeCliInspectArguments: false`, `enableNodeOptionsEnvironmentVariable: false`,
  `onlyLoadAppFromAsar: true`, `enableEmbeddedAsarIntegrityValidation: true`.

### Honest limitations

- **Offline guessing is up to the attacker.** The wrong-password delay and persisted counter
  slow down attempts in this app, but anyone who copies `securevault.pmv` can guess offline.
  Master password strength is the real defense — use a long passphrase.
- **Clipboard history is controlled by Windows.** Auto-clear only clears the clipboard if it
  still holds the exact copied secret (checked with a SHA-256 digest; no plaintext copy is
  retained), and a newer copy supersedes the timer. Sensitive copies are written atomically
  with the Windows exclusion formats (`ExcludeClipboardContentFromMonitorProcessing`,
  `CanIncludeInClipboardHistory=0`, `CanUploadToCloudClipboard=0`), and the e2e suite checks
  they are present. However, `clipboard.clear()` does not purge entries already saved to
  Clipboard History (Win+V) or Cloud Clipboard, and whether those features honor the flags is
  up to Windows. Disable or clear Clipboard History if that matters to you.
- **No password recovery.** If you forget the master password, the vault stays sealed. A `.bak`
  restore only helps if you remember the password that was active for that earlier version;
  after a password change the old-key backup is intentionally deleted.
- **The throttle counter is best-effort metadata** stored beside the vault; deleting it resets
  only this app's delay.
- **Memory zeroing is best-effort.** JavaScript cannot guarantee erasing every copy of a secret
  from memory; the app zeroes the derived key buffers it owns and keeps plaintext only in the
  main process while unlocked.
- **Not code-signed.** Windows SmartScreen may warn on first launch.
- **Windows target.** The app is designed and tested for Windows 10/11. The stack is Electron
  and may be adaptable, but macOS/Linux are untested and the clipboard-history formats are
  Windows-specific.

## How the vault works

| Where | Vault location |
| --- | --- |
| Packaged app | `securevault.pmv` next to `SecureVault.exe` (portable mode) |
| Development | `./vault-data/securevault.pmv` |
| Override | Set the `SECURE_VAULT_DIR` environment variable |

Files beside the vault:

| File | Purpose |
| --- | --- |
| `securevault.pmv` | Current encrypted vault |
| `securevault.pmv.bak` | Previous vault version kept on normal saves; removed on create, password change, and import; restorable from the lock screen when it parses as a valid vault |
| `securevault.pmv.throttle` | Persisted wrong-password counter (best effort); removed after a successful unlock, create, password change, or import |

Runtime data must never be shipped inside `release/`. `npm run dist` removes stray vault files
from `release/` and `release/win-unpacked/` before and after packaging, and `.gitignore` excludes
`release/`, `vault-data/`, `*.pmv`, `*.pmv.bak`, and `*.pmv.throttle`.

## FAQ

**Is any of my data sent over the network?**
No. The app contains no network code, blocks all requests at the session level, and ships a CSP
with `connect-src 'none'`. There is no telemetry, crash reporting, account system, or update
check.

**Can I sync the vault with OneDrive, Dropbox, or similar?**
The app has no cloud integration. `securevault.pmv` is encrypted at rest, so copying it manually
is possible, but the recommended approach is **Settings → Export encrypted backup** and moving
that file yourself. Avoid syncing the file while it is being written.

**Where is my data stored?**
In `securevault.pmv` next to the executable (or `./vault-data/` in development). Nothing is
written to the registry or AppData by the app itself.

**I forgot my master password. Can it be recovered?**
No. There is no backdoor, recovery key, or escrow — that is the point. Restore a `.bak` only if
you remember the password that was active for that earlier vault version.

**Why does Windows warn me when I first run it?**
The portable executable is not code-signed. Choose "More info" → "Run anyway", or build it
locally from source.

**Does it have a browser extension or mobile app?**
No. Secure Vault is a standalone Windows desktop app.

## Build from source

**Prerequisites:** Windows 10/11, Node.js 20 or newer (developed on Node 24), and npm.

```bash
git clone https://github.com/johanbhalsod/Secure-Vault.git
cd Secure-Vault
npm ci
npm run dev
```

While `npm run dev` is running, Vite serves the renderer on `127.0.0.1:5173` and Electron loads
it directly.

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server + Electron main/preload watch build |
| `npm run typecheck` | TypeScript checks for the renderer and Electron code |
| `npm test` | Vitest unit tests: crypto, KDF bounds, store, operations, throttle, auto-lock, clipboard guard, password policy, generator, health report (41 tests) |
| `npm run build` | Production renderer bundle (`dist/`) and main/preload bundles (`dist-electron/main.cjs`, `preload.cjs`) |
| `npm run e2e` | Playwright-driven Electron end-to-end test (run `npm run build` first; ~60 assertions) |
| `npm run dist` | Portable `release/SecureVault.exe` via electron-builder; cleans stray runtime data from `release/` |
| `npm run e2e:packaged` | Verifies the packaged app: fuses, CSP, bundled fonts, blocked network, vault created next to the exe (run `npm run dist` first) |
| `npm run icon` | Regenerates `build/icon.ico` and `build/icon.png` from `build/icon.svg` |

Notes:

- `npm run e2e` writes screenshots to the folder named by the `E2E_SHOTS` environment variable,
  or a temp folder otherwise. The screenshots in this README come from that run.
- `npm run e2e:packaged` copies `release/win-unpacked` to a temp folder, reads the fuses with
  `@electron/fuses`, then drives the fused executable through Chromium's remote debugging
  endpoint. Playwright's `_electron.launch` cannot attach to the packaged app because
  `--inspect` is intentionally disabled by the fuse configuration.
- `npm audit` reports 0 vulnerabilities; development-only packaging dependencies are constrained
  with `overrides` in `package.json` and are not shipped in the app bundle.

## Project structure

```text
build/
  icon.svg               brand mark (oxblood seal + keyhole)
  icon.ico / icon.png    generated by scripts/make-icon.mjs
docs/
  screenshots/           README screenshots (captured by the e2e suite)
electron/
  main.ts                window chrome, IPC handlers, serialized vault operations,
                         auto-lock, network lockdown; fuses live in package.json
  clipboard.ts           sensitive clipboard timer/clear guard (digest-checked)
  preload.ts             contextBridge API (window.vaultApi)
  vault/
    crypto.ts            Argon2id + XChaCha20-Poly1305 vault format, KDF bounds
    store.ts             atomic file store, presets, .bak/.throttle, normalization
    operations.ts        password re-encryption and backup import
    autolock.ts          idle-lock scheduler
    throttle.ts          wrong-password delay curve
    __tests__/           vitest tests (vault, runtime helpers)
src/
  App.tsx                phase state machine (setup / locked / unlocked), activity, restore
  main.tsx               React root + error boundary
  components/            TitleBar, AuthScreen, VaultView, CommandPalette, EntryDetail,
                         EntryEditor, Generator, HealthView, SettingsModal, Modal,
                         Icons, Logo, StrengthMeter
  lib/                   pwgen, strength (zxcvbn), health, errors, EFF wordlist
  lib/__tests__/         vitest tests (policy, generator, health)
  styles.css             design tokens + Paper / Ink themes
scripts/
  build-electron.mjs     esbuild bundling for main/preload (.cjs output)
  clean-release-data.mjs strips stray vault runtime data from release/
  make-icon.mjs          SVG -> multi-size ICO/PNG
  e2e.mjs                Playwright-driven Electron test (dev build)
  e2e-packaged.mjs       packaged-build verification (fuses, CSP, offline, persistence)
```

## Design — "Editorial Vault"

- **Themes:** Paper (light) and Ink (dark), following the OS automatically. A small token system
  in `src/styles.css` defines surfaces, ink, hairlines, and one oxblood accent; no gradients or
  glows.
- **Type:** Fraunces (variable serif for titles and numerals), Instrument Sans (UI text), and
  IBM Plex Mono (passwords, paths, tags) — all bundled offline via `@fontsource`.
- **Icons:** `lucide-react` with a single stroke weight. The app icon is an oxblood wax seal with
  a keyhole, drawn in `build/icon.svg` and compiled to `build/icon.ico` by `npm run icon`.
- **Window chrome:** a custom 40 px title bar with the wordmark and a Lock action; native Windows
  controls are drawn by Electron's `titleBarOverlay` and recolored live when the OS theme changes.
- **Layout:** top toolbar (All Items · Favorites · Health, filter, generator, settings, New
  Entry), a letter-indexed list pane, and a de-carded detail view laid out as a definition list
  with ghosted copy/reveal controls.

## License

MIT © Johan. The license is declared in [`package.json`](package.json).
