# qr-vault

**English** | [Русский](README.ru.md)

A fully local, offline-first password manager for desktop and Android. No accounts, no cloud, no telemetry — your encrypted vault stays on your devices, and phones are paired and synced with QR codes.

| | |
|---|---|
| **Desktop** | Native Tauri v2 window with a Rust backend and React UI |
| **Mobile** | Installable Android PWA with offline support |
| **Storage** | Local only: encrypted `vault.qrv` on desktop, IndexedDB in the browser |
| **Encryption** | Argon2id, XChaCha20-Poly1305, random per-vault DEK |
| **Transfer** | QR-code sync, full-vault QR onboarding, `.qrvs` / `vault.qrv` files |
| **Languages** | English (default) and Russian |
| **Version** | 0.2.0 |

## Why qr-vault

- **Nothing leaves your devices.** No account, no sync server, no analytics, no external requests. The only network traffic is the local HTTPS server you run on your own computer for your phone.
- **Security by default.** The master password is never stored. The vault is always encrypted at rest, and the encryption key is wrapped with Argon2id.
- **Phone setup without cables or cloud.** Install the PWA by scanning a QR code, trust the local CA once, and transfer the vault with another QR.
- **Sync that works offline.** Changes are exchanged as animated QR frames between devices on the same Wi-Fi, with file-based sync as a fallback.
- **No silent data loss.** Conflicting edits are preserved and resolved explicitly; a backup is created automatically before applying incoming changes.
- **Native desktop experience.** A real application window, native save/open dialogs, clipboard integration, single-instance behaviour, and a built-in local server managed by the app itself.
- **Portable by design.** The desktop vault is a single encrypted file you can copy to another machine.

## Features

### Vault and everyday use

- Create, edit, search and delete entries of type **Login**, **Note**, **Card** and **Identity**.
- Tags, filtering by tag, and a trash bin with restore.
- Built-in password generator with configurable length and character sets.
- Password strength indicator and common-password hints.
- Copy password with clipboard auto-clear on desktop.
- Automatic lock after inactivity (configurable) and when the app has been hidden.
- Change master password without re-encrypting the whole vault.
- Export `vault.qrv` and download backups.

### Security and privacy

- **Argon2id** derives the key-encryption key from the master password.
- A random **DEK** (data-encryption key) encrypts the vault with **XChaCha20-Poly1305**.
- The master password is not stored and cannot be recovered.
- Vault files and browser storage contain only ciphertext.
- Strict Content Security Policy with hashed inline scripts, no `unsafe-eval`, no external origins.
- Local CA and TLS leaf certificates generated locally; the CA fingerprint is shown in the app for verification.
- The local server stops when you close the app or close the “To phone” window.

### Sync and device transfer

- **QR sync:** show animated QR frames on one device and scan them with the camera on the other. Repeat in the opposite direction to merge both sides.
- **Delta sync:** after the first full exchange, only changes are sent — typically 1–3 frames instead of dozens.
- **Manual QR mode:** step through frames one by one for large vaults or slower phones.
- **Full vault transfer:** “Vault to a new device” sends the encrypted vault over QR so a new phone gets the same key and can sync normally afterwards.
- **File sync:** save and import `.qrvs` change packages.
- **Full vault file:** import `vault.qrv` with its master password.
- **Conflict resolution:** both versions are kept until you choose the one to keep.

### Desktop app (Tauri + Rust)

- Opens as a native window, not a browser tab.
- Rust stores and atomically writes `vault.qrv` plus `.bak` in the app data directory.
- Embedded Rust server (`axum` + `rustls`) serves the PWA to the phone:
  - HTTPS on port `47813`
  - HTTP bootstrap and certificate download on port `47814`
  - `/install`, `/ca.crt`, `/ca.pem`, `/diag`, `/api/info`
