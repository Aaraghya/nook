nook v0.3.1 improves **Calendar** date parsing. Type `date on the 29th` to schedule the next 29th. If today is the 29th or later, Nook looks ahead to the next month with a 29th. Dates that include a month, like `March 29th`, still work as before.

- **ClipStack** — clipboard history with search, pinning, and one-click copy-back
- **Calendar** — persistent entries with natural-language parsing and a 10-entry limit
- **Now Playing** — media controls
- **Ctrl + Shift + N** — summon or hide Nook
- **System tray** — launch Nook at startup and keep it close at hand
- **Local SQLite storage** — your data stays on your machine

## Downloads

**[Download nook.exe for Windows x64](https://github.com/Aaraghya/nook/releases/download/v0.3.1/nook.exe)** — open this one file and follow the setup prompts. It includes Nook, `WebView2Loader.dll` and the offline Microsoft WebView2 Runtime installer. No ZIP extraction or separate downloads are required.

- `Nook_0.3.1_x64-setup.exe` — smaller installer that downloads WebView2 if needed.
- `Nook_0.3.1_x64_en-US.msi` — Windows Installer package for managed installations. It may need internet access to install WebView2.
- `Nook_0.3.1_x64-portable.zip` — run Nook without installing it. Extract both files together, then run the copy of `nook.exe` inside the extracted folder.
