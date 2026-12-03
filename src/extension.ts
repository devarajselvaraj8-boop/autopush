import * as vscode from "vscode";
import * as path from "path";

import {
    syncFiles,
    getUnstagedFiles,
    retryPendingPush,
    unstageAllChanges,
    resolveValidationBatch,
    getRepositorySetupStatus,
    assertRepositoryReadyForAutoPush,
    RepositorySetupStatus,
    isGitRepository,
    resolveRepoRoot,
    getDashboardSnapshot,
    getDiffForFiles,
    PendingPushInfo,
    NoChangesError,
    NonRetryableSyncError,
    ValidationConcurrentChangeError,
    ExpectedValidatedFile,
    PushFailedError,
    isTransientPushFailure
} from "./gitService";
import {
    BatchValidationReport,
    DashboardValidationSummary,
    ValidationEntryView,
    computeFileFingerprint,
    validateChangeBatch
} from "./changeValidationService";
import {
    generateCommitMessageWithMeta,
    getOllamaStatus
} from "./aiService";
import {
    filterGitIgnoredPaths,
    isSensitivePath
} from "./securityService";
import { DashboardController, DashboardPanel } from "./dashboardPanel";
import { DashboardPayload, SyncHistoryEntry } from "./dashboardTypes";

const STATE_KEY = "autopush.state.v1";
const MAX_AUTO_PUSH_RETRIES = 3;
const MAX_HISTORY_ENTRIES = 30;
const RETRY_DELAYS_MS = [15000, 30000, 60000];

interface PersistedState {
    pendingFiles: string[];
    pendingPush?: PendingPushInfo;
    lastSyncAt?: string;
    lastError?: string;
    syncHistory?: SyncHistoryEntry[];
    approvedValidations?: Record<string, string>;
}

let debounceTimer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let drainTimer: ReturnType<typeof setTimeout> | undefined;
let dashboardRefreshTimer: ReturnType<typeof setTimeout> | undefined;
let setupRecheckTimer: ReturnType<typeof setTimeout> | undefined;
let isSyncing = false;
let syncEntryInFlight = false;
let pendingSyncRequested = false;

const pendingFiles = new Set<string>();
const modifiedDuringSync = new Set<string>();
let approvedValidations: Record<string, string> = {};
let latestValidation: DashboardValidationSummary | undefined;
let validationPausedReason: string | undefined;
let pendingPush: PendingPushInfo | undefined;
let lastSyncAt: string | undefined;
let lastError: string | undefined;
let syncHistory: SyncHistoryEntry[] = [];

let activeFolder: vscode.WorkspaceFolder | undefined;
let activeRoot: string | undefined;
let activeRepoRoot: string | undefined;
let isRepoValid = false;
let isSetupReady = false;
let repoCheckInFlight: Promise<void> | undefined;
let activeWatcher: vscode.FileSystemWatcher | undefined;

let extensionContext: vscode.ExtensionContext | undefined;
let dashboardStatusBar: vscode.StatusBarItem;
let statusBar: vscode.StatusBarItem;
let output: vscode.OutputChannel;

const ignoredPatterns = [
    /^\.git(?:\/|$)/,
    /(^|\/)node_modules(?:\/|$)/,
    /(^|\/)\.vscode(?:\/|$)/,
    /(^|\/)dist(?:\/|$)/,
    /(^|\/)build(?:\/|$)/,
    /(^|\/)\.env(?:\..*)?$/,
    /(^|\/).*\.pem$/,
    /(^|\/).*\.key$/,
    /(^|\/)id_rsa$/,
    /(^|\/).*\.p12$/,
    /(^|\/).*\.pfx$/
];

function isIgnored(file: string): boolean {
    const normalized = file.replace(/\\/g, "/");

    return (
        ignoredPatterns.some(pattern => pattern.test(normalized)) ||
        isSensitivePath(normalized)
    );
}

function getAutoSyncEnabled(): boolean {
    return vscode.workspace
        .getConfiguration("autopush")
        .get<boolean>("autoSync", false);
}

function clearDebounceTimer() {
    if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = undefined;
    }
}

function clearRetryTimer() {
    if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = undefined;
    }
}

function clearDrainTimer() {
    if (drainTimer) {
        clearTimeout(drainTimer);
        drainTimer = undefined;
    }
}

function clearDashboardRefreshTimer() {
    if (dashboardRefreshTimer) {
        clearTimeout(dashboardRefreshTimer);
        dashboardRefreshTimer = undefined;
    }
}

function clearSetupRecheckTimer() {
    if (setupRecheckTimer) {
        clearTimeout(setupRecheckTimer);
        setupRecheckTimer = undefined;
    }
}

function scheduleSetupRecheck(root: string) {
    clearSetupRecheckTimer();
    setupRecheckTimer = setTimeout(async () => {
        setupRecheckTimer = undefined;
        if (activeRoot !== root) {
            return;
        }
        try {
            const setup = await getRepositorySetupStatus(root);
            if (activeRoot !== root) {
                return;
            }
            const prevValid = isRepoValid;
            const prevReady = isSetupReady;
            isRepoValid = setup.isGitRepo;
            isSetupReady = setup.ready && !setup.ambiguousReason;
            if (setup.isGitRepo && !activeRepoRoot) {
                try {
                    activeRepoRoot = await resolveRepoRoot(root);
                } catch {
                    // Ignore transient rev-parse failures.
                }
            }
            if (prevValid !== isRepoValid || prevReady !== isSetupReady) {
                updateStatus();
            }
            DashboardPanel.refreshIfVisible();
        } catch {
            // Keep existing state cleanly on transient check errors.
        }
    }, 250);
}

function scheduleDashboardRefresh() {
    clearDashboardRefreshTimer();
    dashboardRefreshTimer = setTimeout(() => {
        dashboardRefreshTimer = undefined;
        DashboardPanel.refreshIfVisible();
    }, 200);
}

async function persistState(): Promise<void> {
    if (!extensionContext?.workspaceState) {
        return;
    }
    const state: PersistedState = {
        pendingFiles: [...pendingFiles],
        pendingPush,
        lastSyncAt,
        lastError,
        syncHistory,
        approvedValidations
    };
    try {
        await extensionContext.workspaceState.update(STATE_KEY, state);
    } catch (error) {
        output?.appendLine(`Failed to persist state: ${String(error)}`);
    }
}

