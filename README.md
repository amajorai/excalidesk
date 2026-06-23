<table width="100%">
  <tr>
    <td align="center" width="120">
      <img src="apps/desktop/app-icon.png" alt="Excalidesk logo" width="100" style="border-radius: 20%;"/>
    </td>
    <td align="right">
      <h1>Excalidesk</h1>
      <h3 style="margin-top: -10px;">The open-source Excalidraw desktop app</h3>
    </td>
  </tr>
</table>

**Excalidesk** is a free, open-source desktop app built on the [Excalidraw](https://excalidraw.com) canvas. Every drawing is stored locally on your own machine. The hosted version of Excalidraw charges for cloud storage and sync; Excalidesk gives you the same canvas with all of your data kept on your own disk, no account required.

[![Stars](https://shieldcn.dev/github/stars/amajorai/excalidesk.svg)](https://github.com/amajorai/excalidesk)
[![Forks](https://shieldcn.dev/github/forks/amajorai/excalidesk.svg)](https://github.com/amajorai/excalidesk)
[![License](https://shieldcn.dev/github/license/amajorai/excalidesk.svg)](https://github.com/amajorai/excalidesk)
[![Issues](https://shieldcn.dev/github/issues/amajorai/excalidesk.svg)](https://github.com/amajorai/excalidesk/issues)
[![Release](https://shieldcn.dev/github/release/amajorai/excalidesk.svg)](https://github.com/amajorai/excalidesk/releases)

[![CI](https://shieldcn.dev/github/ci/amajorai/excalidesk.svg?mode=light)](https://github.com/amajorai/excalidesk/actions)
[![Windows](https://shieldcn.dev/badge/Windows-Download-blue.svg?logo=ri:FaWindows)](https://github.com/amajorai/excalidesk/releases/latest)
[![macOS](https://shieldcn.dev/badge/macOS-Download-black.svg?logo=apple)](https://github.com/amajorai/excalidesk/releases/latest)
[![Linux](https://shieldcn.dev/badge/Linux-Download-orange.svg?logo=linux)](https://github.com/amajorai/excalidesk/releases/latest)

![Home](.github/home.png)

![Editor](.github/editor.png)

## Features

- **Excalidraw canvas** - the full Excalidraw drawing editor, embedded natively
- **Local gallery** - organize drawings into folders, with trash and archive
- **Revisions** - point-in-time snapshots of a drawing you can browse and restore
- **Crash recovery** - in-progress work is recovered automatically after an unexpected exit
- **Backup & restore** - export your entire library to a single ZIP and restore it on any machine
- **Icon picker** - search and insert icons from Lucide, HugeIcons, and Fluent
- **Logo picker** - search and insert brand logos from SVGL
- **Auto-updates** - the app updates itself via the Tauri updater

Everything runs on your machine. Nothing is sent to a server.

## Tech Stack

- [Tauri](https://tauri.app) - native desktop shell (Rust)
- [React](https://react.dev) - UI
- [@excalidraw/excalidraw](https://github.com/excalidraw/excalidraw) - the drawing canvas
- SQLite - local gallery database

## Getting Started

### Prerequisites

- [Bun](https://bun.sh/)
- [Rust](https://rustup.rs/)

### Install

```bash
bun install
```

### Develop

```bash
bun dev:desktop
```

### Build

```bash
bun -F desktop desktop:build
```

## Releases

Prebuilt installers for Windows, macOS, and Linux are published at [github.com/amajorai/excalidesk/releases](https://github.com/amajorai/excalidesk/releases). The app auto-updates from the same source.

## Credits

Excalidesk is built on [Excalidraw](https://github.com/excalidraw/excalidraw), which is licensed under the [MIT License](https://github.com/excalidraw/excalidraw/blob/master/LICENSE). Huge thanks to the Excalidraw team and contributors.

## License

Copyright (C) 2026 Jia Wei Ng.

Excalidesk is licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). See the [LICENSE](LICENSE) file for the full text.

The bundled [Excalidraw](https://github.com/excalidraw/excalidraw) canvas remains under its own MIT license; see [Credits](#credits).

## Star History

<a href="https://www.star-history.com/#amajorai/excalidesk&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=amajorai/excalidesk&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=amajorai/excalidesk&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=amajorai/excalidesk&type=Date" />
 </picture>
</a>
