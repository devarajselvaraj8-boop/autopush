"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const fs = __importStar(require("node:fs"));
const http = __importStar(require("node:http"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const node_child_process_1 = require("node:child_process");
const Module = require("module");
const mockState = {
    config: {
        autoSync: true,
        debounceSeconds: 0.1,
        ollamaUrl: "http://127.0.0.1:19999",
        ollamaModel: "gemma3:4b"
    },
    workspaceFolders: undefined,
    commands: new Map(),
    executedCommands: [],
    watcherHandlers: { change: [], create: [], delete: [] },
    folderChangeHandlers: [],
    configChangeHandlers: [],
    messages: { info: [], warn: [], error: [] },
    nextPromptAnswer: "Yes, Sync",
    outputLines: [],
    statusBar: null,
    webviewPanel: null
};
const vscodeMock = {
    ViewColumn: { One: 1, Two: 2, Three: 3 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
    ThemeColor: class ThemeColor {
        id;
        constructor(id) {
            this.id = id;
        }
    },
    RelativePattern: class RelativePattern {
        base;
        pattern;
        constructor(base, pattern) {
            this.base = base;
            this.pattern = pattern;
        }
    },
    Uri: {
        file: (p) => ({ fsPath: path.resolve(p), path: p })
    },
    workspace: {
        get workspaceFolders() {
            return mockState.workspaceFolders;
        },
        getConfiguration() {
            return {
                get(key, def) {
                    return mockState.config[key] !== undefined
                        ? mockState.config[key]
                        : def;
                },
                async update(key, val) {
                    mockState.config[key] = val;
                    mockState.configChangeHandlers.forEach(fn => fn({ affectsConfiguration: (section) => section === "autopush" }));
                }
            };
        },
        createFileSystemWatcher() {
            return {
                onDidChange: (fn) => mockState.watcherHandlers.change.push(fn),
                onDidCreate: (fn) => mockState.watcherHandlers.create.push(fn),
                onDidDelete: (fn) => mockState.watcherHandlers.delete.push(fn),
                dispose() { }
            };
        },
        onDidChangeWorkspaceFolders(fn) {
            mockState.folderChangeHandlers.push(fn);
            return { dispose() { } };
        },
        onDidChangeConfiguration(fn) {
            mockState.configChangeHandlers.push(fn);
            return { dispose() { } };
        }
    },
    window: {
        activeTextEditor: undefined,
        createOutputChannel(name) {
            return {
                name,
                appendLine(line) { mockState.outputLines.push(line); },
                show() { },
                dispose() { }
            };
        },
        createStatusBarItem() {
            const item = {
                text: "",
                tooltip: "",
                command: "",
                backgroundColor: undefined,
                show() { },
                dispose() { }
            };
            mockState.statusBar = item;
            return item;
        },
        createWebviewPanel() {
            const state = {
                html: "",
                postedMessages: [],
                receiveHandlers: [],
                disposeHandlers: [],
                revealed: false,
                disposed: false,
                sendFromWebview(msg) {
                    this.receiveHandlers.forEach(h => h(msg));
                }
            };
            mockState.webviewPanel = state;
            return {
                webview: {
                    cspSource: "vscode-webview://mock",
                    get html() {
                        return state.html;
                    },
                    set html(val) {
                        state.html = val;
                    },
                    async postMessage(msg) {
                        state.postedMessages.push(msg);
                        return true;
                    },
                    onDidReceiveMessage(fn) {
                        state.receiveHandlers.push(fn);
                        return { dispose() { } };
                    }
                },
                onDidDispose(fn) {
                    state.disposeHandlers.push(fn);
                    return { dispose() { } };
                },
                reveal() {
                    state.revealed = true;
                },
                dispose() {
                    if (!state.disposed) {
                        state.disposed = true;
                        state.disposeHandlers.forEach(h => h());
                    }
                }
            };
        },
        async showInformationMessage(msg, ...items) {
            mockState.messages.info.push(msg);
            if (items.length > 0) {
                if (mockState.onPromptShown) {
                    await mockState.onPromptShown();
                }
                return mockState.nextPromptAnswer;
            }
            return undefined;
        },
        async showWarningMessage(msg) {
            mockState.messages.warn.push(msg);
            return undefined;
        },
        async showErrorMessage(msg) {
            mockState.messages.error.push(msg);
            return undefined;
        }
    },
    commands: {
        registerCommand(name, fn) {
            mockState.commands.set(name, fn);
            return { dispose() { } };
        },
        async executeCommand(command, ...args) {
            mockState.executedCommands.push({ command, args });
        }
    }
};
const origLoad = Module._load;
Module._load = function (request) {
    if (request === "vscode") {
        return vscodeMock;
    }
    return origLoad.apply(this, arguments);
};
// Resolve compiled modules under repo root/out
const repoRootDir = path.resolve(__dirname, "..", "..", "..");
const outDir = path.join(repoRootDir, "out");
const gitService = require(path.join(outDir, "gitService.js"));
const securityService = require(path.join(outDir, "securityService.js"));
const aiService = require(path.join(outDir, "aiService.js"));
const validationService = require(path.join(outDir, "changeValidationService.js"));
const extensionModulePath = path.join(outDir, "extension.js");
const workspaceStates = new Map();
function createWorkspaceState(keyRoot) {
    if (!workspaceStates.has(keyRoot)) {
        workspaceStates.set(keyRoot, new Map());
    }
    const store = workspaceStates.get(keyRoot);
    return {
        get(key, defaultValue) {
            return store.has(key)
                ? JSON.parse(JSON.stringify(store.get(key)))
                : defaultValue;
        },
        async update(key, value) {
            if (value === undefined) {
                store.delete(key);
            }
            else {
                store.set(key, JSON.parse(JSON.stringify(value)));
            }
        }
    };
}
function git(cwd, ...args) {
    return (0, node_child_process_1.execFileSync)("git", args, { cwd, encoding: "utf8" }).trim();
}
function safeRm(dir) {
    try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
    catch {
        // Best-effort cleanup on Windows.
    }
}
const TEST_GITHUB_REMOTE = "https://github.com/test-owner/test-repo.git";
const TEST_OFFLINE_GITHUB_REMOTE = "https://github.com/test-owner/missing-repo.git";
function toGitLocalTarget(dir) {
    return dir.replace(/\\/g, "/");
}
function createTempRepos() {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "autopush-suite-"));
    const remoteDir = path.join(base, "origin.git");
    const workDir = path.join(base, "work");
    fs.mkdirSync(remoteDir);
    (0, node_child_process_1.execFileSync)("git", ["init", "--bare", "-b", "main"], { cwd: remoteDir });
    (0, node_child_process_1.execFileSync)("git", ["init", "-b", "main", workDir]);
    git(workDir, "remote", "add", "origin", TEST_GITHUB_REMOTE);
    git(workDir, "config", `url.${toGitLocalTarget(remoteDir)}.insteadOf`, TEST_GITHUB_REMOTE);
    git(workDir, "config", `url.${toGitLocalTarget(path.join(base, "missing.git"))}.insteadOf`, TEST_OFFLINE_GITHUB_REMOTE);
    git(workDir, "config", "user.name", "Test User");
    git(workDir, "config", "user.email", "test@example.com");
    fs.writeFileSync(path.join(workDir, ".gitignore"), "node_modules/\n*.log\nignored_dir/\n.env\n.env.*\n!.env.example\n");
    fs.writeFileSync(path.join(workDir, "README.md"), "# Test Repo\n");
    git(workDir, "add", ".");
    git(workDir, "commit", "-m", "initial commit");
    git(workDir, "push", "-u", "origin", "main");
    return {
        base,
        remoteDir,
        workDir,
        githubRemote: TEST_GITHUB_REMOTE,
        offlineGithubRemote: TEST_OFFLINE_GITHUB_REMOTE
    };
}
function activateExtension(workDir) {
    delete require.cache[extensionModulePath];
    mockState.workspaceFolders = workDir
        ? [{ uri: { fsPath: workDir }, name: "work", index: 0 }]
        : undefined;
    mockState.commands.clear();
    mockState.executedCommands = [];
    mockState.watcherHandlers = { change: [], create: [], delete: [] };
    mockState.folderChangeHandlers = [];
    mockState.configChangeHandlers = [];
    mockState.messages = { info: [], warn: [], error: [] };
    mockState.nextPromptAnswer = "Yes, Sync";
    mockState.onPromptShown = undefined;
    mockState.outputLines = [];
    mockState.webviewPanel = null;
    const ext = require(extensionModulePath);
    ext.activate({
        subscriptions: [],
        workspaceState: createWorkspaceState(workDir ?? "__none__")
    });
    return ext;
}
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
async function waitUntil(predicate, timeoutMs = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (predicate()) {
            return;
        }
        await sleep(30);
    }
    throw new Error("Timed out waiting for condition");
}
let aiDelayMs = 0;
let fastAiServer;
let fastAiUrl = "";
node_test_1.default.before(async () => {
    fastAiServer = http.createServer((req, res) => {
        setTimeout(() => {
            res.writeHead(200, { "Content-Type": "application/json" });
            if (req.url === "/api/tags") {
                res.end(JSON.stringify({
                    models: [{ name: "gemma3:4b" }, { name: "gemma3:latest" }]
                }));
                return;
            }
            res.end(JSON.stringify({ message: { content: "feat: automated sync update" } }));
        }, aiDelayMs);
    });
    await new Promise(resolve => fastAiServer.listen(0, "127.0.0.1", () => resolve()));
    const address = fastAiServer.address();
    fastAiUrl = `http://127.0.0.1:${address.port}`;
    mockState.config.ollamaUrl = fastAiUrl;
});
node_test_1.default.after(() => {
    fastAiServer.close();
});
(0, node_test_1.default)("securityService blocks secrets, traversal, and .gitignore entries while allowing tracked files", () => {
    const { base, workDir } = createTempRepos();
    try {
        strict_1.default.equal(securityService.isSensitivePath(".env"), true);
        strict_1.default.equal(securityService.isSensitivePath("config/.env.production"), true);
        strict_1.default.equal(securityService.isSensitivePath(".ssh/id_ed25519"), true);
        strict_1.default.equal(securityService.isSensitivePath("keys/server.pem"), true);
        strict_1.default.equal(securityService.isSensitivePath("credentials.json"), true);
        strict_1.default.equal(securityService.isSensitivePath("src/index.ts"), false);
        const outsideFile = path.join(base, "outside.txt");
        const safe = securityService.getSafeRelativePaths(workDir, [
            outsideFile,
            path.join(workDir, ".env"),
            path.join(workDir, ".ssh", "id_rsa"),
            path.join(workDir, "src", "app.ts")
        ]);
        strict_1.default.deepEqual(safe, ["src/app.ts"]);
        fs.writeFileSync(path.join(workDir, "tracked.log"), "kept\n");
        git(workDir, "add", "-f", "tracked.log");
        git(workDir, "commit", "-m", "track log");
        fs.writeFileSync(path.join(workDir, "ignored.log"), "skip\n");
        fs.writeFileSync(path.join(workDir, "app.ts"), "export {};\n");
        const filtered = securityService.filterGitIgnoredPaths(workDir, [
            "tracked.log",
            "ignored.log",
            "app.ts",
            "ignored_dir/temp.txt"
        ]);
        strict_1.default.deepEqual(filtered, ["tracked.log", "app.ts"]);
    }
    finally {
        safeRm(base);
    }
});
(0, node_test_1.default)("gitService handles new, modified, deleted files and skips ephemeral/empty dir paths", async () => {
    const { base, workDir } = createTempRepos();
    try {
        const created = path.join(workDir, "new.txt");
        fs.writeFileSync(created, "hello\n");
        const unstaged1 = await gitService.getUnstagedFiles(workDir);
        strict_1.default.ok(unstaged1.includes(path.resolve(created)));
        const res1 = await gitService.syncFiles(workDir, [created]);
        strict_1.default.equal(res1.pushed, true);
        fs.appendFileSync(created, "world\n");
        const res2 = await gitService.syncFiles(workDir, [created]);
        strict_1.default.equal(res2.pushed, true);
        fs.unlinkSync(created);
        const unstagedDel = await gitService.getUnstagedFiles(workDir);
        strict_1.default.ok(unstagedDel.includes(path.resolve(created)));
        const res3 = await gitService.syncFiles(workDir, [created]);
        strict_1.default.equal(res3.pushed, true);
        fs.mkdirSync(path.join(workDir, "empty-dir"));
        await strict_1.default.rejects(() => gitService.syncFiles(workDir, [
            path.join(workDir, "empty-dir"),
            path.join(workDir, "never-existed.txt")
        ]), gitService.NoChangesError);
    }
    finally {
        safeRm(base);
    }
});
(0, node_test_1.default)("gitService rejects staged changes (including renames), conflicts, missing remote, and cleans up failed commits", async () => {
    const { base, workDir } = createTempRepos();
    try {
        // Staged rename R should be detected as unrelated staged work
        const autoFile = path.join(workDir, "auto.txt");
        fs.writeFileSync(autoFile, "auto\n");
        git(workDir, "mv", "README.md", "README2.md");
        await strict_1.default.rejects(() => gitService.syncFiles(workDir, [autoFile]), /Unrelated staged changes detected/);
        git(workDir, "reset", "HEAD", "--", "README.md", "README2.md");
        git(workDir, "checkout", "--", "README.md");
        fs.rmSync(path.join(workDir, "README2.md"), { force: true });
        // Failed commit (missing git user.email) must unstage auto.txt cleanly
        git(workDir, "config", "--unset", "user.email");
        git(workDir, "config", "--unset", "user.name");
        const prevHome = process.env.HOME;
        const prevUserProfile = process.env.USERPROFILE;
        const prevGlobalCfg = process.env.GIT_CONFIG_GLOBAL;
        const prevNoSys = process.env.GIT_CONFIG_NOSYSTEM;
        const isolatedHome = path.join(base, "empty-home");
        fs.mkdirSync(isolatedHome);
        process.env.HOME = isolatedHome;
        process.env.USERPROFILE = isolatedHome;
        process.env.GIT_CONFIG_GLOBAL = path.join(isolatedHome, "empty.gitconfig");
        process.env.GIT_CONFIG_NOSYSTEM = "1";
        try {
            await strict_1.default.rejects(() => gitService.syncFiles(workDir, [autoFile]));
        }
        finally {
            process.env.HOME = prevHome;
            process.env.USERPROFILE = prevUserProfile;
            if (prevGlobalCfg === undefined) {
                delete process.env.GIT_CONFIG_GLOBAL;
            }
            else {
                process.env.GIT_CONFIG_GLOBAL = prevGlobalCfg;
            }
            if (prevNoSys === undefined) {
                delete process.env.GIT_CONFIG_NOSYSTEM;
            }
            else {
                process.env.GIT_CONFIG_NOSYSTEM = prevNoSys;
            }
        }
        const statusAfterFailedCommit = git(workDir, "status", "--porcelain");
        strict_1.default.equal(statusAfterFailedCommit, "?? auto.txt");
        git(workDir, "config", "user.name", "Test User");
        git(workDir, "config", "user.email", "test@example.com");
        // Missing remote
        git(workDir, "remote", "remove", "origin");
        await strict_1.default.rejects(() => gitService.syncFiles(workDir, [autoFile]), /No origin remote configured/);
    }
    finally {
        safeRm(base);
    }
});
(0, node_test_1.default)("retryPendingPush detects branch change, remote divergence, manual push, and recovers cleanly", async () => {
    const { base, remoteDir, workDir, githubRemote, offlineGithubRemote } = createTempRepos();
    try {
        git(workDir, "remote", "set-url", "origin", offlineGithubRemote);
        const f = path.join(workDir, "feature.txt");
        fs.writeFileSync(f, "v1\n");
        let capturedPending;
        try {
            await gitService.syncFiles(workDir, [f]);
            strict_1.default.fail("Expected PushFailedError");
        }
        catch (err) {
            strict_1.default.ok(err instanceof gitService.PushFailedError);
            capturedPending = err.pendingPush;
        }
        git(workDir, "remote", "set-url", "origin", githubRemote);
        // 1. Branch change blocks push safely
        git(workDir, "checkout", "-b", "other-branch");
        const branchBlocked = await gitService.retryPendingPush(workDir, capturedPending);
        strict_1.default.equal(branchBlocked.status, "blocked");
        strict_1.default.equal(branchBlocked.failureKind, "branch-changed");
        git(workDir, "checkout", "main");
        // 2. Remote divergence blocks push safely without force push
        const work2 = path.join(base, "work2");
        (0, node_child_process_1.execFileSync)("git", ["init", "-b", "main", work2]);
        git(work2, "remote", "add", "origin", remoteDir);
        git(work2, "fetch", "origin", "main");
        git(work2, "checkout", "-B", "main", "origin/main");
        git(work2, "config", "user.name", "Other");
        git(work2, "config", "user.email", "other@example.com");
        fs.writeFileSync(path.join(work2, "remote.txt"), "remote\n");
        git(work2, "add", ".");
        git(work2, "commit", "-m", "remote ahead");
        git(work2, "push", "origin", "main");
        const diverged = await gitService.retryPendingPush(workDir, capturedPending);
        strict_1.default.equal(diverged.status, "blocked");
        strict_1.default.equal(diverged.failureKind, "diverged");
        // 3. After rebasing onto origin/main, retry pushes existing work cleanly
        git(workDir, "pull", "--rebase", "origin", "main");
        const newHead = git(workDir, "rev-parse", "HEAD");
        const updatedPending = { ...capturedPending, commitHash: newHead };
        const pushed = await gitService.retryPendingPush(workDir, updatedPending);
        strict_1.default.equal(pushed.status, "pushed");
        strict_1.default.equal(git(remoteDir, "rev-parse", "main"), newHead);
        // 4. Subsequent check sees commit is already pushed
        const already = await gitService.retryPendingPush(workDir, updatedPending);
        strict_1.default.equal(already.status, "already-pushed");
    }
    finally {
        safeRm(base);
    }
});
(0, node_test_1.default)("aiService falls back cleanly when Ollama is stopped", async () => {
    mockState.config.ollamaUrl = "http://127.0.0.1:19999";
    try {
        const msg = await aiService.generateCommitMessage("+ const a = 1;", ["a.ts"]);
        strict_1.default.equal(msg, "chore: update 1 project file(s)");
    }
    finally {
        mockState.config.ollamaUrl = fastAiUrl;
    }
});
(0, node_test_1.default)("extension queues changes arriving during active sync and persists pending push across restarts", async () => {
    const { base, remoteDir, workDir, githubRemote, offlineGithubRemote } = createTempRepos();
    mockState.config.autoSync = true;
    mockState.config.debounceSeconds = 0.12;
    aiDelayMs = 450;
    let ext = activateExtension(workDir);
    try {
        await waitUntil(() => mockState.statusBar?.text.includes("AutoPush: ON") === true, 10000);
        const f1 = path.join(workDir, "one.txt");
        const f2 = path.join(workDir, "two.txt");
        fs.writeFileSync(f1, "1\n");
        mockState.watcherHandlers.create.forEach(h => h(vscodeMock.Uri.file(f1)));
        await sleep(220); // sync1 active in flight; re-edit f1 AND create f2
        fs.writeFileSync(f1, "1-edited\n");
        fs.writeFileSync(f2, "2\n");
        mockState.watcherHandlers.change.forEach(h => h(vscodeMock.Uri.file(f1)));
        mockState.watcherHandlers.create.forEach(h => h(vscodeMock.Uri.file(f2)));
        await waitUntil(() => git(workDir, "status", "--porcelain") === "" && !mockState.statusBar?.text.includes("Syncing"), 15000);
        strict_1.default.equal(mockState.messages.error.length, 0);
        strict_1.default.equal(git(remoteDir, "rev-parse", "main"), git(workDir, "rev-parse", "HEAD"));
        // Now fail a push, restart extension, and verify automatic recovery without duplicate commits
        aiDelayMs = 0;
        git(workDir, "remote", "set-url", "origin", offlineGithubRemote);
        const f3 = path.join(workDir, "three.txt");
        fs.writeFileSync(f3, "3\n");
        mockState.watcherHandlers.create.forEach(h => h(vscodeMock.Uri.file(f3)));
        await waitUntil(() => mockState.messages.error.length > 0 && !mockState.statusBar?.text.includes("Syncing"), 15000);
        const commitsBeforeRestart = git(workDir, "rev-list", "--count", "HEAD");
        const localHeadBeforeRestart = git(workDir, "rev-parse", "HEAD");
        ext.deactivate();
        git(workDir, "remote", "set-url", "origin", githubRemote);
        ext = activateExtension(workDir);
        await waitUntil(() => git(remoteDir, "rev-parse", "main") === localHeadBeforeRestart && !mockState.statusBar?.text.includes("Syncing"), 15000);
        strict_1.default.equal(git(workDir, "rev-list", "--count", "HEAD"), commitsBeforeRestart);
    }
    finally {
        aiDelayMs = 0;
        ext.deactivate();
        safeRm(base);
    }
});
(0, node_test_1.default)("extension commands handle syncNow race prevention, toggle, showStatus, missing repo, and workspace closure", async () => {
    const { base, workDir } = createTempRepos();
    const emptyFolder = path.join(base, "non-git");
    fs.mkdirSync(emptyFolder);
    mockState.config.autoSync = true;
    mockState.config.debounceSeconds = 0.08;
    const ext = activateExtension(workDir);
    try {
        await waitUntil(() => mockState.statusBar?.text.includes("AutoPush: ON") === true, 5000);
        // Existing commands work
        await mockState.commands.get("autopush.showStatus")();
        strict_1.default.ok(mockState.messages.info.some(m => m.includes("AutoPush: Enabled")));
        // Race prevention: if automaticSync runs while syncNow confirmation dialog is open, syncNow aborts cleanly
        aiDelayMs = 300;
        const f = path.join(workDir, "race.txt");
        fs.writeFileSync(f, "race\n");
        mockState.onPromptShown = async () => {
            mockState.watcherHandlers.create.forEach(h => h(vscodeMock.Uri.file(f)));
            await waitUntil(() => mockState.statusBar?.text.includes("Syncing") === true, 5000);
        };
        await mockState.commands.get("autopush.syncNow")();
        aiDelayMs = 0;
        strict_1.default.ok(mockState.messages.warn.some(m => m.includes("already synchronizing")));
        await waitUntil(() => !mockState.statusBar?.text.includes("Syncing"), 10000);
        // Toggle disables autoSync cleanly
        await mockState.commands.get("autopush.toggle")();
        strict_1.default.equal(mockState.config.autoSync, false);
        // Switch to non-git workspace folder
        mockState.workspaceFolders = [{ uri: { fsPath: emptyFolder }, name: "non-git", index: 0 }];
        mockState.folderChangeHandlers.forEach(h => h());
        await waitUntil(() => mockState.statusBar?.text.includes("No Repo") === true, 5000);
        // Close workspace folder cleanly
        mockState.workspaceFolders = undefined;
        mockState.folderChangeHandlers.forEach(h => h());
        await sleep(50);
        strict_1.default.equal(mockState.statusBar?.text, "$(sync) AutoPush: OFF");
    }
    finally {
        ext.deactivate();
        safeRm(base);
    }
});
(0, node_test_1.default)("dashboard snapshot and diff inspection expose real changes while excluding sensitive files", async () => {
    const { base, workDir } = createTempRepos();
    const emptyFolder = path.join(base, "not-git");
    fs.mkdirSync(emptyFolder);
    try {
        const missingRepoSnapshot = await gitService.getDashboardSnapshot(emptyFolder);
        strict_1.default.equal(missingRepoSnapshot.isGitRepo, false);
        fs.writeFileSync(path.join(workDir, ".env.local"), "TOKEN=secret\n");
        fs.writeFileSync(path.join(workDir, "added.ts"), "export const val = 1;\n");
        fs.appendFileSync(path.join(workDir, "README.md"), "\nUpdated line\n");
        const snapshot = await gitService.getDashboardSnapshot(workDir);
        strict_1.default.equal(snapshot.isGitRepo, true);
        strict_1.default.equal(snapshot.branch, "main");
        strict_1.default.equal(snapshot.hasRemote, true);
        strict_1.default.equal(snapshot.counts.added, 1);
        strict_1.default.equal(snapshot.counts.modified, 1);
        strict_1.default.equal(snapshot.counts.deleted, 0);
        strict_1.default.equal(snapshot.counts.protected, 1);
        strict_1.default.ok(snapshot.files.some(f => f.relativePath === ".env.local" && f.protected));
        const diff = await gitService.getDiffForFiles(workDir, [
            path.join(workDir, ".env.local"),
            path.join(workDir, "added.ts"),
            path.join(workDir, "README.md")
        ]);
        strict_1.default.equal(diff.files.length, 2);
        strict_1.default.ok(!diff.files.some(f => f.relativePath.includes(".env")));
        strict_1.default.ok(diff.totalAdditions >= 2);
        strict_1.default.ok(diff.combinedDiff.includes("export const val = 1;"));
        const ollama = await aiService.getOllamaStatus();
        strict_1.default.equal(ollama.connected, true);
        strict_1.default.ok(ollama.availableModels.includes("gemma3:4b"));
    }
    finally {
        safeRm(base);
    }
});
(0, node_test_1.default)("dashboard Webview handles state, diff preview, AI draft generation, custom commit/push, and push retry", async () => {
    const { base, remoteDir, workDir, githubRemote, offlineGithubRemote } = createTempRepos();
    mockState.config.autoSync = false;
    mockState.config.ollamaUrl = fastAiUrl;
    const ext = activateExtension(workDir);
    try {
        await waitUntil(() => mockState.statusBar?.text.includes("AutoPush: OFF") === true, 5000);
        const openCmd = mockState.commands.get("autopush.openDashboard");
        strict_1.default.ok(openCmd, "autopush.openDashboard command must be registered");
        openCmd();
        const panel = mockState.webviewPanel;
        strict_1.default.ok(panel, "WebviewPanel should be created");
        strict_1.default.ok(panel.html.includes("Content-Security-Policy"));
        strict_1.default.ok(panel.html.includes("Changed Files") && panel.html.includes("Commit Message") && panel.html.includes("Recent Activity"));
        strict_1.default.ok(!panel.html.includes("DEMO DATA"));
        const scriptMatch = panel.html.match(/<script[^>]*>([\s\S]*)<\/script>/);
        strict_1.default.ok(scriptMatch, "Webview HTML should contain script tag");
        new Function(scriptMatch[1]);
        const newFile = path.join(workDir, "dashboard-test.ts");
        fs.writeFileSync(newFile, "export const ok = true;\n");
        panel.sendFromWebview({ type: "ready" });
        await waitUntil(() => panel.postedMessages.some((m) => m.type === "state" && m.payload.git.counts.added === 1));
        panel.sendFromWebview({ type: "requestDiff", files: [newFile] });
        await waitUntil(() => panel.postedMessages.some((m) => m.type === "diff" && m.payload.files.length === 1));
        panel.sendFromWebview({ type: "generateCommitMessage", files: [newFile] });
        await waitUntil(() => panel.postedMessages.some((m) => m.type === "commitDraft" && m.payload.message === "feat: automated sync update"));
        // User edits commit message and clicks Approve and Sync
        panel.sendFromWebview({
            type: "commitAndPush",
            files: [newFile],
            message: "feat: add dashboard test module"
        });
        await waitUntil(() => panel.postedMessages.some((m) => m.type === "actionResult" && m.payload.action === "commitAndPush" && m.payload.ok === true));
        strict_1.default.equal(git(workDir, "log", "-1", "--pretty=%s"), "feat: add dashboard test module");
        strict_1.default.equal(git(remoteDir, "rev-parse", "main"), git(workDir, "rev-parse", "HEAD"));
        // Verify toggleAutoSync updates setting
        panel.sendFromWebview({ type: "toggleAutoSync", enabled: true });
        await waitUntil(() => mockState.config.autoSync === true);
        // Simulate failed push via dashboard Sync Now, then Retry Push after restoring remote
        git(workDir, "remote", "set-url", "origin", offlineGithubRemote);
        const failFile = path.join(workDir, "retry-ui.ts");
        fs.writeFileSync(failFile, "export const retry = 1;\n");
        const prevPostedLen = panel.postedMessages.length;
        panel.sendFromWebview({ type: "syncNow" });
        await waitUntil(() => panel.postedMessages.slice(prevPostedLen).some((m) => m.type === "actionResult" && m.payload.ok === false));
        const commitsBeforeRetry = git(workDir, "rev-list", "--count", "HEAD");
        git(workDir, "remote", "set-url", "origin", githubRemote);
        const beforeRetryLen = panel.postedMessages.length;
        panel.sendFromWebview({ type: "retryPush" });
        await waitUntil(() => panel.postedMessages.slice(beforeRetryLen).some((m) => m.type === "actionResult" && m.payload.action === "retryPush" && m.payload.ok === true));
        strict_1.default.equal(git(remoteDir, "rev-parse", "main"), git(workDir, "rev-parse", "HEAD"));
        strict_1.default.equal(git(workDir, "rev-list", "--count", "HEAD"), commitsBeforeRetry);
        // Verify openSettings command
        panel.sendFromWebview({ type: "openSettings" });
        await waitUntil(() => mockState.executedCommands.some(c => c.command === "workbench.action.openSettings" && c.args[0] === "autopush"));
    }
    finally {
        ext.deactivate();
        safeRm(base);
    }
});
(0, node_test_1.default)("unstageAllChanges and includeStaged recover cleanly while still blocking sensitive staged files", async () => {
    const { base, remoteDir, workDir } = createTempRepos();
    const emptyRepoBase = fs.mkdtempSync(path.join(os.tmpdir(), "autopush-unborn-"));
    try {
        // 1. Fresh repo without HEAD: unstageAllChanges preserves working files safely
        (0, node_child_process_1.execFileSync)("git", ["init", "-b", "main", emptyRepoBase]);
        fs.writeFileSync(path.join(emptyRepoBase, "init.txt"), "hello\n");
        git(emptyRepoBase, "add", "init.txt");
        const unbornUnstaged = await gitService.unstageAllChanges(emptyRepoBase);
        strict_1.default.deepEqual(unbornUnstaged, ["init.txt"]);
        strict_1.default.equal(git(emptyRepoBase, "status", "--porcelain"), "?? init.txt");
        strict_1.default.equal(fs.readFileSync(path.join(emptyRepoBase, "init.txt"), "utf8"), "hello\n");
        // 2. Normal repo with staged + unstaged files: snapshot lists stagedFiles & blocks sensitive staged commit
        const stagedFile = path.join(workDir, "staged.txt");
        const extraFile = path.join(workDir, "extra.txt");
        fs.writeFileSync(stagedFile, "from index\n");
        fs.writeFileSync(extraFile, "from working tree\n");
        git(workDir, "add", "staged.txt");
        const snap = await gitService.getDashboardSnapshot(workDir);
        strict_1.default.equal(snap.hasUnrelatedStaged, true);
        strict_1.default.deepEqual(snap.stagedFiles, ["staged.txt"]);
        strict_1.default.equal(snap.hasStagedSensitive, false);
        // Include staged + working file together when explicitly requested
        const combinedRes = await gitService.syncFiles(workDir, [extraFile], "feat: commit staged and selected", {
            includeStaged: true
        });
        strict_1.default.equal(combinedRes.pushed, true);
        strict_1.default.equal(git(workDir, "status", "--porcelain"), "");
        strict_1.default.equal(git(remoteDir, "rev-parse", "main"), git(workDir, "rev-parse", "HEAD"));
        // Sensitive staged file (.env) MUST still be rejected even with includeStaged: true
        fs.writeFileSync(path.join(workDir, ".env"), "SECRET=123\n");
        git(workDir, "add", "-f", ".env");
        const sensitiveSnap = await gitService.getDashboardSnapshot(workDir);
        strict_1.default.equal(sensitiveSnap.hasStagedSensitive, true);
        await strict_1.default.rejects(() => gitService.syncFiles(workDir, [], "chore: should fail", { includeStaged: true }), /Sensitive file staged/);
        // unstageAllChanges removes .env from index without deleting .env on disk
        const removedFromIndex = await gitService.unstageAllChanges(workDir);
        strict_1.default.deepEqual(removedFromIndex, [".env"]);
        strict_1.default.equal(fs.existsSync(path.join(workDir, ".env")), true);
        // Dashboard controller unstageAll action clears staged state & lastError
        const modFile = path.join(workDir, "ui-unstaged.txt");
        fs.writeFileSync(modFile, "staged via user\n");
        git(workDir, "add", "ui-unstaged.txt");
        mockState.config.autoSync = false;
        const ext = activateExtension(workDir);
        try {
            const openCmd = mockState.commands.get("autopush.openDashboard");
            openCmd();
            const panel = mockState.webviewPanel;
            panel.sendFromWebview({ type: "ready" });
            await waitUntil(() => panel.postedMessages.some((m) => m.type === "state" && m.payload.git.hasUnrelatedStaged === true), 15000);
            const beforeUnstage = panel.postedMessages.length;
            panel.sendFromWebview({ type: "unstageAll" });
            await waitUntil(() => {
                const slice = panel.postedMessages.slice(beforeUnstage);
                return slice.some((m) => m.type === "actionResult" && m.payload.action === "unstageAll" && m.payload.ok === true);
            }, 15000);
            strict_1.default.equal(git(workDir, "status", "--porcelain"), "?? ui-unstaged.txt");
        }
        finally {
            ext.deactivate();
        }
    }
    finally {
        safeRm(base);
        safeRm(emptyRepoBase);
    }
});
(0, node_test_1.default)("changeValidationService validates HTML, CSS, JS, JSON, Markdown, generic files, secrets, empty changes, and large deletions", async () => {
    const { base, workDir } = createTempRepos();
    try {
        // Seed files in repo first for modification/deletion diff tests
        const longFile = path.join(workDir, "long.txt");
        fs.writeFileSync(longFile, Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join("\n") + "\n");
        const modTarget = path.join(workDir, "mod.txt");
        fs.writeFileSync(modTarget, "initial line\n");
        git(workDir, "add", ".");
        git(workDir, "commit", "-m", "seed validation baseline");
        // 1. Valid HTML + custom elements + unusual legitimate text
        const validHtmlPath = path.join(workDir, "valid.html");
        fs.writeFileSync(validHtmlPath, `<!DOCTYPE html>\n<html lang="en">\n<body>\n  <my-custom-card data-mode="fast">\n    <h1>Krzysztof &amp; PostgreSQL OAuth2 sync</h1>\n    <p>Café résumé 🎉 status: 5 &lt; 10</p>\n  </my-custom-card>\n</body>\n</html>\n`);
        const resValidHtml = await validationService.validateFileChange(workDir, "valid.html", "added", true);
        strict_1.default.equal(resValidHtml.outcome, "VALID");
        strict_1.default.equal(resValidHtml.semanticValidated, true);
        // 2. Random keyboard mash text in HTML -> REJECTED
        const randomHtmlPath = path.join(workDir, "random.html");
        fs.writeFileSync(randomHtmlPath, `<!DOCTYPE html>\n<html><body><p>asdfghjklqwe zxcvbnm</p></body></html>\n`);
        const resRandomHtml = await validationService.validateFileChange(workDir, "random.html", "added", true);
        strict_1.default.equal(resRandomHtml.outcome, "REJECTED");
        // 3. Invalid HTML syntax (mismatched / unclosed tags) -> REJECTED
        const invalidHtmlPath = path.join(workDir, "broken.html");
        fs.writeFileSync(invalidHtmlPath, `<div><span>unclosed mismatch</div>\n`);
        const resInvalidHtml = await validationService.validateFileChange(workDir, "broken.html", "added", true);
        strict_1.default.equal(resInvalidHtml.outcome, "REJECTED");
        // 4. Valid CSS & Invalid CSS
        const validCssPath = path.join(workDir, "styles.css");
        fs.writeFileSync(validCssPath, `:root { --accent: #1f6feb; }\n@media (max-width: 600px) {\n  .btn { color: var(--accent); padding: 4px 8px; }\n}\n`);
        const resValidCss = await validationService.validateFileChange(workDir, "styles.css", "added", true);
        strict_1.default.equal(resValidCss.outcome, "VALID");
        const invalidCssPath = path.join(workDir, "broken.css");
        fs.writeFileSync(invalidCssPath, `.btn { color red; }\n`);
        const resInvalidCss = await validationService.validateFileChange(workDir, "broken.css", "added", true);
        strict_1.default.equal(resInvalidCss.outcome, "REJECTED");
        // 5. Valid JS vs JavaScript syntax error -> VALID vs REJECTED
        const validJsPath = path.join(workDir, "ok.js");
        fs.writeFileSync(validJsPath, `export function greet(name) { return "Hi " + name; }\n`);
        const resValidJs = await validationService.validateFileChange(workDir, "ok.js", "added", true);
        strict_1.default.equal(resValidJs.outcome, "VALID");
        const badJsPath = path.join(workDir, "syntax-error.js");
        fs.writeFileSync(badJsPath, `const broken = (;\n`);
        const resBadJs = await validationService.validateFileChange(workDir, "syntax-error.js", "added", true);
        strict_1.default.equal(resBadJs.outcome, "REJECTED");
        // 6. Valid JSON & Malformed JSON
        const validJsonPath = path.join(workDir, "data.json");
        fs.writeFileSync(validJsonPath, `{"name": "autopush", "ok": true}\n`);
        const resValidJson = await validationService.validateFileChange(workDir, "data.json", "added", true);
        strict_1.default.equal(resValidJson.outcome, "VALID");
        const badJsonPath = path.join(workDir, "broken.json");
        fs.writeFileSync(badJsonPath, `{"name": "autopush", }\n`);
        const resBadJson = await validationService.validateFileChange(workDir, "broken.json", "added", true);
        strict_1.default.equal(resBadJson.outcome, "REJECTED");
        // 7. Markdown suspicious accidental text vs clean Markdown
        const cleanMdPath = path.join(workDir, "NOTES.md");
        fs.writeFileSync(cleanMdPath, `# Architecture\n\n- Supports HTML and CSS validation.\n`);
        strict_1.default.equal((await validationService.validateFileChange(workDir, "NOTES.md", "added", true)).outcome, "VALID");
        const brokenMdPath = path.join(workDir, "BAD.md");
        fs.writeFileSync(brokenMdPath, `# Notes\n\naaaaaaaabbbbbbb\n`);
        strict_1.default.equal((await validationService.validateFileChange(workDir, "BAD.md", "added", true)).outcome, "REJECTED");
        // 8. Unknown file type: conservative check passes without claiming semantic validation
        const unknownPath = path.join(workDir, "custom.cfgxyz");
        fs.writeFileSync(unknownPath, `mode=strict\nretries=3\n`);
        const resUnknown = await validationService.validateFileChange(workDir, "custom.cfgxyz", "added", true);
        strict_1.default.equal(resUnknown.outcome, "VALID");
        strict_1.default.equal(resUnknown.semanticValidated, false);
        strict_1.default.match(resUnknown.primaryReason, /no semantic parser/i);
        // 9. Empty changes -> NEEDS_REVIEW (never pushed automatically)
        const emptyPath = path.join(workDir, "empty.txt");
        fs.writeFileSync(emptyPath, "   \n");
        const resEmpty = await validationService.validateFileChange(workDir, "empty.txt", "added", true);
        strict_1.default.equal(resEmpty.outcome, "NEEDS_REVIEW");
        // 10. Large deletion -> NEEDS_REVIEW
        fs.writeFileSync(longFile, "line 1\n");
        const resLargeDel = await validationService.validateFileChange(workDir, "long.txt", "modified", true);
        strict_1.default.equal(resLargeDel.outcome, "NEEDS_REVIEW");
        strict_1.default.match(resLargeDel.primaryReason, /deletion/i);
        // 11. Secret detection inside tracked source file -> REJECTED
        const secretTsPath = path.join(workDir, "config.ts");
        fs.writeFileSync(secretTsPath, `export const token = "ghp_1234567890abcdef1234567890abcdef";\n`);
        const resSecret = await validationService.validateFileChange(workDir, "config.ts", "added", true);
        strict_1.default.equal(resSecret.outcome, "REJECTED");
        strict_1.default.match(resSecret.primaryReason, /secret|token/i);
    }
    finally {
        safeRm(base);
    }
});
(0, node_test_1.default)("extension validation pauses mixed/rejected batches, handles concurrent edits during validation, enforces approval, and preserves offline push & staged safety", async () => {
    const { base, remoteDir, workDir } = createTempRepos();
    mockState.config.autoSync = true;
    mockState.config.debounceSeconds = 0.08;
    const ext = activateExtension(workDir);
    try {
        await waitUntil(() => mockState.statusBar?.text.includes("AutoPush: ON") === true, 5000);
        // 1. Mixed batch [valid.html, invalid.json] -> MUST pause entire batch (no partial commit!)
        const validHtml = path.join(workDir, "page.html");
        const invalidJson = path.join(workDir, "bad.json");
        fs.writeFileSync(validHtml, `<!DOCTYPE html><html><body><p>Hello world</p></body></html>\n`);
        fs.writeFileSync(invalidJson, `{ broken json }\n`);
        mockState.watcherHandlers.create.forEach(h => {
            h(vscodeMock.Uri.file(validHtml));
            h(vscodeMock.Uri.file(invalidJson));
        });
        await waitUntil(() => mockState.messages.warn.some(m => m.includes("Synchronization paused")), 15000);
        // Local modifications preserved & NO partial commit created!
        strict_1.default.equal(git(workDir, "rev-list", "--count", "HEAD"), "1");
        strict_1.default.equal(fs.existsSync(invalidJson), true);
        // Open dashboard and confirm REJECTED cannot be approved manually
        const openCmd = mockState.commands.get("autopush.openDashboard");
        openCmd();
        const panel = mockState.webviewPanel;
        panel.sendFromWebview({ type: "ready" });
        await waitUntil(() => panel.postedMessages.some((m) => m.type === "state" && m.payload.validation?.rejectedCount === 1), 15000);
        const beforeRejectApprove = panel.postedMessages.length;
        panel.sendFromWebview({ type: "approveAllReview" });
        await waitUntil(() => panel.postedMessages.slice(beforeRejectApprove).some((m) => m.type === "state"));
        // Fix bad.json -> autoSync resumes and commits + pushes whole batch cleanly together!
        mockState.messages.info.length = 0;
        fs.writeFileSync(invalidJson, `{"fixed": true}\n`);
        mockState.watcherHandlers.change.forEach(h => h(vscodeMock.Uri.file(invalidJson)));
        await waitUntil(() => mockState.messages.info.some(m => m.includes("pushed to GitHub")) &&
            !mockState.statusBar?.text.includes("Syncing"), 15000);
        strict_1.default.equal(git(workDir, "status", "--porcelain"), "");
        strict_1.default.equal(git(remoteDir, "rev-parse", "main"), git(workDir, "rev-parse", "HEAD"));
        strict_1.default.equal(git(workDir, "rev-list", "--count", "HEAD"), "2");
        // 2. Large deletion pauses for NEEDS_REVIEW -> user approves in dashboard -> resumes & pushes!
        const bigFile = path.join(workDir, "big.txt");
        fs.writeFileSync(bigFile, Array.from({ length: 35 }, (_, i) => `row ${i}`).join("\n") + "\n");
        git(workDir, "add", "big.txt");
        git(workDir, "commit", "-m", "add big file");
        git(workDir, "push", "origin", "main");
        mockState.messages.warn.length = 0;
        fs.writeFileSync(bigFile, "row 0\n");
        mockState.watcherHandlers.change.forEach(h => h(vscodeMock.Uri.file(bigFile)));
        await waitUntil(() => mockState.messages.warn.some(m => m.includes("Synchronization paused")), 15000);
        strict_1.default.equal(git(workDir, "status", "--porcelain"), "M big.txt");
        // Request state refresh, verify fingerprint approval -> resumes push cleanly
        const beforeStateLen = panel.postedMessages.length;
        panel.sendFromWebview({ type: "refresh" });
        await waitUntil(() => panel.postedMessages.slice(beforeStateLen).some((m) => m.type === "state" && m.payload.validation?.needsReviewCount === 1));
        const reviewState = [...panel.postedMessages.slice(beforeStateLen)]
            .reverse()
            .find((m) => m.type === "state");
        const reviewEntry = reviewState.payload.validation.files.find((f) => f.relativePath === "big.txt");
        strict_1.default.ok(reviewEntry);
        mockState.messages.info.length = 0;
        panel.sendFromWebview({
            type: "approveValidation",
            relativePath: "big.txt",
            fingerprint: reviewEntry.fingerprint
        });
        await waitUntil(() => mockState.messages.info.some(m => m.includes("pushed to GitHub")) &&
            !mockState.statusBar?.text.includes("Syncing"), 15000);
        strict_1.default.equal(git(workDir, "status", "--porcelain"), "");
        strict_1.default.equal(git(remoteDir, "rev-parse", "main"), git(workDir, "rev-parse", "HEAD"));
        // 3. Offline GitHub push with valid change -> commits locally, preserves pendingPush, retries when online!
        const offlineGithubRemote = TEST_OFFLINE_GITHUB_REMOTE;
        const githubRemote = TEST_GITHUB_REMOTE;
        git(workDir, "remote", "set-url", "origin", offlineGithubRemote);
        const offlineOk = path.join(workDir, "offline-ok.css");
        fs.writeFileSync(offlineOk, `.panel { display: flex; }\n`);
        mockState.messages.error.length = 0;
        mockState.watcherHandlers.create.forEach(h => h(vscodeMock.Uri.file(offlineOk)));
        await waitUntil(() => mockState.messages.error.length > 0 && !mockState.statusBar?.text.includes("Syncing"), 8000);
        const localHeadOffline = git(workDir, "rev-parse", "HEAD");
        const commitCountOffline = git(workDir, "rev-list", "--count", "HEAD");
        git(workDir, "remote", "set-url", "origin", githubRemote);
        const beforeRetryLen = panel.postedMessages.length;
        panel.sendFromWebview({ type: "retryPush" });
        await waitUntil(() => panel.postedMessages.slice(beforeRetryLen).some((m) => m.type === "actionResult" && m.payload.action === "retryPush" && m.payload.ok === true), 8000);
        strict_1.default.equal(git(remoteDir, "rev-parse", "main"), localHeadOffline);
        strict_1.default.equal(git(workDir, "rev-list", "--count", "HEAD"), commitCountOffline);
        // 4. Stale approval fingerprint rejection & changes arriving during validation/sync
        const concurrentJs = path.join(workDir, "concurrent.js");
        fs.writeFileSync(concurrentJs, `export const step = 1;\n`);
        aiDelayMs = 450;
        mockState.messages.warn.length = 0;
        mockState.watcherHandlers.create.forEach(h => h(vscodeMock.Uri.file(concurrentJs)));
        await waitUntil(() => mockState.statusBar?.text.includes("Syncing") === true, 5000);
        // Edit concurrent.js with invalid JS syntax while active sync/validation batch is running
        fs.writeFileSync(concurrentJs, `export const step = (;\n`);
        mockState.watcherHandlers.change.forEach(h => h(vscodeMock.Uri.file(concurrentJs)));
        aiDelayMs = 0;
        // The follow-up re-queued batch MUST catch the syntax error and pause instead of committing broken code
        await waitUntil(() => mockState.messages.warn.some(m => m.includes("Synchronization paused")), 12000);
        strict_1.default.match(git(workDir, "status", "--porcelain"), /concurrent\.js/);
        mockState.messages.info.length = 0;
        fs.writeFileSync(concurrentJs, `export const step = 2;\n`);
        mockState.watcherHandlers.change.forEach(h => h(vscodeMock.Uri.file(concurrentJs)));
        await waitUntil(() => mockState.messages.info.some(m => m.includes("pushed to GitHub")) &&
            !mockState.statusBar?.text.includes("Syncing"), 15000);
        strict_1.default.equal(git(workDir, "status", "--porcelain"), "");
        // Direct TOCTOU check: modifying a validated file before git add aborts commit cleanly
        const toctouFile = path.join(workDir, "toctou.js");
        fs.writeFileSync(toctouFile, `export const safe = 1;\n`);
        const toctouBatch = await gitService.resolveValidationBatch(workDir, [toctouFile]);
        const toctouVal = await validationService.validateChangeBatch(workDir, toctouBatch.targets);
        strict_1.default.equal(toctouVal.overallOutcome, "VALID");
        const expectedValidated = new Map(toctouVal.files.map(entry => [
            entry.relativePath,
            { changeType: entry.changeType, fingerprint: entry.fingerprint }
        ]));
        fs.writeFileSync(toctouFile, `export const safe = (;\n`);
        await strict_1.default.rejects(() => gitService.syncFiles(workDir, [toctouFile], undefined, { expectedValidated }), gitService.ValidationConcurrentChangeError);
        strict_1.default.equal(git(workDir, "status", "--porcelain"), "?? toctou.js");
        fs.rmSync(toctouFile, { force: true });
        // Stale approval fingerprint MUST be rejected when file edited after inspection
        mockState.config.autoSync = false;
        const editTarget = path.join(workDir, "edited-during.txt");
        fs.writeFileSync(editTarget, "   \n");
        const initialFp = validationService.computeFileFingerprint(editTarget, "added");
        fs.writeFileSync(editTarget, "updated draft before approval\n");
        const beforeErr = panel.postedMessages.length;
        panel.sendFromWebview({
            type: "approveValidation",
            relativePath: "edited-during.txt",
            fingerprint: initialFp
        });
        await waitUntil(() => {
            const msgs = panel.postedMessages.slice(beforeErr);
            return msgs.some((m) => m.type === "actionResult" && m.payload.ok === false && /changed since inspection/i.test(m.payload.message));
        }, 12000);
        // 5. Existing unrelated staged change remains protected even when working file is valid
        git(workDir, "add", "edited-during.txt");
        mockState.config.autoSync = true;
        const validNext = path.join(workDir, "next-valid.js");
        fs.writeFileSync(validNext, `export const ok = true;\n`);
        mockState.messages.error.length = 0;
        mockState.watcherHandlers.create.forEach(h => h(vscodeMock.Uri.file(validNext)));
        await waitUntil(() => mockState.messages.error.some(m => m.includes("Unrelated staged changes")), 15000);
        strict_1.default.equal(git(workDir, "diff", "--cached", "--name-only"), "edited-during.txt");
    }
    finally {
        aiDelayMs = 0;
        ext.deactivate();
        safeRm(base);
    }
});
(0, node_test_1.default)("manual GitHub setup enforces prerequisites until manual initial commit, remote, and upstream push exist", async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "autopush-setup-"));
    const remoteDir = path.join(base, "origin.git");
    const projectDir = path.join(base, "project");
    fs.mkdirSync(remoteDir);
    fs.mkdirSync(projectDir);
    (0, node_child_process_1.execFileSync)("git", ["init", "--bare", "-b", "main"], { cwd: remoteDir });
    mockState.config.autoSync = true; // Even if user config had autoSync=true, pre-setup must block activation
    mockState.config.debounceSeconds = 0.08;
    let ext = activateExtension(projectDir);
    try {
        // 1. Plain non-Git folder: must NOT run git init, must block toggle and sync
        await waitUntil(() => mockState.statusBar?.text.includes("No Repo") === true, 5000);
        const s1 = await gitService.getRepositorySetupStatus(projectDir);
        strict_1.default.equal(s1.isGitRepo, false);
        strict_1.default.equal(s1.ready, false);
        strict_1.default.equal(s1.statusLabel, "Setup Required");
        strict_1.default.equal(fs.existsSync(path.join(projectDir, ".git")), false);
        const initialFile = path.join(projectDir, "index.html");
        fs.writeFileSync(initialFile, "<!DOCTYPE html><html><body><h1>Hi</h1></body></html>\n");
        mockState.watcherHandlers.create.forEach(h => h(vscodeMock.Uri.file(initialFile)));
        await sleep(200);
        strict_1.default.equal(fs.existsSync(path.join(projectDir, ".git")), false);
        // 2. Manual git init ONLY (no commits yet): must NOT create initial commit, status Setup Required
        (0, node_child_process_1.execFileSync)("git", ["init", "-b", "main", projectDir]);
        git(projectDir, "config", "user.name", "Test User");
        git(projectDir, "config", "user.email", "test@example.com");
        await sleep(350);
        const s2 = await gitService.getRepositorySetupStatus(projectDir);
        strict_1.default.equal(s2.isGitRepo, true);
        strict_1.default.equal(s2.hasInitialCommit, false);
        strict_1.default.equal(s2.ready, false);
        strict_1.default.equal(s2.statusLabel, "Setup Required");
        await strict_1.default.rejects(() => gitService.syncFiles(projectDir, [initialFile]), /No origin remote configured/);
        // 3. Manual initial commit ONLY (no remote yet): must NOT add remote or push
        git(projectDir, "add", "index.html");
        git(projectDir, "commit", "-m", "Initial commit");
        const s3 = await gitService.getRepositorySetupStatus(projectDir);
        strict_1.default.equal(s3.hasInitialCommit, true);
        strict_1.default.equal(s3.hasRemote, false);
        strict_1.default.equal(s3.hasUpstream, false);
        strict_1.default.equal(s3.ready, false);
        // Toggle must refuse enabling while Setup Required
        mockState.config.autoSync = false;
        const openCmd = mockState.commands.get("autopush.openDashboard");
        openCmd();
        const panel = mockState.webviewPanel;
        panel.sendFromWebview({ type: "ready" });
        await waitUntil(() => panel.postedMessages.some((m) => m.type === "state" && m.payload.setup?.statusLabel === "Setup Required"));
        const beforeToggleFail = panel.postedMessages.length;
        panel.sendFromWebview({ type: "toggleAutoSync", enabled: true });
        await waitUntil(() => panel.postedMessages.slice(beforeToggleFail).some((m) => m.type === "actionResult" && m.payload.ok === false));
        strict_1.default.equal(mockState.config.autoSync, false);
        // 4a. Non-GitHub remote check: validates strict HTTPS/SSH GitHub rules and blocks non-GitHub remotes
        strict_1.default.equal(gitService.isValidGitHubRemoteUrl("https://github.com/owner/repo.git"), true);
        strict_1.default.equal(gitService.isValidGitHubRemoteUrl("https://github.com/owner/repo"), true);
        strict_1.default.equal(gitService.isValidGitHubRemoteUrl("git@github.com:owner/repo.git"), true);
        strict_1.default.equal(gitService.isValidGitHubRemoteUrl("ssh://git@github.com/owner/repo.git"), true);
        strict_1.default.equal(gitService.isValidGitHubRemoteUrl("https://gitlab.com/owner/repo.git"), false);
        strict_1.default.equal(gitService.isValidGitHubRemoteUrl("https://evil.example.com/github.com/owner/repo.git"), false);
        strict_1.default.equal(gitService.isValidGitHubRemoteUrl("http://github.com/owner/repo.git"), false);
        strict_1.default.equal(gitService.isValidGitHubRemoteUrl("https://github.com/owner"), false);
        strict_1.default.equal(gitService.isValidGitHubRemoteUrl(remoteDir), false);
        git(projectDir, "remote", "add", "origin", "https://gitlab.com/test-owner/test-repo.git");
        const sNonGh = await gitService.getRepositorySetupStatus(projectDir);
        strict_1.default.equal(sNonGh.hasInitialCommit, true);
        strict_1.default.equal(sNonGh.hasRemote, true);
        strict_1.default.equal(sNonGh.isGitHubRemote, false);
        strict_1.default.equal(sNonGh.ready, false);
        strict_1.default.equal(sNonGh.statusLabel, "Setup Required");
        fs.writeFileSync(path.join(projectDir, "style.css"), "body { margin: 0; }\n");
        await strict_1.default.rejects(() => gitService.syncFiles(projectDir, [path.join(projectDir, "style.css")]), /GitHub/i);
        // 4b. Manual GitHub remote added, but NO initial push / upstream yet: must NOT run initial push
        git(projectDir, "remote", "set-url", "origin", TEST_GITHUB_REMOTE);
        git(projectDir, "config", `url.${toGitLocalTarget(remoteDir)}.insteadOf`, TEST_GITHUB_REMOTE);
        const s4 = await gitService.getRepositorySetupStatus(projectDir);
        strict_1.default.equal(s4.hasInitialCommit, true);
        strict_1.default.equal(s4.hasRemote, true);
        strict_1.default.equal(s4.isGitHubRemote, true);
        strict_1.default.equal(s4.hasUpstream, false);
        strict_1.default.equal(s4.ready, false);
        strict_1.default.equal(s4.statusLabel, "Setup Required");
        await strict_1.default.rejects(() => gitService.syncFiles(projectDir, [path.join(projectDir, "style.css")]), /Upstream tracking branch not configured/);
        strict_1.default.throws(() => git(remoteDir, "rev-parse", "main"));
        // 5. User completes manual first push (git push -u origin main) -> transitions to Ready!
        git(projectDir, "add", "style.css");
        git(projectDir, "commit", "-m", "Add styles before first push");
        git(projectDir, "push", "-u", "origin", "main");
        const s5 = await gitService.getRepositorySetupStatus(projectDir);
        strict_1.default.equal(s5.hasUpstream, true);
        strict_1.default.equal(s5.isGitHubRemote, true);
        strict_1.default.equal(s5.upstreamBranch, "origin/main");
        strict_1.default.equal(s5.ready, true);
        strict_1.default.equal(s5.statusLabel, "Ready");
        // Even with upstream configured, switching origin to a non-GitHub remote blocks readiness and sync
        git(projectDir, "remote", "set-url", "origin", remoteDir);
        const sLocalRemote = await gitService.getRepositorySetupStatus(projectDir);
        strict_1.default.equal(sLocalRemote.hasUpstream, true);
        strict_1.default.equal(sLocalRemote.isGitHubRemote, false);
        strict_1.default.equal(sLocalRemote.ready, false);
        strict_1.default.equal(sLocalRemote.statusLabel, "Setup Required");
        git(projectDir, "remote", "set-url", "origin", TEST_GITHUB_REMOTE);
        const beforeReadyLen = panel.postedMessages.length;
        panel.sendFromWebview({ type: "refresh" });
        await waitUntil(() => panel.postedMessages.slice(beforeReadyLen).some((m) => m.type === "state" && m.payload.setup?.ready === true));
        // User explicitly enables autoSync -> now subsequent new/modified/deleted files sync cleanly!
        panel.sendFromWebview({ type: "toggleAutoSync", enabled: true });
        await waitUntil(() => mockState.config.autoSync === true);
        mockState.messages.info.length = 0;
        const nextFile = path.join(projectDir, "app.ts");
        fs.writeFileSync(nextFile, "export const v = 1;\n");
        mockState.watcherHandlers.create.forEach(h => h(vscodeMock.Uri.file(nextFile)));
        await waitUntil(() => mockState.messages.info.some(m => m.includes("pushed to GitHub")) &&
            !mockState.statusBar?.text.includes("Syncing"), 15000);
        strict_1.default.equal(git(projectDir, "status", "--porcelain"), "");
        strict_1.default.equal(git(remoteDir, "rev-parse", "main"), git(projectDir, "rev-parse", "HEAD"));
        mockState.messages.info.length = 0;
        fs.writeFileSync(nextFile, "export const v = 2;\n");
        mockState.watcherHandlers.change.forEach(h => h(vscodeMock.Uri.file(nextFile)));
        await waitUntil(() => mockState.messages.info.some(m => m.includes("pushed to GitHub")) &&
            !mockState.statusBar?.text.includes("Syncing"), 15000);
        strict_1.default.equal(git(projectDir, "status", "--porcelain"), "");
        strict_1.default.equal(git(remoteDir, "rev-parse", "main"), git(projectDir, "rev-parse", "HEAD"));
        // Ambiguous state (simulated MERGE_HEAD in progress) pauses synchronization safely
        fs.writeFileSync(path.join(projectDir, ".git", "MERGE_HEAD"), git(projectDir, "rev-parse", "HEAD") + "\n");
        const ambiguousStatus = await gitService.getRepositorySetupStatus(projectDir);
        strict_1.default.ok(ambiguousStatus.ambiguousReason?.includes("merge"));
        await strict_1.default.rejects(() => gitService.syncFiles(projectDir, [nextFile]), /merge is in progress/i);
        fs.rmSync(path.join(projectDir, ".git", "MERGE_HEAD"), { force: true });
        // Subsequent deleted small file syncs cleanly via syncFiles
        fs.unlinkSync(nextFile);
        const delRes = await gitService.syncFiles(projectDir, [nextFile], "chore: remove temp module");
        strict_1.default.equal(delRes.pushed, true);
    }
    finally {
        ext.deactivate();
        safeRm(base);
    }
});
//# sourceMappingURL=reliability.test.js.map