function loadPersistedState(): void {
    pendingFiles.clear();
    approvedValidations = {};
    latestValidation = undefined;
    validationPausedReason = undefined;
    pendingPush = undefined;
    lastSyncAt = undefined;
    lastError = undefined;
    syncHistory = [];

    const state = extensionContext?.workspaceState?.get<PersistedState>(STATE_KEY);
    if (!state) {
        return;
    }

    if (Array.isArray(state.pendingFiles)) {
        for (const file of state.pendingFiles) {
            if (typeof file === "string" && file.length > 0) {
                pendingFiles.add(file);
            }
        }
    }

    if (state.pendingPush && typeof state.pendingPush.commitHash === "string") {
        pendingPush = state.pendingPush;
    }

    if (typeof state.lastSyncAt === "string") {
        lastSyncAt = state.lastSyncAt;
    }

    if (typeof state.lastError === "string") {
        lastError = state.lastError;
    }

    if (Array.isArray(state.syncHistory)) {
        syncHistory = state.syncHistory.slice(0, MAX_HISTORY_ENTRIES);
    }

    if (state.approvedValidations && typeof state.approvedValidations === "object") {
        for (const [k, v] of Object.entries(state.approvedValidations)) {
            if (typeof k === "string" && typeof v === "string") {
                approvedValidations[k] = v;
            }
        }
    }
}

function buildValidationSummary(report: BatchValidationReport): DashboardValidationSummary {
    const files: ValidationEntryView[] = report.files.map(entry => ({
        ...entry,
        approved: entry.outcome === "NEEDS_REVIEW" &&
            approvedValidations[entry.relativePath] === entry.fingerprint
    }));

    const unapprovedReviewCount = files.filter(
        f => f.outcome === "NEEDS_REVIEW" && !f.approved
    ).length;

    return {
        analyzedAt: report.analyzedAt,
        totalAnalyzed: report.totalAnalyzed,
        validCount: report.validCount,
        needsReviewCount: report.needsReviewCount,
        rejectedCount: report.rejectedCount,
        unapprovedReviewCount,
        overallOutcome: report.overallOutcome,
        blockingReason: report.blockingReason,
        files
    };
}

async function runBatchValidation(
    root: string,
    candidatePaths?: string[],
    includeStaged = false
): Promise<{
    summary: DashboardValidationSummary;
    changedDuringValidation: boolean;
    targetPaths: string[];
    expectedValidated: Map<string, ExpectedValidatedFile>;
}> {
    const resolved = await resolveValidationBatch(root, candidatePaths, includeStaged);

    if (
        resolved.detached ||
        resolved.hasConflicts ||
        (!includeStaged && resolved.hasUnrelatedStaged) ||
        resolved.targets.length === 0
    ) {
        const emptyReport = await validateChangeBatch(resolved.repoRoot, [], new Map());
        return {
            summary: buildValidationSummary(emptyReport),
            changedDuringValidation: false,
            targetPaths: [],
            expectedValidated: new Map()
        };
    }

    const approvalMap = new Map(Object.entries(approvedValidations));
    const report = await validateChangeBatch(resolved.repoRoot, resolved.targets, approvalMap);

    let changedDuringValidation = false;
    for (const file of report.files) {
        const currentFp = computeFileFingerprint(file.absolutePath, file.changeType);
        if (currentFp !== file.fingerprint || modifiedDuringSync.has(file.absolutePath)) {
            changedDuringValidation = true;
            delete approvedValidations[file.relativePath];
        }
    }

    if (!candidatePaths) {
        const activeRels = new Set(resolved.targets.map(t => t.relativePath));
        for (const rel of Object.keys(approvedValidations)) {
            if (!activeRels.has(rel)) {
                delete approvedValidations[rel];
            }
        }
        for (const file of report.files) {
            if (
                approvedValidations[file.relativePath] &&
                approvedValidations[file.relativePath] !== file.fingerprint
            ) {
                delete approvedValidations[file.relativePath];
            }
        }
    }

    return {
        summary: buildValidationSummary(report),
        changedDuringValidation,
        targetPaths: resolved.targets.map(t => t.relativePath),
        expectedValidated: new Map(
            report.files.map(file => [
                file.relativePath,
                { changeType: file.changeType, fingerprint: file.fingerprint }
            ])
        )
    };
}

function addSyncHistoryEntry(
    entry: Omit<SyncHistoryEntry, "id" | "timestamp">
): void {
    const timestamp = new Date().toISOString();
    const record: SyncHistoryEntry = {
        id: `${timestamp}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp,
        ...entry
    };
    syncHistory = [record, ...syncHistory].slice(0, MAX_HISTORY_ENTRIES);
    if (entry.status === "pushed") {
        lastSyncAt = timestamp;
        lastError = undefined;
    } else if (entry.status === "failed") {
        lastError = entry.error || "Synchronization failed.";
    }
}

function updateStatus() {
    if (!statusBar) {
        return;
    }

    if (!activeRoot) {
        statusBar.text = "$(sync) AutoPush: OFF";
        statusBar.tooltip = "Open a project folder to use AutoPush";
        statusBar.backgroundColor = new vscode.ThemeColor(
            "statusBarItem.warningBackground"
        );
        return;
    }

    if (!isRepoValid) {
        statusBar.text = "$(sync) AutoPush: No Repo";
        statusBar.tooltip = "Workspace is not a Git repository";
        statusBar.backgroundColor = new vscode.ThemeColor(
            "statusBarItem.warningBackground"
        );
        return;
    }

    if (!isSetupReady) {
        statusBar.text = "$(tools) AutoPush: Setup Required";
        statusBar.tooltip =
            "Complete manual Git setup (initial commit, remote, and first push) before enabling AutoPush";
        statusBar.backgroundColor = new vscode.ThemeColor(
            "statusBarItem.warningBackground"
        );
        return;
    }

    if (isSyncing) {
        statusBar.text = "$(sync~spin) AutoPush: Syncing";
        statusBar.tooltip = "Synchronizing changes with GitHub";
        statusBar.backgroundColor = undefined;
        return;
    }

    if (pendingPush) {
        if (pendingPush.blockedReason) {
            statusBar.text = "$(warning) AutoPush: Push Blocked";
            statusBar.tooltip = pendingPush.blockedReason;
            statusBar.backgroundColor = new vscode.ThemeColor(
                "statusBarItem.warningBackground"
            );
            return;
        }

        statusBar.text = "$(cloud-upload) AutoPush: Pending Push";
        statusBar.tooltip =
            `Commit ${pendingPush.commitHash.slice(0, 7)} (${pendingPush.branch}) awaiting push`;
        statusBar.backgroundColor = new vscode.ThemeColor(
            "statusBarItem.warningBackground"
        );
        return;
    }

    if (validationPausedReason) {
        statusBar.text = "$(warning) AutoPush: Review/Blocked";
        statusBar.tooltip = validationPausedReason;
        statusBar.backgroundColor = new vscode.ThemeColor(
            "statusBarItem.warningBackground"
        );
        return;
    }

    const enabled = getAutoSyncEnabled();

    statusBar.text = enabled
        ? "$(sync~spin) AutoPush: ON"
        : "$(sync) AutoPush: OFF";

    statusBar.tooltip = enabled
        ? "Automatic GitHub synchronization enabled"
        : "Automatic synchronization disabled";

    statusBar.backgroundColor = enabled
        ? undefined
        : new vscode.ThemeColor(
            "statusBarItem.warningBackground"
        );
}

function consumeProcessedFiles(processed: string[]) {
    for (const file of processed) {
        if (!modifiedDuringSync.has(file)) {
            pendingFiles.delete(file);
        }
    }
    modifiedDuringSync.clear();
}

function scheduleDebounceSync(root: string) {
    clearDebounceTimer();

    const rawDelay = vscode.workspace
        .getConfiguration("autopush")
        .get<number>("debounceSeconds", 10);
    const delay = Number.isFinite(rawDelay) && rawDelay > 0 ? rawDelay : 10;

    debounceTimer = setTimeout(() => {
        debounceTimer = undefined;
        if (isSyncing) {
            pendingSyncRequested = true;
            return;
        }
        void automaticSync(root);
    }, delay * 1000);
}

function scheduleRetryPush(root: string) {
    clearRetryTimer();

    if (!pendingPush || pendingPush.blockedReason || !getAutoSyncEnabled()) {
        return;
    }

    if (pendingPush.retryCount >= MAX_AUTO_PUSH_RETRIES) {
        pendingPush.blockedReason =
            "Automatic push retries exhausted. Run 'AutoPush: Sync Now' to retry.";
        void persistState();
        updateStatus();
        DashboardPanel.refreshIfVisible();
        output.appendLine(pendingPush.blockedReason);
        vscode.window.showWarningMessage(`AutoPush: ${pendingPush.blockedReason}`);
        return;
    }

    const delay = RETRY_DELAYS_MS[
        Math.min(pendingPush.retryCount, RETRY_DELAYS_MS.length - 1)
    ];

    output.appendLine(
        `Scheduling push retry #${pendingPush.retryCount + 1} in ${Math.round(delay / 1000)}s.`
    );

    retryTimer = setTimeout(() => {
        retryTimer = undefined;
        void runPendingPushRetry(root, false);
    }, delay);
}

