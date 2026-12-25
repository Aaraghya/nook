# nook

nook is a lightweight windows desktop companion for the small tasks you do most while using your computer.

i got tired of opening three different tabs to handle simple everyday tasks, so i made nook instead. it's also my experiment with rust as i learn & build with a new programming language.

## what nook does

- **clipstack** - searchable text history with formatting, a separate image history, pinning, and one-click copy-back
- **now playing** - see & control media playing on your pc
- **calendar** - save up to 10 entries in natural language and open them in google calendar
- **in-app updates** - check github releases and install a verified update when you're ready
- **local sqlite storage** - calendar and clipstack stay on your machine

### keyboard shortcuts

- **ctrl + shift + n** - summon or hide nook from anywhere
- **shift + +** - add a new calendar entry
- **enter** - preview a calendar entry, or open it in google calendar from its preview
- **shift + enter** - return to editing a calendar entry
- **escape** - clear a calendar draft, return to editing, or cancel delete confirmation

calendar shortcuts apply when the calendar panel is focused.

## download nook

[download nook.exe for windows x64](https://github.com/Aaraghya/nook/releases/latest/download/nook.exe). just open the file and follow the prompts.

**using v0.4.0 or earlier? install v0.6.0 manually once.** older versions have no updater. after that, nook checks github when it starts. the down-arrow button in the title bar checks again. choose **later** to keep working or **install & restart** to download and verify the update, close nook and reopen it after installation.

## installing nook on windows

1. open the [latest nook release](https://github.com/Aaraghya/nook/releases/latest) on github.
2. scroll down to the **assets** section.
3. download `nook.exe`.
4. open the downloaded installer from your browser's downloads list or from your windows downloads folder.
5. if windows displays a security warning, confirm that the file came from the official nook github releases page. the installers have no windows publisher certificate, so windows may display a smartscreen warning. nook verifies in-app updates using a separate signature.
6. if you trust the download, select **more info**, then select **run anyway**.
7. follow the installation prompts.
8. once installation is complete, launch nook from the start menu or desktop shortcut if one was created.
9. nook will start in the background and can be summoned or hidden from anywhere with:

```text
ctrl + shift + n
```

## alternative downloads

the release page also includes three alternatives:
- `Nook_0.6.0_x64-setup.exe` - a smaller installer that downloads webview2 if needed
- `Nook_0.6.0_x64_en-US.msi` - an msi installer for users or environments that prefer windows installer packages
- `Nook_0.6.0_x64-portable.zip` - a portable version for pcs with the webview2 runtime already installed

extract the zip to any folder and run `nook.exe`. keep any included `WebView2Loader.dll` beside it. to stay portable, download the new zip for each update. choosing **install & restart** from a portable copy installs nook on the pc.

## formatted text in clipstack

copy text as usual. **text** shows one readable entry even when the source app supplies plain text, html and rich text format (rtf) together. search and pin work as before. click copy once to offer the available formats to the next app. word can keep bold, italics, links, colours and fonts. a plain-text editor gets the words alone.

the source and destination apps decide which formatting is available. if the source omits plain text, nook tries to extract readable text from the html fragment or rtf. complex documents and older character encodings may lose detail in that fallback. the existing 100,000-character limit applies. nook skips individual formatted representations over 512 kib and keeps usable text. copying the same words again refreshes the stored formats without adding a second row. a plain copy does not strip formatting from a pinned entry.

## images in clipstack

while nook is running, copy a picture or take a screenshot with win + shift + s. open clipstack and choose **images**. click a thumbnail to preview it, then press escape to return. use the copy button to paste the full-size image into another app. pin keeps an image from being evicted. delete removes that entry. the clear button applies only to the selected category, including its pins.

nook accepts still png images and common 24-bit and 32-bit windows bitmaps. it keeps the original png when available and converts bitmaps to lossless png. copying back offers both png and a windows bitmap. the receiving app decides which format to paste. copying a file in explorer may only put a file path on the clipboard.

image history holds up to 30 images or 64 mib of image and thumbnail data. each image can have up to 12 million pixels, 16,384 pixels per side and a 16 mib png. nook skips unsupported or oversized images. repeated copies of the same pixels share one entry. when space runs out, the oldest unpinned images go first. if pins leave too little room, nook skips the new image.

## your data and privacy
nook does not require an account or sign-in.
your calendar entries and clipstack history are stored locally at:

```text
%appdata%\com.pocket.desktop\pocket.db
```

clipstack checks for clipboard changes every half second and skips copies marked to exclude them from windows clipboard history. the database stores plain text and the original supported html and rtf together. these formats may contain source urls, hidden text or document metadata beyond the visible selection. nook shows only plain text. it does not render the markup, run scripts, fetch linked resources or upload your clips. when you paste, the receiving app handles the original content. deleting an entry or clearing text also removes its stored formatting.

nook only captures new images while running. screenshots and window titles can include sensitive information. the local database stores full images (including any original png metadata), thumbnails, dimensions, capture times, pin status and a source label. deleting the image removes its label.

for an image copy, nook uses the active window title if the app owns the clipboard. for snipping tool, nook remembers the previous window’s identity in memory for up to a minute and reads its title when the screenshot arrives. a browser title can include the active tab’s name. if nook misses the switch or can’t read a useful title, it uses the app name when available. nook never lists tabs, reads browsing history, saves a separate title history or uploads images or labels.

history persists between sessions. the database is not separately encrypted. deleting an entry removes it from nook’s history. it does not erase the windows clipboard, copies in other apps or backups, and sqlite may retain unused space.

downloading nook from github does not give anyone access to another user's entries.
nook contacts github for release information and, if you accept an update, the installer. update requests contain no clipboard history or calendar entries. opening a calendar link sends the event details to google calendar.

## building nook from source

most users should download the installer from the releases page. building from source is intended for developers or contributors.
you will need:

- windows 10 or windows 11
- node.js 20 or newer
- rust stable
- webview2
- microsoft c++ build tools

clone the repository and install the javascript dependencies:

```bash
git clone https://github.com/Aaraghya/nook.git
cd nook
npm install
```

start the development version with:

```bash
npm run tauri dev
```

build a release version with:

```bash
npm run tauri build
```
the built application and installers will be generated inside:

```text
src-tauri/target/release/
```

for signed updates, the offline installer, and the github releases checklist, see [preparing a windows release](docs/releases.md). ordinary development builds need no private key.

for any questions / suggestions, hmu @ aaraghya1@gmail.com ! ty <3

