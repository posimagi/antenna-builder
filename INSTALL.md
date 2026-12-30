# Installing Antenna Builder

[Download](#download) the desktop app or [build it from source](#build-from-source).

| System | State |
|---|---|
| Windows 10 and later | Validated extensively with both NEC-2 and NEC-5. |
| macOS 13 and later | Confirmed to run and calculate with NEC-2 Apple Silicon. |
| Linux | Confirmed to run and calculate with NEC-2 on Debian 13 and Ubuntu 26.04. |

## Download

The files are on the [page of the latest release](https://github.com/posimagi/antenna-builder/releases/latest). They aren't signed, so Windows and macOS show a warning the first time.

| System | File | How to run |
|---|---|---|
| Windows | `…-win-x64-setup.exe` installs the app for you alone, without an administrator. `…-win-x64-portable.exe` runs without installing | If "Windows protected your PC" appears, choose "More info", and then "Run anyway" |
| macOS | `…-mac-arm64.dmg` for Apple Silicon, `…-mac-x64.dmg` for Intel. Drag the app into the Applications folder | Open it once and close the warning. Then choose "Open Anyway" under System Settings, "Privacy & Security" ([Apple's guide](https://support.apple.com/en-us/102445)) |
| Debian, Ubuntu, Linux Mint | `….deb` | `sudo apt install ./antenna-builder-*.deb` |
| Other Linux | `….AppImage` runs on most distributions without installing | Make it executable first: in the file manager under Properties, or with `chmod +x antenna-builder-*.AppImage`. Then open it, or right-click it and choose "Run as a Program" |

**Updates:** Help > "Check for updates" asks GitHub for the latest release. If there is a newer one, the installed version on Windows and the AppImage offer to download it, and replace
themselves with it when you close the app. The others link to the page with the downloads. "Check for updates automatically" asks at each start and shows a newer release at the top of the
window. It downloads nothing by itself, and is off until you turn it on.

## Build from source

This takes a few minutes the first time.

### 1. Get Git and Node.js

Building needs [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org) 24 or later. `node --version` shows what you have.

- **Windows:** use the installers from both sites.
- **macOS:** In Homebrew, run `brew install git node`.
- **Linux:** Git is included with most distributions. If your version of Node.js is older than 24, download a newer version from nodejs.org or install `nodejs` and `npm` with your package manager.

### 2. Build and start the app

Works on all operating systems:

```
git clone https://github.com/posimagi/antenna-builder.git
cd antenna-builder
npm install
npm start
```

The first start also downloads Electron, which is about 120 MB.

On subsequent runs, `npm start` is sufficient. Ctrl+C in the terminal closes the app.

### 3. Upgrade to the newest version

```
git pull
npm install
npm start
```

## Desktop engines

Use the engine selector in the top right. Hover over the information icon for a short comparison. The app remembers your choice.

### Included engines

- **NEC-2** is the default and works well for many antennas above ground. It cannot model buried wires.
- **Sommerwire** (beta) uses automatic segment spacing by default. It supports a single antenna port and one type of insulation per model. Use Galerkin when a metal boom correction is needed.
- **Galerkin** (beta) can model buried wires, several antenna ports, and metal boom corrections. It can take longer, particularly with many radials.

Both beta engines use lossy soil when solving for currents. Results for wires touching, very near, or below the surface can be sensitive to segment lengths, height, and insulation. Vary the calculation detail and check against another engine or measurements.

### Connecting a licensed engine

- **NEC-5** has to be bought from Lawrence Livermore National Laboratory. Open the engine selector at the top right, choose "click here to connect it", and then the
  program file, which is usually called `NEC5CL_x13.exe`. The binary LLNL provides is for Windows. On macOS and Linux, you will need to compile from source. How to do so is beyond the scope of this guide.
- **NEC-4.2**, also a paid application distributed by LLNL, is connected in the same way. This is the least-tested engine with Antenna Builder.

## Settings

Your settings and antennas stay when you install or build a newer version. Antennas are where you saved them, and the settings are in this folder:

| System | Folder |
|---|---|
| Windows | `%APPDATA%\Antenna Builder` |
| macOS | `~/Library/Application Support/Antenna Builder` |
| Linux | `~/.config/antenna-builder` |

## Troubleshooting

| Error | Remedy |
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
