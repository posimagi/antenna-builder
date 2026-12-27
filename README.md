# Antenna Builder

A desktop app for modeling amateur radio antennas. You put an antenna together from parts, such as elements, masts, booms, radials, baluns, and coax, and
the app shows its SWR, pattern, and losses. The calculation is done by NEC-2 or NEC-5.

**This is an early version.** The name is tentative.

## Getting started

There are no finished downloads yet. With [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org) 24 or later, this builds the app and opens it:

```
git clone https://github.com/posimagi/antenna-builder.git
cd antenna-builder
npm install
npm start
```

**[INSTALL.md](INSTALL.md) has the steps for Windows, macOS, and Linux,** and what to do if something goes wrong.

**NEC-2 comes with the app.** It is free software and suits most antennas above the ground. **NEC-5** is more exact and can calculate buried radials. It is
licensed separately by Lawrence Livermore National Laboratory and isn't included. If you have it, connect it with the engine selector at the top right.

## Files

Antennas are saved as readable YAML files, described in [docs/FILE-FORMAT.md](docs/FILE-FORMAT.md). They can also be calculated without the app:

```
npm run cli -- my-antenna.yaml
```

NEC-2 is nec2c by Neoklis Kyriazis (5B4AZ), compiled to WebAssembly by the project [nec2-js](https://github.com/charlieh0tel/nec2-js).
[vendor/](vendor/README.md) has it with its source code.

[CLAUDE.md](CLAUDE.md) describes the code, and [docs/PLAN.md](docs/PLAN.md) the plan.

## License

Copyright © 2026 Elliot Daniel, K9EO

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software
Foundation, either version 3 of the License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
FOR A PARTICULAR PURPOSE. See the [GNU General Public License](LICENSE) for more details, and the [full disclaimer](DISCLAIMER.md).