function drainQueuedSyncIfNeeded(root: string) {
    clearDrainTimer();
    if (
        pendingSyncRequested &&
        pendingFiles.size > 0 &&
        getAutoSyncEnabled() &&
        activeRoot === root &&
        isRepoValid &&
        isSetupReady
    ) {
        clearDebounceTimer();
        pendingSyncRequested = false;
        drainTimer = setTimeout(() => {
            drainTimer = undefined;
            if (activeRoot === root && isSetupReady) {
                void automaticSync(root);
            }
        }, 25);
    }
}

async function runPendingPushRetry(
    root: string,
    isStartup: boolean
): Promise<boolean> {
    if (
        isSyncing ||
        !pendingPush ||
        activeRoot !== root ||
        !isRepoValid ||
        !isSetupReady ||
        !getAutoSyncEnabled()
    ) {
        return false;
    }

    isSyncing = true;
    updateStatus();
    DashboardPanel.refreshIfVisible();

    const currentPending = pendingPush;

    output.appendLine(
        `${isStartup ? "Startup recovery" : "Retrying pending push"} for commit ` +
        `${currentPending.commitHash.slice(0, 7)} (${currentPending.branch})`
    );

    let pushClearedOrSucceeded = false;

    try {
        const result = await retryPendingPush(root, currentPending);

        if (result.status === "pushed") {
            pendingPush = undefined;
            addSyncHistoryEntry({
                branch: currentPending.branch,
                commitHash: currentPending.commitHash,
                message: currentPending.message,
                status: "pushed",
                filesCount: 0
            });
            await persistState();
            pushClearedOrSucceeded = true;
            output.appendLine(`Pending push completed: ${currentPending.message}`);
            vscode.window.showInformationMessage(
                `AutoPush: ${currentPending.message} – pushed to GitHub.`
            );
        } else if (result.status === "already-pushed" || result.status === "cleared") {
            pendingPush = undefined;
            if (result.status === "already-pushed") {
                addSyncHistoryEntry({
                    branch: currentPending.branch,
                    commitHash: currentPending.commitHash,
                    message: currentPending.message,
                    status: "pushed",
                    filesCount: 0
                });
            }
            await persistState();
            pushClearedOrSucceeded = true;
            output.appendLine(result.reason ?? "Cleared resolved pending push.");
        } else if (result.status === "blocked") {
            pendingPush = {
                ...currentPending,
                blockedReason: result.reason,
                failureKind: result.failureKind,
                lastError: result.reason
            };
            lastError = result.reason;
            await persistState();
            output.appendLine(`Push blocked: ${result.reason ?? "Unknown reason"}`);
            vscode.window.showWarningMessage(
                `AutoPush: ${result.reason ?? "Push blocked."}`
            );
        } else {
            pendingPush = {
                ...currentPending,
                retryCount: isStartup ? 0 : currentPending.retryCount + 1,
                failureKind: result.failureKind,
                lastError: result.reason,
                blockedReason: undefined
            };
            lastError = result.reason;
            await persistState();
            output.appendLine(`Push retry failed: ${result.reason ?? "Unknown error"}`);
            scheduleRetryPush(root);
        }
    } catch (error) {
        output.appendLine(`Pending push check failed: ${String(error)}`);
    } finally {
        isSyncing = false;
        updateStatus();
        DashboardPanel.refreshIfVisible();
        drainQueuedSyncIfNeeded(root);
    }

    return pushClearedOrSucceeded;
}

