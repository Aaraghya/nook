**[Download nook.exe for Windows x64](https://github.com/Aaraghya/nook/releases/download/v0.4.0/nook.exe)** and run it to install Nook. This one file includes `WebView2Loader.dll` and the offline Microsoft WebView2 Runtime installer. No ZIP extraction or separate downloads are needed.

## What's new in v0.4.0

Calendar now understands times without a colon. Type `Lunch tomorrow at 1230pm` and Nook schedules lunch for **12:30 PM tomorrow**, just like `Lunch tomorrow at 12:30pm`.

You can also enter `930am`, `1230 PM`, or a range like `930am-1045am`. Whole hours such as `9am` and `6pm` still work. A number on its own, like `1230` in a street address, stays in the text.

## Features

- **ClipStack** — clipboard history with search, pinning, and one-click copy-back
- **Calendar** — persistent entries with natural-language parsing and a 10-entry limit
- **Now Playing** — media controls
- **Ctrl + Shift + N** — summon or hide Nook
- **Local SQLite storage** — your data stays on your machine

## Other Windows x64 downloads

- `Nook_0.4.0_x64-setup.exe` — smaller installer that downloads WebView2 if needed.
- `Nook_0.4.0_x64_en-US.msi` — Windows Installer package for managed installations. It may need internet access to install WebView2.
- `Nook_0.4.0_x64-portable.zip` — portable copy for PCs with WebView2 already installed. Extract both files together and run the enclosed `nook.exe`.
