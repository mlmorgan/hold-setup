# Hold setup

A web page that sets up Hold on an Android phone from a computer, over USB. It replaces installing `adb` and typing a command.

It works in Chrome, Edge and other Chromium browsers on a computer. Firefox and Safari can't talk to USB devices.

## What the page does

1. Connects to the phone over USB, once the person taps Allow on it.
2. Lists the accounts, users and profiles that stop Android accepting Hold, and updates the list as they're removed. It never removes them itself.
3. Copies and installs `docs/apk/hold-*.apk`, after checking it against `docs/release.json`.
4. Runs `dpm set-device-owner`, checks with Android that it worked, and opens Hold.

On a phone where Hold is already set up, it only updates the app. Nothing about the phone leaves the computer.

Add `?demo` to the address to click through it with a pretend phone.

## Publish it

GitHub Pages serves the `docs` folder: **Settings › Pages › Deploy from a branch › main, /docs**. On a free GitHub account the repo has to be public.

## Release a new version of Hold

1. Put the new APK in `docs/apk/` and delete the old one.
2. Update every line of `docs/release.json`. Get `sha256` from `sha256sum` and `versionCode` from the app's `build.gradle.kts`.

Every APK must be signed with the same key as the last one, or phones that already have Hold will refuse it.

## Work on it

```
npm install
npm start     # builds, then serves http://localhost:8000
npm test
```

The source is in `src/`. `docs/app.js` is built from it, so run `npm run build` and commit both. `test/fake-usb.js` connects the page to an Android emulator instead of a USB phone.

## Third-party parts

[Tango](https://github.com/yume-chan/ya-webadb) (MIT) speaks adb in the browser. The font is [DM Sans](https://github.com/googlefonts/dm-fonts) (SIL Open Font License 1.1). Their licences are in `docs/licenses.txt`.