async function automaticSync(root: string) {
    if (isSyncing || syncEntryInFlight || activeRoot !== root || !isRepoValid || !isSetupReady) {
        if ((isSyncing || syncEntryInFlight) && isSetupReady) {
            pendingSyncRequested = true;
        }
        return;
    }

    if (!getAutoSyncEnabled()) {
        return;
    }

    syncEntryInFlight = true;
    try {
        const setupCheck = await getRepositorySetupStatus(root);
        if (activeRoot !== root || !getAutoSyncEnabled()) {
            return;
        }
        isRepoValid = setupCheck.isGitRepo;
        isSetupReady = setupCheck.ready && !setupCheck.ambiguousReason;
        if (!setupCheck.ready || setupCheck.ambiguousReason) {
            const pauseMsg = setupCheck.ambiguousReason ??
                `Setup required: ${setupCheck.missingSteps.join(", ") || "complete manual GitHub setup first."}`;
            output.appendLine(`Automatic sync paused: ${pauseMsg}`);
            updateStatus();
            DashboardPanel.refreshIfVisible();
            return;
        }

        if (pendingFiles.size === 0) {
            if (pendingPush && !pendingPush.blockedReason) {
                syncEntryInFlight = false;
                await runPendingPushRetry(root, false);
            }
            return;
        }

        isSyncing = true;
        syncEntryInFlight = false;
        pendingSyncRequested = false;
        modifiedDuringSync.clear();
    } finally {
        syncEntryInFlight = false;
    }

    const files = [...pendingFiles];

    updateStatus();
    DashboardPanel.refreshIfVisible();

    output.appendLine(
        `Starting automatic sync: ${files.length} file(s)`
    );

    try {
        if (pendingPush?.blockedReason) {
            const check = await retryPendingPush(root, pendingPush);
            if (check.status === "pushed" || check.status === "already-pushed" || check.status === "cleared") {
                pendingPush = undefined;
                await persistState();
            } else if (check.status === "blocked") {
                pendingPush = {
                    ...pendingPush,
                    blockedReason: check.reason,
                    failureKind: check.failureKind,
                    lastError: check.reason
                };
                lastError = check.reason;
                await persistState();
                output.appendLine(`Automatic sync paused: ${check.reason ?? "Push blocked."}`);
                vscode.window.showWarningMessage(
                    `AutoPush: ${check.reason ?? "Push blocked. Resolve issue before syncing new changes."}`
                );
                return;
            }
        }

        const validationCheck = await runBatchValidation(root, files);
        if (validationCheck.changedDuringValidation) {
            pendingSyncRequested = true;
            output.appendLine("Changes arrived during validation; re-queuing synchronization batch.");
            return;
        }

        if (validationCheck.targetPaths.length > 0) {
            latestValidation = validationCheck.summary;
            if (validationCheck.summary.overallOutcome !== "VALID") {
                const reason =
                    validationCheck.summary.blockingReason ??
                    "Validation paused automatic synchronization.";
                validationPausedReason = reason;
                lastError = reason;
                await persistState();
                output.appendLine(`Synchronization paused by validation: ${reason}`);
                vscode.window.showWarningMessage(`AutoPush: Synchronization paused — ${reason}`);
                return;
            }
        }

        validationPausedReason = undefined;
        const result = await syncFiles(root, files, undefined, {
            expectedValidated: validationCheck.expectedValidated
        });

        consumeProcessedFiles(files);
        for (const rel of validationCheck.targetPaths) {
            delete approvedValidations[rel];
        }
        latestValidation = undefined;
        pendingPush = undefined;
        addSyncHistoryEntry({
            branch: result.branch ?? "HEAD",
            commitHash: result.commitHash,
            message: result.message,
            status: "pushed",
            filesCount: result.files.length
        });
        await persistState();

        output.appendLine(
            `Commit: ${result.message}`
        );

        vscode.window.showInformationMessage(
            `AutoPush: ${result.message} – pushed to GitHub.`
        );

    } catch (error) {
        if (error instanceof NoChangesError) {
            consumeProcessedFiles(files);
            await persistState();
            output.appendLine(`Skipped sync: ${error.message}`);
        } else if (error instanceof ValidationConcurrentChangeError) {
            pendingSyncRequested = true;
            output.appendLine(`${error.message} Re-queuing synchronization batch.`);
        } else if (error instanceof PushFailedError) {
            consumeProcessedFiles(files);
            pendingPush = error.pendingPush;
            addSyncHistoryEntry({
                branch: error.pendingPush.branch,
                commitHash: error.pendingPush.commitHash,
                message: error.pendingPush.message,
                status: "failed",
                filesCount: error.files.length,
                error: error.pendingPush.lastError
            });
            await persistState();

            output.appendLine(`ERROR: ${error.message}`);
            vscode.window.showErrorMessage(`AutoPush: ${error.message}`);

            if (isTransientPushFailure(error.failureKind)) {
                scheduleRetryPush(root);
            }
        } else if (error instanceof NonRetryableSyncError) {
            modifiedDuringSync.clear();
            pendingSyncRequested = false;
            lastError = error.message;
            await persistState();
            output.appendLine(`ERROR: ${error.message}`);
            vscode.window.showErrorMessage(`AutoPush: ${error.message}`);
        } else {
            const message = String(error);
            modifiedDuringSync.clear();
            pendingSyncRequested = false;
            lastError = message;
            await persistState();
            output.appendLine(`ERROR: ${message}`);
            vscode.window.showErrorMessage(`AutoPush: ${message}`);
        }

    } finally {
        isSyncing = false;
        updateStatus();
        DashboardPanel.refreshIfVisible();
        drainQueuedSyncIfNeeded(root);
    }
}

function isGitIgnoredFile(fsPath: string): boolean {
    const repoRoot = activeRepoRoot ?? activeRoot;
    if (!repoRoot) {
        return false;
    }

    const relToRepo = path.relative(repoRoot, fsPath)
        .split(path.sep)
        .join("/");

    if (
        !relToRepo ||
        relToRepo.startsWith("../") ||
        path.isAbsolute(relToRepo)
    ) {
        return false;
    }

    if (isSensitivePath(relToRepo)) {
        return true;
    }

    try {
        return filterGitIgnoredPaths(repoRoot, [relToRepo]).length === 0;
    } catch {
        return false;
    }
}

function disposeWorkspaceWatcher() {
    clearDebounceTimer();
    clearRetryTimer();
    clearDrainTimer();
    clearDashboardRefreshTimer();
    clearSetupRecheckTimer();
    if (activeWatcher) {
        activeWatcher.dispose();
        activeWatcher = undefined;
    }
}

