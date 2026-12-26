# Building and packaging the Windows application

## Tools

| Tool | Notes |
|---|---|
| Node.js 22, and `npm run setup` | As for the rest of the project |
| [Rust](https://rustup.rs) 1.90 or later | `cargo` is found in its usual folder, PATH is not needed |
| A linker | **Recommended:** Visual Studio Build Tools with "Desktop development with C++" (about 6 GB). **Or** the GNU toolchain: `rustup default stable-x86_64-pc-windows-gnu`, and [WinLibs](https://winlibs.com) unpacked to `%LOCALAPPDATA%\quickassist-dev\mingw64`, or its `bin` folder in `QA_MINGW` |

This version was built with the GNU toolchain. Its linker prints `.rsrc merge failure: multiple non-default manifests`; the
program is not affected. It needs `WebView2Loader.dll` beside it, which the installer includes. A build with Visual Studio does not.

## Commands

| Task | Command |
|---|---|
| Run while developing, with reload | `npm run dev:desktop` (needs the backend for signing in) |
| Release build and installer | `npm run build:desktop` |
| Unit tests, lint and types | `npm run check desktop` |
| The built program with a real backend | `npm run test:app` |
| Install, start, upgrade, uninstall | `npm run test:install --workspace @quickassist/desktop`, after a release build. It refuses to run when Party is installed already |

The installer is written to `apps/desktop/src-tauri/target/release/bundle/nsis`, the program itself to `apps/desktop/src-tauri/target/release/Party.exe`.
A release build leaves the path of your home folder out of the program, because it contains the name of your Windows account. It stops if the path is still there.

Tauri downloads NSIS, which makes the installer, on the first build. If that ends with `timeout: global`, download it with a browser: unpack
[nsis-3.13.zip](https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.13/nsis-3.13.zip) as `%LOCALAPPDATA%\tauri\NSIS-3.13`, and
[nsis_tauri_utils.zip](https://github.com/tauri-apps/nsis-tauri-utils/releases/download/nsis_tauri_utils-v0.6.1/nsis_tauri_utils.zip) as
`%LOCALAPPDATA%\tauri\NSIS-plugins\nsis_tauri_utils-0.6.1`. Tauri checks both against its own checksums.

## Tests stay off the screen

`test:app`, `test:install` and the extension's `test:browser` run on a separate, hidden Windows desktop. They do not open windows over your work or take
the keyboard. Two checks are left out there and are listed as `LEFT OUT`:

| Check | Run it with |
|---|---|
| The pixels of a captured area. Windows gives pictures of the visible desktop only | `QA_ON_SCREEN=1`, and leave the mouse and keyboard alone for a minute |
| Pasting. All desktops share one clipboard | `QA_CLIPBOARD=1`. Text on the clipboard is put back |

Tests use a profile of their own (`QUICKASSIST_PROFILE`), with separate settings and session.

## Signing

Without a signature Windows warns everyone who opens the installer. You need a code signing certificate from a certificate authority, or a
service such as Azure Artifact Signing. With a certificate in the store of the current user:

```powershell
$env:QA_SIGN_THUMBPRINT = '<thumbprint>'
$env:QA_SIGN_TIMESTAMP = 'http://timestamp.digicert.com'   # keeps the signature valid after the certificate expires
npm run build:desktop
```

The program, the uninstaller and the installer are then signed with SHA-256. `apps/desktop/scripts/sign.ps1` does it and can be replaced for a signing
service. Never put a certificate or its password into the repository.

## Version and icons

The version is in `apps/desktop/package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`; Windows shows it under Installed apps and in the file's
properties. New icons: `node scripts/tauri.mjs icon <1024 px picture>` in `apps/desktop`.
