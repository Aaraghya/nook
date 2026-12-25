# nook

i got tired of opening three different tabs to copy something again, add a calendar event & skip a song. so i made nook. it’s also how i’m learning rust :)

[**download nook v0.6.2 for windows x64**](https://github.com/Aaraghya/nook/releases/download/v0.6.2/nook.exe)

run `nook.exe`, follow the prompts, then open nook. **ctrl + shift + n** brings it up or hides it. you can change that in settings.

<p align="center">
  <img src="assets/nook-demo.gif" width="320" alt="nook showing media controls, clipstack text and image history, an image preview and a calendar event">
</p>

## what’s in it

- **clipstack** — search copied text, pin favourites & copy them back in one click. or stay on the keyboard: type to search, arrow to a clip, and enter pastes it into the app you came from. links get an open button & colour codes show their colour.
- **snippets** — save text you use a lot under a short name.
- **images** — copy a picture or take a screenshot with **win + shift + s**. open clipstack → images to preview, pin or copy it back at full size. **copy text in image** reads the words in it.
- **calendar** — type `lunch with mom tomorrow at 1230pm`, press enter to preview, then enter again to open it in google calendar. nook keeps up to 10 entries & reminds you before events you’ve previewed. add your google calendar’s secret ical address in settings to see today’s events too.
- **now playing** — see what’s playing, pause, skip, drag to seek, change the volume or switch players. nook takes its colour from the album cover.
- **settings** — change the shortcuts, skip copies from chosen apps & pick how many clips to keep.

## pausing clipstack

click the eye in the title bar, right-click nook’s tray icon or press **ctrl + shift + p** from any app while nook is running. the title bar and tray show when capture is paused. use the same control to resume.

- change the shortcut or turn it off in settings.
- existing clips stay usable. while paused, nook skips text, formatting, images & screenshots. windows and other clipboard tools can still keep copies.
- nook remembers your choice after restart. starting or resuming capture waits for your next copy.

## updates & other downloads

on v0.5.0 or later, use the down arrow in the title bar to check for newer updates.

- [smaller setup](https://github.com/Aaraghya/nook/releases/download/v0.6.2/Nook_0.6.2_x64-setup.exe) — downloads webview2 if needed.
- [msi](https://github.com/Aaraghya/nook/releases/download/v0.6.2/Nook_0.6.2_x64_en-US.msi) — for windows installer deployments.
- [portable zip](https://github.com/Aaraghya/nook/releases/download/v0.6.2/Nook_0.6.2_x64-portable.zip) — needs webview2. extract the zip. download a fresh zip to stay portable. in-app updates install nook.

windows may show a smartscreen warning because the installers don’t have a windows publisher certificate.

## what stays on your pc

no account needed. nook saves calendar entries, reminders, snippets, settings & clipboard history in a local sqlite database at `%APPDATA%\com.pocket.desktop\pocket.db`. 

- while capture is on, clipstack checks for changes every half second and skips copies marked to exclude them from windows clipboard history.
- text previews are plain. stored html & rtf can include hidden text, links or metadata. 
- image history holds up to 30 images or 64 mib, including thumbnails.
- for snips, nook remembers the previous window’s identity in memory for up to a minute. it doesn’t list tabs, read browsing history or upload clips.
- text in images is read by windows on your pc.
- your google calendar address is stored unencrypted in that database. anyone who has it can read your calendar, & you can reset it in google calendar.
- clearing a category removes its pins too. it doesn’t clear the windows clipboard or backups.

update checks don’t send your entries to github. opening an event in google calendar sends its details to google. if you add a calendar address, nook downloads that calendar from google while it’s open.

## running from source

on windows, you’ll need node.js 24, rust stable, microsoft c++ build tools & webview2. from the repo folder, run

```sh
npm ci
npm run tauri dev
```

[how i build & sign releases](docs/releases.md)

questions or suggestions? hmu @ aaraghya1@gmail.com. ty <3