async function attachWorkspaceFolder(folder: vscode.WorkspaceFolder | undefined) {
    disposeWorkspaceWatcher();
    pendingSyncRequested = false;
    modifiedDuringSync.clear();

    activeFolder = folder;
    activeRoot = folder?.uri.fsPath;
    activeRepoRoot = undefined;
    isRepoValid = false;
    isSetupReady = false;

    if (!folder || !activeRoot) {
        pendingFiles.clear();
        approvedValidations = {};
        latestValidation = undefined;
        validationPausedReason = undefined;
        pendingPush = undefined;
        lastSyncAt = undefined;
        lastError = undefined;
        syncHistory = [];
        updateStatus();
        DashboardPanel.refreshIfVisible();
        return;
    }

    const root = activeRoot;
    loadPersistedState();

    const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(folder, "**/*")
    );
    activeWatcher = watcher;

    const handleFileEvent = (uri: vscode.Uri) => {
        if (activeRoot !== root) {
            return;
        }

        const relative = path.relative(root, uri.fsPath)
            .split(path.sep)
            .join("/");

        if (
            !relative ||
            relative.startsWith("../") ||
            path.isAbsolute(relative)
        ) {
            return;
        }

        // Re-check manual setup readiness when users run git init, commit, remote, or push commands.
        if (/^\.git\/(?:HEAD|config|refs(?:\/|$)|MERGE_HEAD|REBASE_HEAD)/i.test(relative)) {
            scheduleSetupRecheck(root);
            return;
        }

        // Refresh dashboard view on workspace file edits even when setup is incomplete or autoSync is OFF.
        if (!/^\.git(?:\/|$)/.test(relative)) {
            scheduleDashboardRefresh();
        }

        if (!isRepoValid || !isSetupReady) {
            return;
        }

        if (isIgnored(relative)) {
            return;
        }

        if (!getAutoSyncEnabled()) {
            return;
        }

        if (isGitIgnoredFile(uri.fsPath)) {
            return;
        }

        if (isSyncing) {
            modifiedDuringSync.add(uri.fsPath);
        }

        const repoRel = path.relative(activeRepoRoot ?? root, uri.fsPath)
            .split(path.sep)
            .join("/");
        if (repoRel && approvedValidations[repoRel]) {
            delete approvedValidations[repoRel];
        }
        validationPausedReason = undefined;

        pendingFiles.add(uri.fsPath);
        void persistState();

        output.appendLine(`Detected change: ${relative}`);

        scheduleDebounceSync(root);
    };

    const onFileEvent = (uri: vscode.Uri) => {
        if (activeRoot !== root) {
            return;
        }
        if (!isRepoValid && repoCheckInFlight) {
            void repoCheckInFlight.then(() => handleFileEvent(uri));
            return;
        }
        handleFileEvent(uri);
    };

    watcher.onDidChange(onFileEvent);
    watcher.onDidCreate(onFileEvent);
    watcher.onDidDelete(onFileEvent);

    const checkPromise = (async () => {
        const setup = await getRepositorySetupStatus(root);
        let resolvedRepo: string | undefined;
        if (setup.isGitRepo) {
            try {
                resolvedRepo = await resolveRepoRoot(root);
            } catch {
                // Treat as invalid if rev-parse fails.
            }
        }
        if (activeRoot !== root) {
            return;
        }
        isRepoValid = Boolean(setup.isGitRepo && resolvedRepo);
        isSetupReady = Boolean(isRepoValid && setup.ready && !setup.ambiguousReason);
        activeRepoRoot = resolvedRepo;
        if (isRepoValid && !isSetupReady) {
            output.appendLine(
                `Manual GitHub setup required: ${setup.missingSteps.join("; ")}`
            );
        }
    })();

    repoCheckInFlight = checkPromise;
    await checkPromise;

    if (activeRoot !== root) {
        return;
    }

    updateStatus();
    DashboardPanel.refreshIfVisible();

    if (!isRepoValid) {
        output.appendLine(`Workspace '${root}' is not a Git repository.`);
        return;
    }

    if (!isSetupReady) {
        return;
    }

    if (pendingPush) {
        if (getAutoSyncEnabled()) {
            await runPendingPushRetry(root, true);
        } else {
            output.appendLine(
                `Pending push preserved from previous session: ${pendingPush.commitHash.slice(0, 7)} (${pendingPush.branch})`
            );
            vscode.window.showInformationMessage(
                "AutoPush: A previous local commit is waiting to push. Run 'AutoPush: Sync Now' to retry."
            );
        }
    }

    if (pendingFiles.size > 0 && getAutoSyncEnabled() && !debounceTimer && !isSyncing) {
        scheduleDebounceSync(root);
    }
}

async function applyAutoSyncSetting(enabled: boolean): Promise<void> {
    if (!vscode.workspace.workspaceFolders?.length || !activeRoot) {
        throw new Error("Open a project folder to change AutoPush settings.");
    }

    if (enabled) {
        const setup = await assertRepositoryReadyForAutoPush(activeRoot);
        isRepoValid = setup.isGitRepo;
        isSetupReady = setup.ready && !setup.ambiguousReason;
    }

    const settings = vscode.workspace.getConfiguration("autopush");
    await settings.update(
        "autoSync",
        enabled,
        vscode.ConfigurationTarget.Workspace
    );

    pendingFiles.clear();
    pendingSyncRequested = false;
    modifiedDuringSync.clear();
    clearDebounceTimer();
    clearRetryTimer();
    await persistState();

    updateStatus();
    DashboardPanel.refreshIfVisible();

    if (enabled && activeRoot && isRepoValid && isSetupReady && pendingPush && !pendingPush.blockedReason) {
        void runPendingPushRetry(activeRoot, false);
    }
}

async function executePendingPushFromAction(root: string): Promise<void> {
    if (!pendingPush) {
        return;
    }
    const targetPending = pendingPush;
    const retryResult = await retryPendingPush(root, targetPending);

    if (retryResult.status === "pushed") {
        pendingPush = undefined;
        addSyncHistoryEntry({
            branch: targetPending.branch,
            commitHash: targetPending.commitHash,
            message: targetPending.message,
            status: "pushed",
            filesCount: 0
        });
        await persistState();
        output.appendLine(`Pending push completed: ${targetPending.message}`);
    } else if (retryResult.status === "already-pushed" || retryResult.status === "cleared") {
        pendingPush = undefined;
        if (retryResult.status === "already-pushed") {
            addSyncHistoryEntry({
                branch: targetPending.branch,
                commitHash: targetPending.commitHash,
                message: targetPending.message,
                status: "pushed",
                filesCount: 0
            });
        }
        await persistState();
        output.appendLine(retryResult.reason ?? "Cleared resolved pending push.");
    } else {
        pendingPush = {
            ...targetPending,
            failureKind: retryResult.failureKind,
            lastError: retryResult.reason,
            blockedReason: retryResult.status === "blocked"
                ? retryResult.reason
                : targetPending.blockedReason
        };
        addSyncHistoryEntry({
            branch: targetPending.branch,
            commitHash: targetPending.commitHash,
            message: targetPending.message,
            status: "failed",
            filesCount: 0,
            error: retryResult.reason
        });
        await persistState();
        throw new Error(retryResult.reason ?? "Pending push failed.");
    }
}

