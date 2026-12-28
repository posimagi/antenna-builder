# Antenna Builder

A desktop app for modeling amateur radio antennas. Construct an antenna from parts including elements, masts, booms, radials, dishes, baluns, and coax. The app utilizes the NEC backend of your choice to compute its SWR, radiation pattern, and losses.

## Getting started

**[Download the latest release](https://github.com/posimagi/antenna-builder/releases/latest)** for Windows, macOS, or Linux.

[INSTALL.md](INSTALL.md) says which file to take, how to open it the first time, and how to build the app from source.

NEC-2 is included with the app. It is free software and suits most antennas above the ground. NEC-4.2 and NEC-5 are more advanced and can calculate buried radials. They are
licensed separately by Lawrence Livermore National Laboratory and not included. If you have them, you can connect them using the engine selector in the app.

Dishes and feedhorns are computed by the app itself, not by NEC.

## Files

Antennas are saved as readable YAML files, described in [docs/FILE-FORMAT.md](docs/FILE-FORMAT.md). They can also be calculated without the app:

```
npm run cli -- my-antenna.yaml
```

NEC-2 is nec2c by Neoklis Kyriazis (5B4AZ), compiled to WebAssembly by the project [nec2-js](https://github.com/charlieh0tel/nec2-js).
[vendor/](vendor/README.md) has it with its source code.

## License

Copyright © 2026 Elliot Daniel, K9EO

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
FOR A PARTICULAR PURPOSE. See the [GNU General Public License](LICENSE) for more details, and the [full disclaimer](DISCLAIMER.md).
