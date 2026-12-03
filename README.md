# AutoPush

Intelligent, local-first Git automation for Visual Studio Code. AutoPush monitors workspace changes, generates conventional commit messages locally using Ollama (`gemma3:4b`), and safely commits and pushes changes to your GitHub `origin` remote.

## Features

- **Manual-First GitHub Setup & Safety Gate**: Never runs `git init`, modifies remotes, or creates your initial commit/push—AutoPush activates only after you complete your initial manual GitHub push.
- **Intelligent Change Validation**: Inspects file syntax and changed Git diff lines before committing (`VALID`, `NEEDS_REVIEW`, `REJECTED`) so accidental edits, syntax errors, and secrets are never pushed silently.
- **Automatic Git Synchronization**: Watches workspace file changes and debounces edits before staging, committing, and pushing to `origin/<current-branch>`.
- **AutoPush Dashboard (`AutoPush: Open Dashboard`)**: Clean single-screen Webview showing Setup Readiness, repository status, branch, remote connection, Automatic Sync toggle, Added/Modified/Deleted file selection, Change Validation summary, editable Ollama commit message generator, live diff preview, and recent activity.
- **Local AI Commit Messages**: Generates conventional commit messages locally through your Ollama server (`gemma3:4b` by default) with an automatic offline fallback (`chore: update N project file(s)`) when Ollama is unreachable.
- **Push Recovery & Sync Queue**: Preserves locally created commits if a push fails, persists pending push state across VS Code restarts, retries existing commits without creating duplicates, and detects branch changes or remote divergence.
- **Safety & Secret Protection**:
  - Never runs `git push --force`, `git reset --hard`, or destructive commands.
  - Refuses to commit during conflicts, detached HEAD, merges/rebases/cherry-picks/reverts, or unrelated staged changes.
  - Respects `.gitignore` and blocks sensitive files (`.env`, `.env.*`, `.ssh/`, `id_rsa`, `id_ed25519`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `credentials.json`, `secrets.json`, `secrets.yaml`, `secrets.yml`).

## Prerequisites & Manual GitHub Setup

AutoPush only manages **subsequent changes** after you set up Git and push your repository to GitHub manually.

### 1. Required Initial Setup (One-Time Per Repository)

Before AutoPush activates for a folder, all four repository prerequisites must pass:

1. **Git repository initialized** in the workspace (`git init`).
2. **At least one initial commit** exists (`HEAD`).
3. **`origin` remote points to GitHub** over HTTPS (`https://github.com/<username>/<repo>.git`) or SSH (`git@github.com:<username>/<repo>.git`). Non-GitHub remotes and local folder remotes remain blocked in **Setup Required** state.
4. **Upstream tracking branch configured** via your first manual push (`git push -u origin <branch>`).

If you are starting a brand-new project folder:

```bash
git init
git branch -M main
git add README.md
git commit -m "Initial commit"
git remote add origin https://github.com/<username>/<repo>.git
git push -u origin main
```

Also make sure your Git author identity is configured (`git config user.name` and `git config user.email`) and your push credentials work (Git Credential Manager for HTTPS or SSH keys). Once those steps complete, open the **AutoPush Dashboard** (`AutoPush: Open Dashboard`) and confirm the **Setup Readiness** card shows **Ready** (or click **Verify Setup**).

### 2. Enable Auto Sync After Setup

Automatic synchronization stays **OFF by default** (`autopush.autoSync: false`) and cannot be enabled while setup is incomplete. After **Setup Readiness** shows **Ready**, opt in using either method:

- Flip the **Automatic synchronization** switch in the AutoPush Dashboard, or
- Run `AutoPush: Toggle Automatic Sync` from the Command Palette.

### 3. Ollama & Gemma 3 4B (Local AI Commit Messages)
1. Install [Ollama](https://ollama.com/) on your machine.
2. Pull the default model:
   ```bash
   ollama pull gemma3:4b
   ```
3. Ensure the local Ollama server is running (default: `http://127.0.0.1:11434`):
   ```bash
   ollama serve
   ```
> **Note**: If Ollama is stopped or unreachable, AutoPush still commits and pushes using a safe fallback message (`chore: update N project file(s)`).

## Intelligent Change Validation

Before staging or committing changes, AutoPush analyzes modified files (HTML, CSS, JavaScript/TypeScript, Python, JSON, Markdown, and generic/binary diffs):

- **VALID**: Syntax and structural checks pass with no suspicious patterns. Eligible for automatic and manual sync.
- **NEEDS_REVIEW**: Large deletions, blank/whitespace-only edits, ambiguous changes, or TypeScript/JSX files without local `typescript` compiler tooling available. Automatic sync pauses with your edits intact until you inspect and click **Approve** in the Dashboard **Change Validation** section.
- **REJECTED**: Broken syntax, suspicious random/repeated text, or detected secret/token patterns. Synchronization pauses and **your local files are never deleted or discarded**; fix the file to continue.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`):

- `AutoPush: Open Dashboard` — Open the AutoPush dashboard panel.
- `AutoPush: Toggle Automatic Sync` — Enable or disable automatic synchronization for the workspace.
- `AutoPush: Sync Now` — Manually commit and push unstaged changes or retry a pending push.
- `AutoPush: Show Status` — Show current AutoPush status and open the `AutoPush` Output channel.

## Extension Settings

This extension contributes the following settings:

| Setting | Default | Description |
| --- | --- | --- |
| `autopush.autoSync` | `false` | Enable automatic commit and push. |
| `autopush.debounceSeconds` | `10` | Quiet period in seconds before automatic synchronization (`3`–`120`). |
| `autopush.ollamaUrl` | `http://127.0.0.1:11434` | Local Ollama server URL. |
| `autopush.ollamaModel` | `gemma3:4b` | Local AI model used to generate commit messages. |

## Known Limitations

- Targets the first open workspace folder (`workspaceFolders[0]`) and pushes to the `origin` remote.
- Automatic sync is disabled by default (`autopush.autoSync: false`); enable it per workspace via the status bar, dashboard switch, or command palette.