async function syncSelectedOrAll(
    files: string[],
    customMessage?: string,
    includeStaged?: boolean
): Promise<void> {
    if (!activeRoot) {
        throw new Error("Open a project folder to get started.");
    }
    const root = activeRoot;

    if (isSyncing || syncEntryInFlight) {
        throw new Error("AutoPush is already synchronizing.");
    }

    syncEntryInFlight = true;
    try {
        if (!(await isGitRepository(root))) {
            isRepoValid = false;
            isSetupReady = false;
            updateStatus();
            throw new Error("This workspace is not a Git repository.");
        }
        isRepoValid = true;

        if (files.length > 0 || includeStaged) {
            const setup = await assertRepositoryReadyForAutoPush(root);
            isSetupReady = setup.ready && !setup.ambiguousReason;
        }

        if (isSyncing) {
            throw new Error("AutoPush is already synchronizing.");
        }

        clearDebounceTimer();
        clearRetryTimer();
        isSyncing = true;
        syncEntryInFlight = false;
    } finally {
        syncEntryInFlight = false;
    }
    modifiedDuringSync.clear();
    updateStatus();
    DashboardPanel.refreshIfVisible();

    try {
        if (pendingPush) {
            await executePendingPushFromAction(root);
            if (files.length === 0 && !includeStaged) {
                return;
            }
        }

        if (files.length > 0 || includeStaged) {
            const validationCheck = await runBatchValidation(root, files, Boolean(includeStaged));
            if (validationCheck.changedDuringValidation) {
                throw new Error("Changed files were modified during validation. Wait a moment and retry.");
            }
            if (validationCheck.targetPaths.length > 0) {
                latestValidation = validationCheck.summary;
                if (validationCheck.summary.overallOutcome === "REJECTED") {
                    const reason =
                        validationCheck.summary.blockingReason ??
                        "Change validation rejected one or more files.";
                    validationPausedReason = reason;
                    throw new NonRetryableSyncError(`Commit blocked by Change Validation: ${reason}`);
                }
                if (validationCheck.summary.overallOutcome === "NEEDS_REVIEW") {
                    const reason =
                        validationCheck.summary.blockingReason ??
                        "Changes require manual approval before pushing.";
                    validationPausedReason = reason;
                    throw new NonRetryableSyncError(`Review required before pushing: ${reason}`);
                }
            }

            validationPausedReason = undefined;
            const result = await syncFiles(root, files, customMessage, {
                includeStaged,
                expectedValidated: validationCheck.expectedValidated
            });
            consumeProcessedFiles(files);
            for (const rel of validationCheck.targetPaths) {
                delete approvedValidations[rel];
            }
            latestValidation = undefined;
            pendingPush = undefined;
            addSyncHistoryEntry({
                branch: result.branch ?? "HEAD",
                commitHash: result.commitHash,
                message: result.message,
                status: "pushed",
                filesCount: result.files.length
            });
            await persistState();
            output.appendLine(`Dashboard sync completed: ${result.message}`);
            vscode.window.showInformationMessage(`AutoPush: ${result.message}`);
        }
    } catch (error) {
        if (error instanceof PushFailedError) {
            pendingPush = error.pendingPush;
            consumeProcessedFiles(files);
            addSyncHistoryEntry({
                branch: error.pendingPush.branch,
                commitHash: error.pendingPush.commitHash,
                message: error.pendingPush.message,
                status: "failed",
                filesCount: error.files.length,
                error: error.pendingPush.lastError
            });
            await persistState();
            output.appendLine(`ERROR: ${error.message}`);
        } else {
            modifiedDuringSync.clear();
            lastError = error instanceof Error ? error.message : String(error);
            await persistState();
        }
        throw error;
    } finally {
        isSyncing = false;
        updateStatus();
        DashboardPanel.refreshIfVisible();
        drainQueuedSyncIfNeeded(root);
    }
}

