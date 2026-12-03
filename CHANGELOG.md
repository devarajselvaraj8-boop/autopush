# Change Log

All notable changes to the **AutoPush** extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.3.0] - 2026-12-03

### Added
- **Manual GitHub Setup workflow**: Requires manual repository initialization, initial commit creation, GitHub remote setup, and first push (`git push -u origin <branch>`) before enabling Auto Sync or syncing changes. AutoPush never runs `git init`, configures remotes, or creates initial commits or upstream pushes.
- **Strict GitHub remote verification**: Enforces that `origin` resolves to a valid GitHub HTTPS (`https://github.com/<owner>/<repo>`) or SSH (`git@github.com:<owner>/<repo>` / `ssh://[git@]github.com/<owner>/<repo>`) URL across setup readiness checks, sync actions, and pending push retry.
- **Dashboard Setup Readiness card**: Displays repository, initial commit, remote connection (including a `Non-GitHub remote` warning state), and upstream tracking readiness (`Setup Required` vs `Ready`), inline manual setup commands, and automatic locking of Auto Sync and Commit & Push until prerequisites pass.
- **Live `.git/` readiness monitoring & ambiguous-state safety**: Watches `.git/` metadata changes (`HEAD`, `config`, `refs`, `MERGE_HEAD`, `REBASE_HEAD`) to refresh readiness status and pauses sync cleanly when conflicts, detached HEAD, merges, rebases, cherry-picks, or reverts are in progress.
- **Packaging & test hardening**: Excludes `.github/**` workflow files from VSIX packaging and hardens reliability test startup waits.

## [0.2.0] - 2026-12-02

### Added
- **Intelligent Change Validation Engine**: Analyzes changed lines across HTML, CSS, JavaScript/TypeScript, Python, JSON, Markdown, and generic/binary files before committing, classifying changes as `VALID`, `NEEDS_REVIEW`, or `REJECTED` with high-confidence secret pattern detection and large-deletion warnings.
- **Validation review & batch safety**: Blocks mixed batches containing `REJECTED` or unapproved `NEEDS_REVIEW` files without discarding local changes, supports per-file review approval tied to change fingerprints, and displays validation summaries in the Dashboard.
- **Index recovery & Dashboard updates**: Added crisp toolbar icons, `Unstage Staged` and `Commit Staged & Push` index recovery actions (while continuing to block staged sensitive files), and Marketplace repository metadata with OIDC Trusted Publishing CI support.

## [0.1.0] - 2026-12-02

### Added
- Automatic file-change monitoring with configurable quiet debounce (`autopush.debounceSeconds`).
- Manual **Sync Now** (`autopush.syncNow`), **Toggle Automatic Sync** (`autopush.toggle`), and **Show Status** (`autopush.showStatus`) commands with status bar indicators.
- Local AI commit message generation via Ollama (`gemma3:4b` default) with automatic conventional fallback commit messages when Ollama is unavailable.
- Single-screen **AutoPush Dashboard** (`autopush.openDashboard`) displaying repository/branch status, remote connection, changed files checklist, live diff preview, editable AI commit messages, and recent synchronization activity.
- Persistent push recovery (`workspaceState`) that preserves locally created commits on push failure, prevents duplicate commits, and detects branch changes or remote divergence without force-pushing.
- Built-in security and `.gitignore` filtering to block `.env*`, SSH keys, certificates, credentials, and ignored paths.
