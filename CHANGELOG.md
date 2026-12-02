# Change Log

All notable changes to the **AutoPush** extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.0] - 2026-12-02

### Added
- Automatic file-change monitoring with configurable quiet debounce (`autopush.debounceSeconds`).
- Manual **Sync Now** (`autopush.syncNow`), **Toggle Automatic Sync** (`autopush.toggle`), and **Show Status** (`autopush.showStatus`) commands with status bar indicators.
- Local AI commit message generation via Ollama (`gemma3:4b` default) with automatic conventional fallback commit messages when Ollama is unavailable.
- Single-screen **AutoPush Dashboard** (`autopush.openDashboard`) displaying repository/branch status, remote connection, changed files checklist, live diff preview, editable AI commit messages, and recent synchronization activity.
- Persistent push recovery (`workspaceState`) that preserves locally created commits on push failure, prevents duplicate commits, and detects branch changes or remote divergence without force-pushing.
- Built-in security and `.gitignore` filtering to block `.env*`, SSH keys, certificates, credentials, and ignored paths.
