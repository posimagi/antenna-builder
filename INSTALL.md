# Installing Antenna Builder

[Download](#download) a finished version, or [build it from source](#build-it-from-source).

| System | State |
|---|---|
| Windows 10 and later | Used and tested all the time on Windows 11 |
| Linux | Opens and calculates with NEC-2 on Debian 13 and Ubuntu 26.04 |
| macOS 13 and later | Opens and calculates with NEC-2 on a Mac with Apple Silicon. Not tried on one with an Intel processor |

## Download

The files are on the [page of the latest release](https://github.com/posimagi/antenna-builder/releases/latest). They aren't signed, so Windows and macOS show a warning the first time.

| System | File | Opening it the first time |
|---|---|---|
| Windows | `…-win-x64-setup.exe` installs the app for you alone, without an administrator. `…-win-x64-portable.exe` runs without installing | If "Windows protected your PC" appears, choose "More info", and then "Run anyway" |
| macOS | `…-mac-arm64.dmg` for Apple Silicon, `…-mac-x64.dmg` for Intel. Drag the app into the Applications folder | Open it once and close the warning. Then choose "Open Anyway" under System Settings, "Privacy & Security" ([Apple's guide](https://support.apple.com/en-us/102445)) |
| Debian, Ubuntu, Linux Mint | `….deb` | `sudo apt install ./antenna-builder-*.deb` |
| Other Linux | `….AppImage` runs on most distributions without installing | Make it executable first: in the file manager under Properties, or with `chmod +x antenna-builder-*.AppImage`. Then open it, or right-click it and choose "Run as a Program" |

**Updates:** Help > "Check for updates" asks GitHub for the latest release. If there is a newer one, the installed version on Windows and the AppImage offer to download it, and replace
themselves with it when you close the app. The others link to the page with the downloads. "Check for updates automatically" asks at each start and shows a newer release at the top of the
window. It downloads nothing by itself, and is off until you turn it on.

## Build it from source

This takes a few minutes the first time.

### 1. Get Git and Node.js

Building needs [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org) 24 or later. `node --version` shows what you have.

- **Windows:** use the installers from both sites.
- **macOS:** use the installer from nodejs.org. The first `git` command offers to install Git. With Homebrew, `brew install git node` does both.
- **Linux:** Git comes with your distribution. Its Node.js is often older than 24. If so, use a download from nodejs.org.

### 2. Build and start the app

The same on every system, in a terminal:

```
git clone https://github.com/posimagi/antenna-builder.git
cd antenna-builder
npm install
npm start
```

The first start also downloads Electron, which is about 120 MB. After that, `npm start` is all it takes. Ctrl+C in the terminal closes the app.

### 3. Get a newer version

```
git pull
npm install
npm start
```

## Engines

- **NEC-2** comes with the app, so there is nothing to do.
- **NEC-5** has to be bought from Lawrence Livermore National Laboratory. Open the engine selector at the top right, choose "click here to connect it", and then the
  program file, which is usually called `NEC5CL_x13.exe`. This is a program for Windows. On macOS and Linux, it would have to be compiled from the source code
  that comes with the license, and nobody has tried that with this app.
- **NEC-4.2**, which is also from Lawrence Livermore National Laboratory, is connected in the same way. Nobody has tried it with this app yet, so check its results
  against NEC-2.

## Settings

Your settings and antennas stay when you install or build a newer version. Antennas are where you saved them, and the settings are in this folder:

| System | Folder |
|---|---|
| Windows | `%APPDATA%\Antenna Builder` |
| macOS | `~/Library/Application Support/Antenna Builder` |
| Linux | `~/.config/antenna-builder` |

## If something goes wrong

| What you see | What helps |
|---|---|
| `npm` isn't found | Open a new terminal after installing Node.js |
| Syntax errors, or `Unsupported engine` | Node.js is older than 24 |
| "The packages aren't installed yet" | Run `npm install` first |
| "If Electron is missing" | Run `node node_modules/electron/install.js` |
| Windows asks "Terminate batch job (Y/N)?" after Ctrl+C | That question comes from npm. `node tools/start.mjs` starts the app without it |
| Linux: "The SUID sandbox helper binary was found, but is not configured correctly" | Ubuntu 24.04 and later block the sandbox of programs that they don't know. Run `sudo chown root node_modules/electron/dist/chrome-sandbox`, and then `sudo chmod 4755 node_modules/electron/dist/chrome-sandbox` |
| Linux: "Authentication is required to set up a loop device" when opening the AppImage | The file isn't executable yet, so the desktop takes it for a disk image. Cancel, and make it executable as described under [Download](#download). If it still happens, right-click the file and choose "Run as a Program" |
| Linux: "error while loading shared libraries" | Install the library that the message names |
| macOS: "sandbox_extension_issue_file failed for …/Electron Helper.app/Contents/Resources: 1 (Operation not permitted)" in the terminal | Nothing has to be done as long as the app works. [Another app with the same Electron](https://github.com/johnny4young/puntovivo/pull/746) gets this message on macOS 27, and works as well |
| "The 3D view requires WebGL" | Update the graphics driver. The rest of the app works without it |
| WSL: "the project has to be in a Windows folder" | In WSL, `npm start` opens the app on the Windows side, so clone the project into a folder under `/mnt/c`, and use the Node.js of Windows for `npm install` |

## Checking your changes

| Command | What it does |
|---|---|
| `npm run check` | Types, style, and all tests without the app. Tests that need NEC-5 are skipped where it isn't found |
| `npm run test:app` | Drives the real app. Needs NEC-5 on Windows |
| `npm run cli -- dipole` | Calculates a ready-made design or an antenna file without the app |
