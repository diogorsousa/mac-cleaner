<p align="center">
  <img src="build/icon.png" width="128" height="128" alt="Mac Cleaner icon" />
</p>

<h1 align="center">Mac Cleaner</h1>

<p align="center">
  A lightweight, native-feeling macOS disk &amp; app cleaner built with Electron, React, and TypeScript.
</p>

<p align="center">
  <a href="https://diogorsousa.github.io/mac-cleaner/">Website</a> ·
  <a href="https://github.com/diogorsousa/mac-cleaner/releases">Releases</a> ·
  <a href="#features">Features</a> ·
  <a href="#development">Development</a>
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/platform-macOS%20(Apple%20Silicon)-007aff?style=flat-square" />
  <img alt="Electron" src="https://img.shields.io/badge/Electron-36-47848f?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-34c759?style=flat-square" />
</p>

---

## Features

- **Native macOS Experience** — Translucent sidebar vibrancy, `hiddenInset` titlebar, SF Pro typography, and automatic Light / Dark mode following System Settings.
- **Visão Geral (Overview)** — Minimalist 2×2 dashboard summarizing all scans, with automatic parallel scanning on launch.
- **Lixo do Sistema (System Junk)** — Scans 8 categories: User Caches, Purgeable Space, System Caches, System Logs, Browser Caches, User Logs, Screenshots &amp; Screen Recordings (`~/Desktop`, `~/Downloads`, `~/Documents`), and Downloads.
- **Aplicações (Applications)** — Recursively finds user/global `.app` bundles (excluding `/System`), displays native `.icns` icons, and maps support folders in `~/Library` and `~/.<app>` (e.g. `~/Library/Android`, `~/.android`, vendor subfolders like `Google/AndroidStudio*`). Delete the app bundle and its Library data **independently**.
- **Restos (Leftovers)** — Cross-references `~/Library` against Spotlight (`mdfind`) to detect orphaned files from removed apps while filtering out Apple system items and shared vendor helpers.
- **Arquivos Grandes (Large Files)** — Walks your home directory for heavy files with configurable size thresholds (`50 MB` – `1 GB`), organized by type (Videos, Images, Audio, Archives, Installers, Documents, Other).
- **Analisar (Disk Treemap)** — Single-pass streaming full-disk scan with a live progress bar and an interactive, instantaneous treemap + breadcrumb navigation.

## Safety First

- **Trash by default** — Selected items are moved to the macOS Trash (`shell.trashItem`) unless permanently disabled in Settings.
- **Native confirmation dialogs** — Every deletion prompts a macOS confirmation dialog showing the action and total size.
- **Strict path allowlists** — Main-process validators prevent touching `/System`, protected root directories, or sensitive dot-folders (`.ssh`, `.gnupg`, `.Trash`, etc.).
- **Sandboxed renderer** — `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and a strict Content Security Policy.

## Development

```bash
# Install dependencies
npm install

# Start in development mode with hot reload
npm run dev

# Typecheck main, preload, and renderer
npm run typecheck

# Build production bundles (out/)
npm run build

# Package macOS .dmg installer (dist/)
npm run package:mac
```

> **Note:** Local `.dmg` builds are unsigned (`identity: null`). On first launch, macOS Gatekeeper may ask you to confirm via **Right-click → Open** or *System Settings → Privacy & Security*.

## Project Structure

```text
mac-cleaner/
├── build/                          # App icon (icon.png & icon.icns)
├── docs/                           # GitHub Pages landing site
└── src/
    ├── main/
    │   ├── index.ts                # Window, menu, and sandboxed IPC handlers
    │   ├── appsScanner.ts          # Applications + ~/Library / ~/.<app> scanner
    │   ├── leftoversScanner.ts     # Orphaned Library entries via Spotlight
    │   ├── largeFilesScanner.ts    # Large files grouped by type
    │   ├── systemJunkScanner.ts    # 8-category system junk scanner
    │   └── diskScanner.ts          # Streaming full-disk treemap scanner
    ├── preload/                    # Typed context-isolated IPC bridge
    └── renderer/                   # React UI + macOS semantic stylesheet
```

## License

MIT © Diogo Sousa