function createDashboardController(): DashboardController {
    return {
        getState: async (): Promise<DashboardPayload> => {
            if (repoCheckInFlight) {
                await repoCheckInFlight;
            }
            const [setupStatus, gitSnapshot, ollamaStatus] = await Promise.all([
                getRepositorySetupStatus(activeRoot ?? ""),
                getDashboardSnapshot(activeRoot ?? ""),
                getOllamaStatus()
            ]);

            isRepoValid = setupStatus.isGitRepo;
            isSetupReady = setupStatus.ready && !setupStatus.ambiguousReason;

            if (lastError) {
                if (!gitSnapshot.hasUnrelatedStaged && /staged/i.test(lastError)) {
                    lastError = undefined;
                    void persistState();
                } else if (!gitSnapshot.hasConflicts && /conflicts/i.test(lastError)) {
                    lastError = undefined;
                    void persistState();
                } else if (gitSnapshot.hasRemote && /No origin remote/i.test(lastError)) {
                    lastError = undefined;
                    void persistState();
                } else if (setupStatus.ready && /setup required|initial commit|upstream tracking/i.test(lastError)) {
                    lastError = undefined;
                    void persistState();
                }
            }

            let validation: DashboardValidationSummary | undefined;
            if (activeRoot && gitSnapshot.isGitRepo && !isSyncing) {
                try {
                    const check = await runBatchValidation(activeRoot);
                    validation = check.summary;
                    latestValidation = check.summary;
                    if (check.summary.overallOutcome === "VALID") {
                        if (validationPausedReason) {
                            validationPausedReason = undefined;
                        }
                        if (lastError && /validation|rejected|review required/i.test(lastError)) {
                            lastError = undefined;
                            void persistState();
                        }
                    } else if (check.summary.blockingReason) {
                        validationPausedReason = check.summary.blockingReason;
                    }
                } catch {
                    validation = latestValidation;
                }
            } else {
                if (!gitSnapshot.isGitRepo) {
                    latestValidation = undefined;
                    validationPausedReason = undefined;
                }
                validation = latestValidation;
            }

            const config = vscode.workspace.getConfiguration("autopush");
            return {
                hasWorkspace: Boolean(activeRoot),
                autoSync: Boolean(isSetupReady && getAutoSyncEnabled()),
                debounceSeconds: config.get<number>("debounceSeconds", 10),
                isSyncing,
                lastSyncAt,
                lastError,
                validationPausedReason,
                pendingPush,
                setup: setupStatus,
                git: gitSnapshot,
                ollama: ollamaStatus,
                validation,
                syncHistory
            };
        },
        setAutoSync: async (enabled: boolean) => {
            await applyAutoSyncSetting(enabled);
        },
        syncNow: async () => {
            if (!activeRoot) {
                throw new Error("Open a project folder to get started.");
            }
            if (!(await isGitRepository(activeRoot))) {
                isRepoValid = false;
                updateStatus();
                throw new Error("This workspace is not a Git repository.");
            }
            isRepoValid = true;
            const files = await getUnstagedFiles(activeRoot);
            if (!pendingPush && files.length === 0) {
                throw new Error("No unstaged changes found.");
            }
            await syncSelectedOrAll(files);
        },
        retryPush: async () => {
            if (!pendingPush) {
                throw new Error("No pending push to retry.");
            }
            await syncSelectedOrAll([]);
        },
        unstageAll: async () => {
            if (!activeRoot) {
                throw new Error("Open a project folder to get started.");
            }
            if (!(await isGitRepository(activeRoot))) {
                isRepoValid = false;
                updateStatus();
                throw new Error("This workspace is not a Git repository.");
            }
            isRepoValid = true;
            if (isSyncing) {
                throw new Error("AutoPush is already synchronizing.");
            }
            const unstaged = await unstageAllChanges(activeRoot);
            if (lastError && /staged/i.test(lastError)) {
                lastError = undefined;
            }
            await persistState();
            updateStatus();
            DashboardPanel.refreshIfVisible();
            output.appendLine(`Unstaged ${unstaged.length} staged file(s).`);
            return unstaged;
        },
        approveValidation: async (relativePath: string, fingerprint: string) => {
            if (!activeRoot || !isRepoValid) {
                throw new Error("Open a Git repository first.");
            }
            if (isSyncing) {
                throw new Error("Wait for active synchronization to complete before approving.");
            }
            const normalizedRel = relativePath.replace(/\\/g, "/");
            const check = await runBatchValidation(activeRoot);
            const target = check.summary.files.find(f => f.relativePath === normalizedRel);
            if (!target) {
                throw new Error(`File '${normalizedRel}' no longer has pending changes.`);
            }
            if (target.outcome === "REJECTED") {
                throw new Error(`Rejected file '${normalizedRel}' cannot be approved (${target.primaryReason}). Fix the file first.`);
            }
            if (target.fingerprint !== fingerprint) {
                throw new Error(`File '${normalizedRel}' changed since inspection. Refresh and review again.`);
            }
            approvedValidations[normalizedRel] = fingerprint;

            const updated = await runBatchValidation(activeRoot);
            latestValidation = updated.summary;
            if (updated.summary.overallOutcome === "VALID") {
                validationPausedReason = undefined;
                if (lastError && /validation|rejected|review required/i.test(lastError)) {
                    lastError = undefined;
                }
            }
            await persistState();
            updateStatus();
            output.appendLine(`User approved validation for ${normalizedRel}.`);

            if (updated.summary.overallOutcome === "VALID" && getAutoSyncEnabled() && pendingFiles.size > 0) {
                pendingSyncRequested = true;
                drainQueuedSyncIfNeeded(activeRoot);
            }
        },
        clearValidationApproval: async (relativePath: string) => {
            const normalizedRel = relativePath.replace(/\\/g, "/");
            delete approvedValidations[normalizedRel];
            await persistState();
            updateStatus();
            output.appendLine(`Revoked manual approval for ${normalizedRel}.`);
        },
        approveAllReview: async () => {
            if (!activeRoot || !isRepoValid) {
                throw new Error("Open a Git repository first.");
            }
            if (isSyncing) {
                throw new Error("Wait for active synchronization to complete before approving.");
            }
            const check = await runBatchValidation(activeRoot);
            if (check.changedDuringValidation) {
                throw new Error("Files changed during inspection; refresh and try again.");
            }
            let count = 0;
            for (const entry of check.summary.files) {
                if (entry.outcome === "NEEDS_REVIEW" && approvedValidations[entry.relativePath] !== entry.fingerprint) {
                    approvedValidations[entry.relativePath] = entry.fingerprint;
                    count++;
                }
            }
            const updated = await runBatchValidation(activeRoot);
            latestValidation = updated.summary;
            if (updated.summary.overallOutcome === "VALID") {
                validationPausedReason = undefined;
                if (lastError && /validation|rejected|review required/i.test(lastError)) {
                    lastError = undefined;
                }
            }
            await persistState();
            updateStatus();
            output.appendLine(`Approved ${count} review-pending file(s).`);

            if (updated.summary.overallOutcome === "VALID" && getAutoSyncEnabled() && pendingFiles.size > 0) {
                pendingSyncRequested = true;
                drainQueuedSyncIfNeeded(activeRoot);
            }
            return count;
        },
        getDiff: async (files: string[]) => {
            if (!activeRoot || !isRepoValid) {
                return { combinedDiff: "", files: [], totalAdditions: 0, totalDeletions: 0 };
            }
            return getDiffForFiles(activeRoot, files);
        },
        generateCommitDraft: async (files: string[]) => {
            if (!activeRoot || !isRepoValid) {
                throw new Error("Open a Git repository first.");
            }
            const diff = await getDiffForFiles(activeRoot, files);
            if (diff.files.length === 0) {
                throw new Error("Select at least one changed file to generate a commit message.");
            }
            return generateCommitMessageWithMeta(
                diff.combinedDiff,
                diff.files.map(f => f.relativePath)
            );
        },
        commitAndPush: async (files: string[], message: string, includeStaged?: boolean) => {
            const trimmed = message.trim();
            if (!includeStaged && !trimmed) {
                throw new Error("Commit message cannot be empty.");
            }
            if (!includeStaged && files.length === 0) {
                throw new Error("Select at least one changed file to commit.");
            }
            await syncSelectedOrAll(files, trimmed || undefined, includeStaged);
        },
        setOllamaModel: async (model: string) => {
            const target = vscode.workspace.workspaceFolders?.length
                ? vscode.ConfigurationTarget.Workspace
                : vscode.ConfigurationTarget.Global;
            await vscode.workspace
                .getConfiguration("autopush")
                .update("ollamaModel", model, target);
        },
        openSettings: async () => {
            await vscode.commands.executeCommand("workbench.action.openSettings", "autopush");
        },
        openOutput: () => {
            output.show(true);
        }
    };
}

