**[Download nook.exe for Windows x64](https://github.com/Aaraghya/nook/releases/download/v0.5.0/nook.exe)** and run it to install Nook. The installer includes the offline WebView2 runtime. No ZIP extraction or separate downloads are needed.

## What's new in v0.5.0

**If you're on v0.4.0 or earlier, install v0.5.0 manually once.** Those versions can’t check for updates. Starting with v0.5.0, Nook can install future releases from GitHub without an app store.

Nook checks at startup. You can also use the down-arrow button in the title bar. When an update appears, choose **Later** to keep working. Choose **Install & restart** when you're ready. Nook shows download progress, checks the installer signature and version, and restarts after installation. If verification fails, the installer won’t run.

## Features

- **ClipStack** — clipboard history with search, pinning, and one-click copy-back
- **Calendar** — persistent entries with natural-language parsing and a 10-entry limit
- **Now Playing** — media controls
- **Ctrl + Shift + N** — summon or hide Nook
- **Local SQLite storage** — your data stays on your machine

## Other Windows x64 downloads

- `Nook_0.5.0_x64-setup.exe` — smaller installer that downloads WebView2 if needed.
- `Nook_0.5.0_x64_en-US.msi` — Windows Installer package for managed installations. It may need internet access to install WebView2.
- `Nook_0.5.0_x64-portable.zip` — extract the ZIP and run Nook on a PC with WebView2. To keep using a portable copy, download a new ZIP for each release. The in-app install option installs Nook on your PC.

The updater reads `latest.json` and uses the signatures in the `.sig` files. You can ignore these files for a manual install. Windows may still show a SmartScreen warning because the installer has no Windows publisher certificate.