- Server starts automatically with the app. Closing the “To phone” window stops it; reopening brings it back.
- Native save/open dialogs (`rfd`) and Tauri clipboard plugin.
- Single-instance behaviour: launching again focuses the existing window.
- Recovery tool for older IndexedDB vaults: **Settings → Find old-version data (IndexedDB)**.

### Android PWA

- Installable via QR from the desktop app.
- Works offline after the first load.
- Camera-based QR scanning with screen wake lock.
- Manifest, icons, service worker and persistent-storage support.
- Same UI and vault format as the desktop version.

### Localization and UX

- English is the default language; Russian can be selected on the start screen or in Settings.
- The choice is remembered in `localStorage`.
- The phone install and diagnostics pages follow the selected language (`?lang=en|ru`).

## How the pieces fit together

```text
┌──────────────────────────────┐        QR frames / .qrvs       ┌──────────────────────────────┐
│ Desktop (Tauri v2)           │  ◀──────────────────────────▶  │ Android PWA                  │
│  React UI + TypeScript core  │                                │  React UI + TypeScript core  │
│  Rust: vault file, TLS/PWA   │        local Wi-Fi only        │  IndexedDB, service worker   │
│  server, dialogs, clipboard  │                                │  camera QR scanner           │
└──────────────┬───────────────┘                                └──────────────────────────────┘
               │
      vault.qrv (encrypted)  ·  vault.qrv.bak  ·  host/ (local CA, TLS leaf)
```

- The React UI, cryptography, canonical JSON and merge logic are shared by desktop and PWA in TypeScript, so the vault format and conflict handling never diverge.
- Rust owns desktop-only concerns: the vault file, native dialogs, single instance, clipboard and the local HTTPS server.
- The local CA persists in the app data directory; the leaf certificate is reissued on startup.

### Which artifact should I use?

| Artifact | What it is | When to use it |
|---|---|---|
| `vault.qrv` | Full encrypted vault | Backups, moving to a new computer/origin, importing into a separately created vault |
| `.qrvs` | Encrypted sync package for a vault | Syncing devices that already share the same vault key (`keyId`) |
| “Vault to a new device” QR | Full vault transferred over QR | Onboarding a new phone so it joins the existing vault |

> `.qrvs` contains no key material. It cannot restore a vault into a separately created vault — use `vault.qrv` or the “Vault to a new device” QR flow for that.

## Getting started

### Prerequisites

- **Node.js 20+** and npm
- For the desktop build: **Rust** (stable) and the **Tauri v2 system prerequisites** for your platform (on Windows: WebView2 and MSVC build tools)

### Run the desktop app

```bash
npm install
npm run desktop:dev       # native window with Vite hot reload
```

Build a portable executable:

```bash
npm run desktop:build     # -> src-tauri/target/release/qr-vault.exe
npm run desktop:shortcut  # create a desktop shortcut
```

On first launch in the Tauri app, import your existing `vault.qrv` with its master password, or create a new vault. The Tauri app has its own vault location and does not share IndexedDB with browser origins.

### Install on Android

1. Connect the computer and phone to the same Wi-Fi network (disable VPN on the phone if needed).
2. In the desktop app click **📱 To phone**. A QR code, the install URL and the CA fingerprint appear. Choose another network address if the first one is a VPN or virtual adapter.
3. Scan the QR or open `http://<LAN-IP>:47814/install` on the phone.
4. Download `qr-vault-ca.crt` and install it strictly as a **CA certificate** (Android: Settings → Security → Encryption & credentials → Install a certificate → CA certificate). It will not work as a Wi-Fi certificate.
5. Compare the CA fingerprint on the phone with the one shown in the desktop window.
6. Open `https://<LAN-IP>:47813/` and create or import a vault.
7. To transfer the desktop vault: on the computer open **Sync → Vault to a new device**; on the phone open **Sync → Scan** and enter the computer’s master password.
8. In Chrome choose **Add to Home screen**. Turn on airplane mode and verify that the app still opens.

### Browser / headless mode (legacy fallback)

The project still includes the Node-based host for browser-only use:

```bash
npm run build
npm run host       # serves http://localhost:47814 and https://<LAN-IP>:47813
```

On Windows, `start.cmd` builds and starts it, and `stop.cmd` stops it. The portable bundle (`npm run portable`) includes a bundled Node runtime.

Do **not** run the Node host and the Tauri app at the same time — both use ports `47813` and `47814`.

> Browser storage is isolated per origin. `http://localhost:5173` (Vite dev), `http://localhost:47814` (Node host), `https://<LAN-IP>:47813` (phone PWA) and the Tauri app each have their own vault. To move between them, export `vault.qrv` in the old place and import it in the new one. Data is not lost — it lives under a different storage origin.

## Sync workflow

1. **Show:** on device A open **Sync → Show QR** and choose **Changes** (normal sync) or **Vault to a new device** (first transfer). Press **Start**; the display starts paused so you can aim the camera first.
2. **Scan:** on device B open **Sync → Scan**, allow camera access, and point the camera at the QR. Wait for the frames to finish.
3. **Merge:** if device B receives changes, the app merges them. Repeat the process in the opposite direction so both devices have all changes.
4. **Conflicts:** if both sides edited the same item, the conflict screen lets you pick the version to keep. Nothing is discarded silently.
5. **Speed tips:** default is 2 frames/s; choose 1/2/3/5 fps or manual mode if the phone cannot keep up. For very large vaults, use file transfer (`vault.qrv` or `.qrvs`) instead.

## Security notes

- Encryption: Argon2id → KEK, random DEK, XChaCha20-Poly1305 authenticated encryption.
- Master password changes rewrap the DEK; the vault key and sync `keyId` stay the same.
- The vault on disk and in IndexedDB is ciphertext only.
- No external network requests are made by the app or the local server.
- Local server access is limited to the LAN; the shutdown endpoint requires a per-run token and loopback access.
- The local CA private key stays on the computer in the app data directory and is never sent anywhere.
- Losing the master password means losing access to the vault. Keep an exported `vault.qrv` and its password safe.

## Development

```bash
npm run dev          # Vite dev server on http://localhost:5173 (separate storage)
npm run typecheck    # TypeScript type check
npm test             # 50 unit/integration tests
npm run build        # typecheck + single-file production build
npm run desktop:dev  # Tauri development window
npm run desktop:build
npm run host         # legacy Node HTTPS/HTTP host
npm run icons        # regenerate PWA icons
```

Project layout:

```text
src/                 React UI, TypeScript crypto/sync core, storage adapters, i18n
src-tauri/           Tauri v2 Rust shell: vault storage, local HTTPS server, dialogs
public/              PWA manifest, service worker, icons
server/              Node host for browser/PWA mode
docs/                Product spec, ADR, acceptance criteria, reviews, status
tests/               Crypto, merge, sync, storage and QR tests
```

## Documentation

- [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) — product specification
- [`docs/ADR-0001-architecture.md`](docs/ADR-0001-architecture.md) — architecture decisions
- [`docs/ACCEPTANCE_CRITERIA.md`](docs/ACCEPTANCE_CRITERIA.md) — acceptance criteria
- [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) — implementation plan
- [`docs/RUST-MIGRATION.md`](docs/RUST-MIGRATION.md) — Tauri/Rust migration notes
- [`docs/STATUS.md`](docs/STATUS.md) — feature status
- [`docs/SPIKE-001.md`](docs/SPIKE-001.md) — Android device checks

## Known limitations

- The Tauri desktop build targets Windows x64 as the primary platform; macOS/Linux require their Tauri prerequisites.
- Direct LAN pairing without QR/file transfer is not implemented.
- Master-password changes are not pushed automatically to other devices; enter the new password there after changing it.
- iOS is best-effort and outside the acceptance scope.
- A sync package (`.qrvs`) cannot bootstrap a vault that was created separately; use `vault.qrv` or the full-vault QR transfer.