export function activate(
    context: vscode.ExtensionContext
) {
    extensionContext = context;
    output = vscode.window.createOutputChannel("AutoPush");

    dashboardStatusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Left,
        99
    );
    dashboardStatusBar.text = "$(dashboard) Dashboard";
    dashboardStatusBar.tooltip = "Open AutoPush Dashboard";
    dashboardStatusBar.command = "autopush.openDashboard";
    dashboardStatusBar.show();

    statusBar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Left,
        100
    );

    statusBar.command = "autopush.toggle";
    statusBar.show();

    context.subscriptions.push(dashboardStatusBar, statusBar, output);

    const dashboardController = createDashboardController();

    // Open AutoPush Webview Dashboard.
    const openDashboardCommand = vscode.commands.registerCommand(
        "autopush.openDashboard",
        () => {
            DashboardPanel.createOrShow(dashboardController);
        }
    );

    // Toggle automatic synchronization.
    const toggleCommand = vscode.commands.registerCommand(
        "autopush.toggle",
        async () => {
            if (!vscode.workspace.workspaceFolders?.length) {
                vscode.window.showInformationMessage(
                    "AutoPush: Open a project folder to get started."
                );
                return;
            }

            const current = getAutoSyncEnabled();
            try {
                await applyAutoSyncSetting(!current);
                vscode.window.showInformationMessage(
                    `AutoPush ${!current ? "enabled" : "disabled"}.`
                );
            } catch (error) {
                const msg = error instanceof Error ? error.message : String(error);
                vscode.window.showWarningMessage(`AutoPush: ${msg}`);
            }
        }
    );

    // Manual synchronization.
    const syncCommand = vscode.commands.registerCommand(
        "autopush.syncNow",
        async () => {
            if (!activeRoot) {
                vscode.window.showInformationMessage(
                    "AutoPush: Open a project folder to get started."
                );
                return;
            }

            const root = activeRoot;

            if (!(await isGitRepository(root))) {
                isRepoValid = false;
                updateStatus();
                vscode.window.showErrorMessage(
                    "AutoPush: This workspace is not a Git repository."
                );
                return;
            }
            isRepoValid = true;

            if (isSyncing) {
                vscode.window.showWarningMessage(
                    "AutoPush is already synchronizing."
                );
                return;
            }

            let files: string[] = [];
            try {
                let filesError: unknown;

                try {
                    files = await getUnstagedFiles(root);
                } catch (error) {
                    filesError = error;
                }

                if (filesError && !pendingPush) {
                    throw filesError;
                }

                if (!pendingPush && files.length === 0) {
                    vscode.window.showInformationMessage(
                        "AutoPush: No unstaged changes found."
                    );
                    return;
                }

                const promptMessage = pendingPush && files.length > 0
                    ? `Push pending commit and sync ${files.length} changed file(s)?`
                    : pendingPush
                        ? `Push pending commit "${pendingPush.message}"?`
                        : `Commit and push ${files.length} changed file(s)?`;

                const answer =
                    await vscode.window.showInformationMessage(
                        promptMessage,
                        "Yes, Sync",
                        "Cancel"
                    );

                if (answer !== "Yes, Sync") {
                    return;
                }

                if (isSyncing) {
                    vscode.window.showWarningMessage(
                        "AutoPush is already synchronizing."
                    );
                    return;
                }

                clearDebounceTimer();
                clearRetryTimer();
                isSyncing = true;
                modifiedDuringSync.clear();
                updateStatus();
                DashboardPanel.refreshIfVisible();

                if (pendingPush) {
                    const pushedMsg = pendingPush.message;
                    await executePendingPushFromAction(root);
                    if (files.length === 0) {
                        vscode.window.showInformationMessage(
                            `AutoPush: ${pushedMsg}`
                        );
                        return;
                    }
                }

                if (filesError) {
                    throw filesError;
                }

                if (files.length > 0) {
                    const validationCheck = await runBatchValidation(root, files);
                    if (validationCheck.changedDuringValidation) {
                        throw new Error("Files modified during validation. Wait a moment and run Sync Now again.");
                    }
                    if (validationCheck.targetPaths.length > 0) {
                        latestValidation = validationCheck.summary;
                        if (validationCheck.summary.overallOutcome !== "VALID") {
                            const reason =
                                validationCheck.summary.blockingReason ??
                                "Changes require review or failed validation.";
                            validationPausedReason = reason;
                            lastError = reason;
                            await persistState();
                            throw new NonRetryableSyncError(reason);
                        }
                    }

                    validationPausedReason = undefined;
                    const result = await syncFiles(root, files);

                    consumeProcessedFiles(files);
                    for (const rel of validationCheck.targetPaths) {
                        delete approvedValidations[rel];
                    }
                    latestValidation = undefined;
                    pendingPush = undefined;
                    addSyncHistoryEntry({
                        branch: result.branch ?? "HEAD",
                        commitHash: result.commitHash,
                        message: result.message,
                        status: "pushed",
                        filesCount: result.files.length
                    });
                    await persistState();

                    vscode.window.showInformationMessage(
                        `AutoPush: ${result.message}`
                    );

                    output.appendLine(
                        `Manual sync completed: ${result.message}`
                    );
                }

            } catch (error) {
                if (error instanceof PushFailedError) {
                    pendingPush = error.pendingPush;
                    consumeProcessedFiles(files);
                    addSyncHistoryEntry({
                        branch: error.pendingPush.branch,
                        commitHash: error.pendingPush.commitHash,
                        message: error.pendingPush.message,
                        status: "failed",
                        filesCount: error.files.length,
                        error: error.pendingPush.lastError
                    });
                    await persistState();
                    output.appendLine(`ERROR: ${error.message}`);
                } else {
                    modifiedDuringSync.clear();
                }
                vscode.window.showErrorMessage(
                    `AutoPush: ${String(error)}`
                );

            } finally {
                isSyncing = false;
                updateStatus();
                DashboardPanel.refreshIfVisible();
                drainQueuedSyncIfNeeded(root);
            }
        }
    );

    // Show current status.
    const statusCommand = vscode.commands.registerCommand(
        "autopush.showStatus",
        async () => {
            if (repoCheckInFlight) {
                await repoCheckInFlight;
            }

            if (!activeRoot) {
                vscode.window.showInformationMessage(
                    "AutoPush: No project folder open."
                );
                output.show(true);
                return;
            }

            const setup = await getRepositorySetupStatus(activeRoot);
            isRepoValid = setup.isGitRepo;
            isSetupReady = setup.ready && !setup.ambiguousReason;
            updateStatus();

            if (!setup.ready) {
                vscode.window.showInformationMessage(
                    `AutoPush: Setup Required (${setup.missingSteps.join(", ")}).`
                );
                output.show(true);
                return;
            }

            const enabled = getAutoSyncEnabled();
            const pendingPushInfo = pendingPush
                ? ` | Pending push: ${pendingPush.commitHash.slice(0, 7)} (${pendingPush.branch})` +
                  (pendingPush.blockedReason ? " [Blocked]" : "")
                : "";

            vscode.window.showInformationMessage(
                `AutoPush: ${enabled ? "Enabled" : "Disabled"} | ` +
                `Pending files: ${pendingFiles.size}${pendingPushInfo}`
            );

            output.show(true);
        }
    );

    const folderWatcher = vscode.workspace.onDidChangeWorkspaceFolders(() => {
        const nextFolder = vscode.workspace.workspaceFolders?.[0];
        if (nextFolder?.uri.fsPath !== activeRoot) {
            void attachWorkspaceFolder(nextFolder);
        }
    });

    const configWatcher = vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("autopush")) {
            updateStatus();
            DashboardPanel.refreshIfVisible();
        }
    });

    context.subscriptions.push(
        openDashboardCommand,
        toggleCommand,
        syncCommand,
        statusCommand,
        folderWatcher,
        configWatcher,
        { dispose: disposeWorkspaceWatcher }
    );

    const initialFolder = vscode.workspace.workspaceFolders?.[0];
    if (!initialFolder) {
        updateStatus();
        vscode.window.showInformationMessage(
            "AutoPush: Open a project folder to get started."
        );
    } else {
        void attachWorkspaceFolder(initialFolder);
    }

    output.appendLine("AutoPush activated.");
}

export function deactivate() {
    disposeWorkspaceWatcher();
    DashboardPanel.disposeIfVisible();
    isSyncing = false;
    syncEntryInFlight = false;
    pendingSyncRequested = false;
    activeFolder = undefined;
    activeRoot = undefined;
    activeRepoRoot = undefined;
    isRepoValid = false;
    isSetupReady = false;
}
