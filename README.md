# Antenna Builder

Model amateur radio antennas on your desktop or in a browser. Put together elements, masts, booms, radials, dishes, baluns, and coax. See how a change affects SWR, radiation pattern, and losses.

## Getting started

**[Run the latest version](https://k9eo.com/software/antenna-builder)** in the browser.

**[Download the latest release](https://github.com/posimagi/antenna-builder/releases/latest)** for Windows, macOS, or Linux.

[INSTALL.md](INSTALL.md) says which file to take, how to open it the first time, and how to build the app from source.

Both apps run calculations locally. NEC-2 is the default. **Sommerwire** and **Galerkin** are beta options in the top-right engine selector. Both can model buried radials. Check results near ground against another engine or measurements. The app calculates dishes and feedhorns itself.

**Why download the desktop app?** If you have a separately licensed copy of NEC-5 or NEC-4.2, the desktop app can run it directly after every edit. The browser version uses copy and paste to exchange input and results with those programs. NEC-4.2 support is experimental. Neither licensed engine is included.

Use **Download desktop app** beside the web engine selector to see the [available releases](https://github.com/posimagi/antenna-builder/releases).

## Files

Both versions open and save the same [YAML files](docs/FILE-FORMAT.md). Use **File → Save** or press Ctrl+S (⌘S on a Mac). Depending on browser support, Save writes to your chosen file or downloads a copy. To calculate a file from the command line, run

```
npm run cli -- my-antenna.yaml
```

NEC-2 is nec2c by Neoklis Kyriazis (5B4AZ), compiled to WebAssembly by the project [nec2-js](https://github.com/charlieh0tel/nec2-js).
[vendor/](vendor/README.md) has the sources, licenses, and build notes for all three included engines.

## License

Copyright © 2026 Elliot Daniel, K9EO

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
FOR A PARTICULAR PURPOSE. See the [GNU General Public License](LICENSE) for more details, and the [full disclaimer](DISCLAIMER.md).
