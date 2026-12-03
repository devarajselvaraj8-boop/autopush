import { simpleGit, SimpleGit, StatusResult } from "simple-git";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { generateCommitMessage } from "./aiService";
import {
    filterGitIgnoredPaths,
    getSafeRelativePaths,
    isSensitivePath
} from "./securityService";
import { computeFileFingerprint, ValidationChangeType } from "./changeValidationService";

export type PushFailureKind =
    | "diverged"
    | "missing-remote"
    | "auth"
    | "network"
    | "branch-changed"
    | "detached"
    | "missing-commit"
    | "unknown";

export interface PendingPushInfo {
    repoRoot: string;
    commitHash: string;
    branch: string;
    message: string;
    createdAt: string;
    retryCount: number;
    lastError?: string;
    blockedReason?: string;
    failureKind?: PushFailureKind;
}

export interface SyncResult {
    message: string;
    pushed: boolean;
    files: string[];
    commitHash?: string;
    branch?: string;
}

export interface RetryPushResult {
    status: "pushed" | "already-pushed" | "cleared" | "failed" | "blocked";
    message?: string;
    failureKind?: PushFailureKind;
    reason?: string;
}

export type DashboardChangeType = "modified" | "added" | "deleted" | "ignored";

export interface DashboardFileEntry {
    relativePath: string;
    fileName: string;
    directory: string;
    absolutePath: string;
    changeType: DashboardChangeType;
    lastModifiedIso?: string;
    protected: boolean;
}

export interface RecentGitCommit {
    hash: string;
    subject: string;
    committedAt: string;
    branch: string;
    pushed: boolean;
}

export interface RepositorySetupStatus {
    hasWorkspace: boolean;
    isGitRepo: boolean;
    hasInitialCommit: boolean;
    hasRemote: boolean;
    remoteName?: string;
    remoteUrl?: string;
    isGitHubRemote: boolean;
    branch: string;
    detached: boolean;
    hasUpstream: boolean;
    upstreamBranch?: string;
    ambiguousReason?: string;
    ready: boolean;
    statusLabel: "Ready" | "Setup Required";
    missingSteps: string[];
    manualInstructions: string[];
}

export interface DashboardGitSnapshot {
    isGitRepo: boolean;
    repoRoot?: string;
    repoDisplayName: string;
    branch: string;
    detached: boolean;
    hasRemote: boolean;
    remoteUrl?: string;
    hasConflicts: boolean;
    hasUnrelatedStaged: boolean;
    stagedFiles: string[];
    hasStagedSensitive: boolean;
    files: DashboardFileEntry[];
    counts: {
        totalEligible: number;
        modified: number;
        added: number;
        deleted: number;
        protected: number;
    };
    recentCommits: RecentGitCommit[];
}

export interface DiffLine {
    type: "context" | "add" | "del" | "meta";
    oldLine?: number;
    newLine?: number;
    content: string;
}

export interface DiffHunk {
    header: string;
    lines: DiffLine[];
}

export interface FileDiffDetail {
    relativePath: string;
    absolutePath: string;
    changeType: "modified" | "added" | "deleted";
    additions: number;
    deletions: number;
    hunks: DiffHunk[];
    isBinary?: boolean;
    previewOmitted?: boolean;
}

export interface DiffPreviewResult {
    combinedDiff: string;
    files: FileDiffDetail[];
    totalAdditions: number;
    totalDeletions: number;
}

export class NoChangesError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "NoChangesError";
    }
}

export class NonRetryableSyncError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "NonRetryableSyncError";
    }
}

export class ValidationConcurrentChangeError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ValidationConcurrentChangeError";
    }
}

export class PushFailedError extends Error {
    public readonly pendingPush: PendingPushInfo;
    public readonly failureKind: PushFailureKind;
    public readonly files: string[];

    constructor(
        message: string,
        pendingPush: PendingPushInfo,
        failureKind: PushFailureKind,
        files: string[]
    ) {
        super(message);
        this.name = "PushFailedError";
        this.pendingPush = pendingPush;
        this.failureKind = failureKind;
        this.files = files;
    }
}

/**
 * Checks whether a directory resides inside a Git working tree.
 */
export async function isGitRepository(root: string): Promise<boolean> {
    if (!root || !fs.existsSync(root)) {
        return false;
    }
    try {
        const git = simpleGit(root);
        const top = await git.revparse(["--show-toplevel"]);
        return Boolean(top.trim());
    } catch {
        return false;
    }
}

/**
 * Resolves the normalized Git repository top-level directory.
 */
export async function resolveRepoRoot(root: string): Promise<string> {
    if (!root || !fs.existsSync(root)) {
        throw new NonRetryableSyncError("Workspace folder does not exist.");
    }
    const git = simpleGit(root);
    try {
        const repoRoot = (await git.revparse(["--show-toplevel"])).trim();
        if (!repoRoot) {
            throw new NonRetryableSyncError("Workspace is not a Git repository.");
        }
        return path.resolve(repoRoot);
    } catch (error) {
        const msg = String(error);
        if (/not a git repository/i.test(msg)) {
            throw new NonRetryableSyncError("Workspace is not a Git repository.");
        }
        throw error;
    }
}

/**
 * Detects any staged changes in the Git index, including renames and copies.
 */
function hasStagedChanges(status: StatusResult): boolean {
    return status.files.some(
        file => file.index !== " " && file.index !== "?" && file.index !== "!"
    );
}

function getStagedFilePaths(status: StatusResult): string[] {
    return status.files
        .filter(file => file.index !== " " && file.index !== "?" && file.index !== "!")
        .map(file => file.path.replace(/\\/g, "/"));
}

function listStagedRelativePaths(repoRoot: string, status: StatusResult): string[] {
    const res = spawnSync("git", ["diff", "--cached", "--name-only", "-z"], {
        cwd: repoRoot,
        encoding: "utf8",
        windowsHide: true
    });
    if (res.status === 0 && res.stdout) {
        const paths = res.stdout
            .split("\0")
            .map(entry => entry.trim().replace(/\\/g, "/"))
            .filter(Boolean);
        if (paths.length > 0) {
            return [...new Set(paths)].sort((a, b) => a.localeCompare(b));
        }
    }
    return [...new Set(getStagedFilePaths(status))].sort((a, b) => a.localeCompare(b));
}

/**
 * Unstages all currently staged index changes without modifying working directory files.
 */
export async function unstageAllChanges(root: string): Promise<string[]> {
    const repoRoot = await resolveRepoRoot(root);
    const git = simpleGit(repoRoot);
    const status = await git.status();
    const staged = listStagedRelativePaths(repoRoot, status);
    if (staged.length === 0) {
        return [];
    }

    if (await refExists(repoRoot, "HEAD")) {
        await git.raw(["reset", "-q", "HEAD"]);
    } else {
        await git.raw(["rm", "--cached", "-r", "-q", "--ignore-unmatch", "."]);
    }
    return staged;
}

/**
 * Classifies Git push/fetch failures to prevent unsafe or endless retries.
 */
export function classifyPushError(error: unknown): PushFailureKind {
    const text = String(error);
    if (
        /non-fast-forward|fetch first|updates were rejected|tip of your current branch is behind|cannot lock ref/i.test(text)
    ) {
        return "diverged";
    }
    if (
        /authentication failed|permission denied|could not read username|invalid username|access denied|403|401|publickey/i.test(text)
    ) {
        return "auth";
    }
    if (
        /does not appear to be a git repository|repository .* not found|no such remote|could not find remote|no configured push destination/i.test(text)
    ) {
        return "missing-remote";
    }
    if (
        /could not resolve host|timed out|timeout|econnrefused|ehostunreach|enetunreach|connection reset|failed to connect|unable to access|network/i.test(text)
    ) {
        return "network";
    }
    return "unknown";
}

export function isTransientPushFailure(kind: PushFailureKind): boolean {
    return kind === "network" || kind === "unknown";
}

function runGitExitZero(repoRoot: string, args: string[]): boolean {
    const result = spawnSync("git", args, {
        cwd: repoRoot,
        encoding: "utf8",
        windowsHide: true
    });
    return result.status === 0;
}

async function refExists(repoRoot: string, ref: string): Promise<boolean> {
    return runGitExitZero(repoRoot, ["rev-parse", "--verify", "--quiet", ref]);
}

/**
 * Validates that a configured remote URL points strictly to GitHub over HTTPS or SSH.
 */
export function isValidGitHubRemoteUrl(remoteUrl: string | undefined): boolean {
    if (!remoteUrl) {
        return false;
    }
    const trimmed = remoteUrl.trim();
    if (!trimmed) {
        return false;
    }

    // SCP-style SSH: git@github.com:owner/repo(.git)?
    const scpMatch = trimmed.match(/^git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
    if (scpMatch) {
        const owner = scpMatch[1];
        const repo = scpMatch[2];
        return owner !== "." && owner !== ".." && repo !== "." && repo !== "..";
    }

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return false;
    }

    if (parsed.hostname.toLowerCase() !== "github.com") {
        return false;
    }
    if (parsed.search || parsed.hash) {
        return false;
    }

    if (parsed.protocol === "ssh:") {
        if (parsed.username && parsed.username !== "git") {
            return false;
        }
    } else if (parsed.protocol !== "https:") {
        return false;
    }

    const segments = parsed.pathname.replace(/^\/+|\/+$/g, "").split("/");
    if (segments.length !== 2) {
        return false;
    }
    const [owner, rawRepo] = segments;
    const repo = rawRepo.replace(/\.git$/i, "");
    return Boolean(
        owner &&
        repo &&
        owner !== "." &&
        owner !== ".." &&
        repo !== "." &&
        repo !== ".." &&
        /^[A-Za-z0-9_.-]+$/.test(owner) &&
        /^[A-Za-z0-9_.-]+$/.test(repo)
    );
}

function getConfiguredOriginUrl(
    repoRoot: string,
    originRemote?: { refs?: { push?: string; fetch?: string } }
): string | undefined {
    const res = spawnSync(
        "git",
        ["config", "--get", "remote.origin.url"],
        { cwd: repoRoot, encoding: "utf8", windowsHide: true }
    );
    if (res.status === 0 && res.stdout.trim()) {
        return res.stdout.trim();
    }
    return originRemote?.refs?.push || originRemote?.refs?.fetch;
}

function resolveUpstreamBranch(repoRoot: string): string | undefined {
    const res = spawnSync(
        "git",
        ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
        { cwd: repoRoot, encoding: "utf8", windowsHide: true }
    );
    if (res.status !== 0) {
        return undefined;
    }
    const upstream = (res.stdout || "").trim();
    return upstream || undefined;
}

function resolveGitDir(repoRoot: string): string | undefined {
    const dotGit = path.join(repoRoot, ".git");
    try {
        if (fs.statSync(dotGit).isDirectory()) {
            return dotGit;
        }
    } catch {
        // Fall through to git rev-parse for worktrees/submodules.
    }
    const res = spawnSync("git", ["rev-parse", "--git-dir"], {
        cwd: repoRoot,
        encoding: "utf8",
        windowsHide: true
    });
    if (res.status !== 0 || !res.stdout) {
        return undefined;
    }
    return path.resolve(repoRoot, res.stdout.trim());
}

function detectAmbiguousRepoState(repoRoot: string, status: StatusResult): string | undefined {
    if (status.conflicted.length > 0) {
        return "Git merge conflicts detected. Resolve conflicts manually first.";
    }
    if (status.detached) {
        return "Detached HEAD detected. Checkout a branch first.";
    }

    const gitDir = resolveGitDir(repoRoot);
    if (!gitDir) {
        return undefined;
    }

    const markerChecks: Array<{ marker: string; label: string }> = [
        { marker: "MERGE_HEAD", label: "merge" },
        { marker: "REBASE_HEAD", label: "rebase" },
        { marker: "rebase-merge", label: "rebase" },
        { marker: "rebase-apply", label: "rebase" },
        { marker: "CHERRY_PICK_HEAD", label: "cherry-pick" },
        { marker: "REVERT_HEAD", label: "revert" }
    ];

    for (const check of markerChecks) {
        if (fs.existsSync(path.join(gitDir, check.marker))) {
            return `A Git ${check.label} is in progress. Complete or abort it manually first.`;
        }
    }

    return undefined;
}

/**
 * Verifies manual GitHub setup prerequisites without modifying the repository or remotes.
 */
export async function getRepositorySetupStatus(root: string): Promise<RepositorySetupStatus> {
    if (!root) {
        return {
            hasWorkspace: false,
            isGitRepo: false,
            hasInitialCommit: false,
            hasRemote: false,
            isGitHubRemote: false,
            branch: "—",
            detached: false,
            hasUpstream: false,
            ready: false,
            statusLabel: "Setup Required",
            missingSteps: ["Open a project folder"],
            manualInstructions: ["Open your project folder in VS Code to begin manual Git setup."]
        };
    }

    if (!(await isGitRepository(root))) {
        return {
            hasWorkspace: true,
            isGitRepo: false,
            hasInitialCommit: false,
            hasRemote: false,
            isGitHubRemote: false,
            branch: "—",
            detached: false,
            hasUpstream: false,
            ready: false,
            statusLabel: "Setup Required",
            missingSteps: [
                "Initialize Git repository",
                "Create initial commit",
                "Add GitHub remote",
                "Perform initial manual push"
            ],
            manualInstructions: [
                "git init",
                "git branch -M main",
                "git add README.md",
                "git commit -m \"Initial commit\"",
                "git remote add origin https://github.com/<username>/<repo>.git",
                "git push -u origin main"
            ]
        };
    }

    const repoRoot = await resolveRepoRoot(root);
    const git = simpleGit(repoRoot);
    const status = await git.status();
    const remotes = await git.getRemotes(true);
    const origin = remotes.find(item => item.name === "origin");
    const remoteUrl = origin ? getConfiguredOriginUrl(repoRoot, origin) : undefined;
    const hasRemote = Boolean(origin && remoteUrl);
    const isGitHubRemote = isValidGitHubRemoteUrl(remoteUrl);
    const branch = status.current || (status.detached ? "HEAD (detached)" : "main");
    const hasInitialCommit = await refExists(repoRoot, "HEAD");
    const upstreamBranch = !status.detached ? resolveUpstreamBranch(repoRoot) : undefined;
    const hasUpstream = Boolean(!status.detached && upstreamBranch);
    const ambiguousReason = detectAmbiguousRepoState(repoRoot, status);

    const missingSteps: string[] = [];
    const manualInstructions: string[] = [];

    if (!hasInitialCommit) {
        missingSteps.push("Create initial commit");
        manualInstructions.push("git add <initial-files>", "git commit -m \"Initial commit\"");
    }
    if (!hasRemote) {
        missingSteps.push("Configure GitHub 'origin' remote");
        manualInstructions.push("git remote add origin https://github.com/<username>/<repo>.git");
    } else if (!isGitHubRemote) {
        missingSteps.push("Use a GitHub HTTPS or SSH URL for 'origin'");
        manualInstructions.push("git remote set-url origin https://github.com/<username>/<repo>.git");
    }
    if (status.detached) {
        missingSteps.push("Checkout a local branch");
        manualInstructions.push("git checkout -b main");
    } else if (!hasUpstream) {
        missingSteps.push(`Push branch '${branch}' with upstream tracking`);
        manualInstructions.push(`git push -u origin ${branch}`);
    }

    const ready = Boolean(
        hasInitialCommit &&
        hasRemote &&
        isGitHubRemote &&
        !status.detached &&
        hasUpstream
    );

    return {
        hasWorkspace: true,
        isGitRepo: true,
        hasInitialCommit,
        hasRemote,
        remoteName: origin?.name,
        remoteUrl,
        isGitHubRemote,
        branch,
        detached: status.detached,
        hasUpstream,
        upstreamBranch,
        ambiguousReason,
        ready,
        statusLabel: ready ? "Ready" : "Setup Required",
        missingSteps,
        manualInstructions
    };
}

/**
 * Throws a NonRetryableSyncError if any manual setup prerequisite or ambiguous state prevents AutoPush.
 */
export async function assertRepositoryReadyForAutoPush(root: string): Promise<RepositorySetupStatus> {
    const setup = await getRepositorySetupStatus(root);

    if (!setup.hasWorkspace) {
        throw new NonRetryableSyncError("Open a project folder to get started.");
    }
    if (!setup.isGitRepo) {
        throw new NonRetryableSyncError(
            "Workspace is not a Git repository. Run 'git init', create an initial commit, and push manually first."
        );
    }
    if (!setup.hasRemote) {
        throw new NonRetryableSyncError("No origin remote configured.");
    }
    if (!setup.isGitHubRemote) {
        throw new NonRetryableSyncError(
            "Origin remote must point to a GitHub HTTPS or SSH repository (https://github.com/... or git@github.com:...). Non-GitHub remotes cannot activate AutoPush."
        );
    }
    if (!setup.hasInitialCommit) {
        throw new NonRetryableSyncError(
            "Manual setup required: create your initial commit and perform your first push ('git push -u origin <branch>') before enabling AutoPush."
        );
    }
    if (setup.ambiguousReason) {
        throw new NonRetryableSyncError(setup.ambiguousReason);
    }
    if (!setup.hasUpstream) {
        throw new NonRetryableSyncError(
            `Manual setup required: push '${setup.branch}' with upstream tracking ('git push -u origin ${setup.branch}') first.`
        );
    }

    return setup;
}

async function isAncestor(
    repoRoot: string,
    ancestor: string,
    descendant: string
): Promise<boolean> {
    return runGitExitZero(repoRoot, ["merge-base", "--is-ancestor", ancestor, descendant]);
}

/**
 * Unstages paths staged during a failed commit attempt without touching working files.
 */
async function unstagePathsSafely(
    git: SimpleGit,
    repoRoot: string,
    paths: string[]
): Promise<void> {
    if (paths.length === 0) {
        return;
    }
    try {
        if (await refExists(repoRoot, "HEAD")) {
            await git.raw(["reset", "-q", "HEAD", "--", ...paths]);
        } else {
            await git.raw(["rm", "--cached", "-r", "-q", "--ignore-unmatch", "--", ...paths]);
        }
    } catch {
        // Best-effort cleanup so original error surfaces intact.
    }
}

function filterActionablePaths(
    repoRoot: string,
    status: StatusResult,
    absolutePaths: string[]
): string[] {
    const safeRelative = getSafeRelativePaths(repoRoot, absolutePaths);
    const nonIgnored = filterGitIgnoredPaths(repoRoot, safeRelative);

    if (nonIgnored.length === 0) {
        return [];
    }

    const trackedChanges = status.files.map(file => file.path.replace(/\\/g, "/"));

    return nonIgnored.filter(rel => {
        const abs = path.resolve(repoRoot, rel);
        try {
            const stat = fs.lstatSync(abs);
            if (!stat.isDirectory()) {
                return true;
            }
        } catch {
            // Path does not exist on disk: keep only if Git tracks it (deletion).
        }

        const prefix = `${rel}/`;
        return trackedChanges.some(
            tracked => tracked === rel || tracked.startsWith(prefix)
        );
    });
}

export interface ValidationBatchTarget {
    relativePath: string;
    absolutePath: string;
    changeType: ValidationChangeType;
}

export interface ResolvedValidationBatch {
    repoRoot: string;
    detached: boolean;
    hasConflicts: boolean;
    hasUnrelatedStaged: boolean;
    preStagedPaths: string[];
    targets: ValidationBatchTarget[];
}

/**
 * Resolves eligible files and their Git change types prior to validation/staging.
 */
export async function resolveValidationBatch(
    root: string,
    candidateAbsolutePaths?: string[],
    includeStaged = false
): Promise<ResolvedValidationBatch> {
    const repoRoot = await resolveRepoRoot(root);
    const git = simpleGit(repoRoot);
    const status = await git.status();
    const preStagedPaths = listStagedRelativePaths(repoRoot, status);
    const stagedSet = new Set(preStagedPaths);

    const statusByRel = new Map(
        status.files.map(file => [file.path.replace(/\\/g, "/"), file])
    );

    const isDirtyInStatus = (rel: string): boolean => {
        if (statusByRel.has(rel)) {
            return true;
        }
        for (const p of statusByRel.keys()) {
            if (p.endsWith("/") && rel.startsWith(p)) {
                return true;
            }
        }
        return false;
    };

    const targetRels = candidateAbsolutePaths
        ? filterActionablePaths(repoRoot, status, candidateAbsolutePaths)
            .filter(isDirtyInStatus)
        : (() => {
            const workingCandidates = status.files
                .filter(file =>
                    (file.index === " " && file.working_dir !== " ") ||
                    (file.index === "?" && file.working_dir === "?")
                )
                .map(file => path.resolve(repoRoot, file.path));
            const safe = getSafeRelativePaths(repoRoot, workingCandidates);
            return filterGitIgnoredPaths(repoRoot, safe);
        })();

    const allTargetRels = includeStaged
        ? [...new Set([...targetRels, ...preStagedPaths.filter(p => !isSensitivePath(p))])]
        : targetRels;

    const targets: ValidationBatchTarget[] = [];
    for (const rel of allTargetRels) {
        const abs = path.resolve(repoRoot, rel);
        const st = statusByRel.get(rel);
        let changeType: ValidationChangeType = "modified";
        if ((st?.index === "?" && st?.working_dir === "?") || st?.index === "A") {
            changeType = "added";
        } else if (st?.working_dir === "D" || st?.index === "D" || !fs.existsSync(abs)) {
            changeType = "deleted";
        } else if (stagedSet.has(rel) && st?.index === "A") {
            changeType = "added";
        }
        targets.push({
            relativePath: rel,
            absolutePath: abs,
            changeType
        });
    }

    return {
        repoRoot,
        detached: status.detached,
        hasConflicts: status.conflicted.length > 0,
        hasUnrelatedStaged: hasStagedChanges(status),
        preStagedPaths,
        targets
    };
}

export async function getUnstagedFiles(
    root: string
): Promise<string[]> {

    const setup = await assertRepositoryReadyForAutoPush(root);
    const repoRoot = await resolveRepoRoot(root);
    const git = simpleGit(repoRoot);
    const status = await git.status();

    if (setup.ambiguousReason) {
        throw new NonRetryableSyncError(setup.ambiguousReason);
    }

    if (status.conflicted.length > 0) {
        throw new NonRetryableSyncError("Resolve Git merge conflicts first.");
    }

    if (hasStagedChanges(status)) {
        throw new NonRetryableSyncError(
            "You already have staged changes. Commit or unstage them first."
        );
    }

    const candidates = status.files
        .filter(file =>
            (file.index === " " && file.working_dir !== " ") ||
            (file.index === "?" && file.working_dir === "?")
        )
        .map(file => path.resolve(repoRoot, file.path));

    const safeRelative = getSafeRelativePaths(repoRoot, candidates);
    const nonIgnored = filterGitIgnoredPaths(repoRoot, safeRelative);

    return nonIgnored.map(rel => path.resolve(repoRoot, rel));
}

export interface ExpectedValidatedFile {
    changeType: ValidationChangeType;
    fingerprint: string;
}

export interface SyncOptions {
    includeStaged?: boolean;
    expectedValidated?: ReadonlyMap<string, ExpectedValidatedFile>;
}

function assertPathsMatchExpectedValidation(
    repoRoot: string,
    paths: string[],
    expectedValidated?: ReadonlyMap<string, ExpectedValidatedFile>
): void {
    if (!expectedValidated || expectedValidated.size === 0) {
        return;
    }

    for (const rel of paths) {
        const expected = expectedValidated.get(rel);
        if (!expected) {
            continue;
        }

        const current = computeFileFingerprint(
            path.resolve(repoRoot, rel),
            expected.changeType
        );
        if (current !== expected.fingerprint) {
            throw new ValidationConcurrentChangeError(
                `File '${rel}' changed after validation and must be re-validated.`
            );
        }
    }
}

export async function syncFiles(
    root: string,
    absolutePaths: string[],
    customMessage?: string,
    options?: SyncOptions
): Promise<SyncResult> {

    const repoRoot = await resolveRepoRoot(root);
    const git: SimpleGit = simpleGit(repoRoot);

    const initialStatus = await git.status();

    if (initialStatus.detached) {
        throw new NonRetryableSyncError("Detached HEAD detected. Checkout a branch first.");
    }

    if (initialStatus.conflicted.length > 0) {
        throw new NonRetryableSyncError("Git conflicts detected. Resolve them first.");
    }

    const ambiguousReason = detectAmbiguousRepoState(repoRoot, initialStatus);
    if (ambiguousReason) {
        throw new NonRetryableSyncError(ambiguousReason);
    }

    const preStagedPaths = listStagedRelativePaths(repoRoot, initialStatus);
    if (preStagedPaths.some(p => isSensitivePath(p))) {
        throw new NonRetryableSyncError(
            "Sensitive file staged in Git index. Unstage it before committing."
        );
    }

    const includeStaged = Boolean(options?.includeStaged);
    if (!includeStaged && hasStagedChanges(initialStatus)) {
        throw new NonRetryableSyncError(
            "Unrelated staged changes detected. Commit or unstage them first."
        );
    }

    const remotes = await git.getRemotes(true);
    const remote = remotes.find(item => item.name === "origin");

    if (!remote) {
        throw new NonRetryableSyncError("No origin remote configured.");
    }

    const remoteUrl = getConfiguredOriginUrl(repoRoot, remote);
    if (!isValidGitHubRemoteUrl(remoteUrl)) {
        throw new NonRetryableSyncError(
            "Origin remote must point to a GitHub HTTPS or SSH repository. Non-GitHub remotes are rejected."
        );
    }

    const branch = initialStatus.current;

    if (!branch) {
        throw new NonRetryableSyncError("Unable to detect current Git branch.");
    }

    if (!(await refExists(repoRoot, "HEAD"))) {
        throw new NonRetryableSyncError(
            "Initial commit required. Create your first commit and push manually before using AutoPush."
        );
    }

    if (!resolveUpstreamBranch(repoRoot)) {
        throw new NonRetryableSyncError(
            `Upstream tracking branch not configured. Run 'git push -u origin ${branch}' manually first.`
        );
    }

    const paths = filterActionablePaths(repoRoot, initialStatus, absolutePaths);

    if (paths.length === 0 && !(includeStaged && preStagedPaths.length > 0)) {
        throw new NoChangesError("No eligible file changes found.");
    }

    assertPathsMatchExpectedValidation(repoRoot, paths, options?.expectedValidated);

    // Stage only the eligible files selected by AutoPush.
    if (paths.length > 0) {
        await git.raw(["add", "-A", "--", ...paths]);
    }

    const newlyStagedSet = new Set(preStagedPaths);
    const pathsToRollback = paths.filter(rel => !newlyStagedSet.has(rel));

    let committed = false;
    let message = "";
    let stagedFiles: string[] = [];

    try {
        assertPathsMatchExpectedValidation(repoRoot, paths, options?.expectedValidated);

        const stagedStatus = await git.status();
        stagedFiles = getStagedFilePaths(stagedStatus);

        if (stagedFiles.length === 0) {
            throw new NoChangesError("No changes available to commit.");
        }

        const diff = await git.diff(["--cached"]);

        const trimmedCustom = customMessage?.trim();
        message = trimmedCustom
            ? trimmedCustom
            : await generateCommitMessage(
                diff,
                stagedFiles
            );

        // Create a normal commit, never amend an existing commit.
        await git.commit(message);
        committed = true;
    } catch (error) {
        if (!committed) {
            await unstagePathsSafely(git, repoRoot, pathsToRollback);
        }
        throw error;
    }

    const commitHash = (await git.revparse(["HEAD"])).trim();

    try {
        // Never force push or perform initial upstream push; require existing upstream tracking.
        await git.raw([
            "push",
            "origin",
            branch
        ]);

        return {
            message,
            pushed: true,
            files: stagedFiles,
            commitHash,
            branch
        };

    } catch (error) {
        const failureKind = classifyPushError(error);
        const errorText = String(error);
        const pendingPush: PendingPushInfo = {
            repoRoot,
            commitHash,
            branch,
            message,
            createdAt: new Date().toISOString(),
            retryCount: 0,
            lastError: errorText,
            failureKind,
            blockedReason: isTransientPushFailure(failureKind)
                ? undefined
                : `Push blocked (${failureKind}): ${errorText}`
        };

        throw new PushFailedError(
            `Commit created successfully, but push failed. ` +
            `Commit: ${message}. Error: ${errorText}`,
            pendingPush,
            failureKind,
            stagedFiles
        );
    }
}

/**
 * Retries pushing a previously preserved local commit without creating duplicate commits.
 */
export async function retryPendingPush(
    root: string,
    pending: PendingPushInfo
): Promise<RetryPushResult> {

    const repoRoot = await resolveRepoRoot(root);

    if (path.resolve(repoRoot).toLowerCase() !== path.resolve(pending.repoRoot).toLowerCase()) {
        return {
            status: "cleared",
            reason: "Pending push belonged to a different repository."
        };
    }

    const git = simpleGit(repoRoot);
    const status = await git.status();

    if (status.detached) {
        return {
            status: "blocked",
            failureKind: "detached",
            reason: `Detached HEAD detected. Checkout branch '${pending.branch}' to push.`
        };
    }

    if (status.conflicted.length > 0) {
        return {
            status: "blocked",
            failureKind: "unknown",
            reason: "Git conflicts detected. Resolve them before pushing."
        };
    }

    const remotes = await git.getRemotes(true);
    const origin = remotes.find(item => item.name === "origin");
    if (!origin) {
        return {
            status: "blocked",
            failureKind: "missing-remote",
            reason: "No origin remote configured."
        };
    }

    const remoteUrl = getConfiguredOriginUrl(repoRoot, origin);
    if (!isValidGitHubRemoteUrl(remoteUrl)) {
        return {
            status: "blocked",
            failureKind: "missing-remote",
            reason: "Origin remote must point to a GitHub HTTPS or SSH repository."
        };
    }

    const remoteRef = `refs/remotes/origin/${pending.branch}`;

    if (status.current !== pending.branch) {
        if (
            (await refExists(repoRoot, pending.commitHash)) &&
            (await refExists(repoRoot, remoteRef)) &&
            (await isAncestor(repoRoot, pending.commitHash, remoteRef))
        ) {
            return {
                status: "already-pushed",
                reason: `Pending commit is already pushed on 'origin/${pending.branch}'.`
            };
        }

        return {
            status: "blocked",
            failureKind: "branch-changed",
            reason:
                `Branch changed from '${pending.branch}' to '${status.current ?? "unknown"}'. ` +
                `Switch back to '${pending.branch}' or push commit ${pending.commitHash.slice(0, 7)} manually.`
        };
    }

    if (
        !(await refExists(repoRoot, pending.commitHash)) ||
        !(await isAncestor(repoRoot, pending.commitHash, "HEAD"))
    ) {
        return {
            status: "cleared",
            reason: "Pending commit is no longer present on the current branch."
        };
    }

    // Fetch remote branch state to detect manual pushes or divergence safely.
    try {
        await git.raw([
            "fetch",
            "origin",
            `+refs/heads/${pending.branch}:refs/remotes/origin/${pending.branch}`
        ]);
    } catch (error) {
        const text = String(error);
        if (!/couldn't find remote ref/i.test(text)) {
            const kind = classifyPushError(error);
            return {
                status: isTransientPushFailure(kind) ? "failed" : "blocked",
                failureKind: kind,
                reason: text
            };
        }
    }

    if (await refExists(repoRoot, remoteRef)) {
        if (await isAncestor(repoRoot, pending.commitHash, remoteRef)) {
            return {
                status: "already-pushed",
                reason: `Commit '${pending.message}' is already on origin/${pending.branch}.`
            };
        }

        if (!(await isAncestor(repoRoot, remoteRef, "HEAD"))) {
            return {
                status: "blocked",
                failureKind: "diverged",
                reason:
                    `Remote branch 'origin/${pending.branch}' has diverged. ` +
                    `Pull or rebase manually before pushing.`
            };
        }
    }

    try {
        await git.raw([
            "push",
            "origin",
            pending.branch
        ]);

        return {
            status: "pushed",
            message: pending.message
        };
    } catch (error) {
        const kind = classifyPushError(error);
        return {
            status: isTransientPushFailure(kind) ? "failed" : "blocked",
            failureKind: kind,
            reason: String(error)
        };
    }
}

function parseRepoDisplayName(remoteUrl: string | undefined, repoRoot: string): string {
    if (remoteUrl) {
        const match = remoteUrl.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/i);
        if (match) {
            return `${match[1]} / ${match[2]}`;
        }
    }
    return path.basename(repoRoot) || repoRoot;
}

function formatDirectoryLabel(relativePath: string): string {
    const dir = path.posix.dirname(relativePath);
    if (!dir || dir === ".") {
        return "/";
    }
    return `${dir}/`;
}

function safeFileMtimeIso(absPath: string): string | undefined {
    try {
        const stat = fs.statSync(absPath);
        return stat.mtime.toISOString();
    } catch {
        return undefined;
    }
}

function readRecentCommits(repoRoot: string, branch: string, limit = 10): RecentGitCommit[] {
    if (!runGitExitZero(repoRoot, ["rev-parse", "--verify", "--quiet", "HEAD"])) {
        return [];
    }

    const res = spawnSync(
        "git",
        ["log", `-n`, String(limit), "--format=%H%x1f%s%x1f%cI"],
        { cwd: repoRoot, encoding: "utf8", windowsHide: true }
    );

    if (res.status !== 0 || !res.stdout) {
        return [];
    }

    const remoteRef = `refs/remotes/origin/${branch}`;
    const hasRemoteRef = branch
        ? runGitExitZero(repoRoot, ["rev-parse", "--verify", "--quiet", remoteRef])
        : false;

    const commits: RecentGitCommit[] = [];
    for (const line of res.stdout.split(/\r?\n/)) {
        if (!line.trim()) {
            continue;
        }
        const [hash, subject, committedAt] = line.split("\x1f");
        if (!hash) {
            continue;
        }
        const pushed = hasRemoteRef
            ? runGitExitZero(repoRoot, ["merge-base", "--is-ancestor", hash, remoteRef])
            : false;
        commits.push({
            hash,
            subject: subject || "(no commit message)",
            committedAt: committedAt || "",
            branch: branch || "HEAD",
            pushed
        });
    }
    return commits;
}

/**
 * Inspects repository status, eligible changes, protected files, and recent commits for the dashboard.
 */
export async function getDashboardSnapshot(root: string): Promise<DashboardGitSnapshot> {
    if (!root || !(await isGitRepository(root))) {
        return {
            isGitRepo: false,
            repoRoot: root || undefined,
            repoDisplayName: root ? path.basename(root) : "No workspace",
            branch: "—",
            detached: false,
            hasRemote: false,
            hasConflicts: false,
            hasUnrelatedStaged: false,
            stagedFiles: [],
            hasStagedSensitive: false,
            files: [],
            counts: {
                totalEligible: 0,
                modified: 0,
                added: 0,
                deleted: 0,
                protected: 0
            },
            recentCommits: []
        };
    }

    const repoRoot = await resolveRepoRoot(root);
    const git = simpleGit(repoRoot);
    const status = await git.status();
    const remotes = await git.getRemotes(true);
    const origin = remotes.find(item => item.name === "origin");
    const remoteUrl = origin ? getConfiguredOriginUrl(repoRoot, origin) : undefined;
    const branch = status.current || (status.detached ? "HEAD (detached)" : "unknown");

    const fileEntries = new Map<string, DashboardFileEntry>();

    const workingCandidates = status.files.filter(file =>
        (file.index === " " && file.working_dir !== " ") ||
        (file.index === "?" && file.working_dir === "?")
    );

    const eligibleCandidatePaths = workingCandidates.map(file =>
        path.resolve(repoRoot, file.path)
    );
    const safePaths = new Set(getSafeRelativePaths(repoRoot, eligibleCandidatePaths));
    const nonIgnoredPaths = new Set(filterGitIgnoredPaths(repoRoot, [...safePaths]));

    for (const file of workingCandidates) {
        const rel = file.path.replace(/\\/g, "/");
        const abs = path.resolve(repoRoot, rel);

        if (isSensitivePath(rel)) {
            fileEntries.set(rel, {
                relativePath: rel,
                fileName: path.posix.basename(rel),
                directory: formatDirectoryLabel(rel),
                absolutePath: abs,
                changeType: "ignored",
                lastModifiedIso: safeFileMtimeIso(abs),
                protected: true
            });
            continue;
        }

        if (!nonIgnoredPaths.has(rel)) {
            continue;
        }

        const changeType: DashboardChangeType = file.index === "?"
            ? "added"
            : file.working_dir === "D"
                ? "deleted"
                : "modified";

        fileEntries.set(rel, {
            relativePath: rel,
            fileName: path.posix.basename(rel),
            directory: formatDirectoryLabel(rel),
            absolutePath: abs,
            changeType,
            lastModifiedIso: changeType === "deleted" ? undefined : safeFileMtimeIso(abs),
            protected: false
        });
    }

    // Surface sensitive files even when ignored by .gitignore so users see they are protected.
    const ignoredRes = spawnSync(
        "git",
        ["status", "--porcelain=v1", "--ignored=matching", "-u", "-z"],
        { cwd: repoRoot, encoding: "utf8", windowsHide: true }
    );
    if (ignoredRes.status === 0 && ignoredRes.stdout) {
        for (const token of ignoredRes.stdout.split("\0")) {
            if (!token.startsWith("!! ")) {
                continue;
            }
            const rel = token.slice(3).replace(/\\/g, "/").replace(/\/$/, "");
            if (!rel || fileEntries.has(rel)) {
                continue;
            }
            if (/^\.git(\/|$)|^node_modules(\/|$)|^dist(\/|$)|^build(\/|$)/i.test(rel)) {
                continue;
            }
            if (isSensitivePath(rel)) {
                const abs = path.resolve(repoRoot, rel);
                fileEntries.set(rel, {
                    relativePath: rel,
                    fileName: path.posix.basename(rel),
                    directory: formatDirectoryLabel(rel),
                    absolutePath: abs,
                    changeType: "ignored",
                    lastModifiedIso: safeFileMtimeIso(abs),
                    protected: true
                });
            }
        }
    }

    const files = [...fileEntries.values()].sort((a, b) => {
        if (a.protected !== b.protected) {
            return a.protected ? 1 : -1;
        }
        return a.relativePath.localeCompare(b.relativePath);
    });

    const modified = files.filter(f => f.changeType === "modified").length;
    const added = files.filter(f => f.changeType === "added").length;
    const deleted = files.filter(f => f.changeType === "deleted").length;
    const protectedCount = files.filter(f => f.protected).length;

    const stagedFiles = listStagedRelativePaths(repoRoot, status);
    const hasStagedSensitive = stagedFiles.some(rel => isSensitivePath(rel));

    return {
        isGitRepo: true,
        repoRoot,
        repoDisplayName: parseRepoDisplayName(remoteUrl, repoRoot),
        branch,
        detached: status.detached,
        hasRemote: Boolean(origin),
        remoteUrl,
        hasConflicts: status.conflicted.length > 0,
        hasUnrelatedStaged: hasStagedChanges(status),
        stagedFiles,
        hasStagedSensitive,
        files,
        counts: {
            totalEligible: modified + added + deleted,
            modified,
            added,
            deleted,
            protected: protectedCount
        },
        recentCommits: readRecentCommits(repoRoot, status.current || "")
    };
}

const MAX_PREVIEW_LINES_PER_FILE = 100;
const MAX_PREVIEW_LINE_CHARS = 220;
const MAX_COMBINED_DIFF_CHARS = 16000;

function clipPreviewLine(line: string): string {
    if (line.length <= MAX_PREVIEW_LINE_CHARS) {
        return line;
    }
    return `${line.slice(0, MAX_PREVIEW_LINE_CHARS)}...`;
}

function isGeneratedOrOversizedPreviewPath(rel: string): boolean {
    return /\.(map|vsix|min\.js|min\.css|lock)$/i.test(rel) ||
        /(^|\/)package-lock\.json$/i.test(rel);
}

function parseUnifiedDiffHunks(rawDiff: string): { hunks: DiffHunk[]; additions: number; deletions: number; isBinary: boolean; previewOmitted?: boolean } {
    if (!rawDiff.trim()) {
        return { hunks: [], additions: 0, deletions: 0, isBinary: false };
    }
    if (/^Binary files .* differ$/m.test(rawDiff)) {
        return { hunks: [], additions: 0, deletions: 0, isBinary: true };
    }

    const hunks: DiffHunk[] = [];
    let currentHunk: DiffHunk | undefined;
    let oldLine = 0;
    let newLine = 0;
    let additions = 0;
    let deletions = 0;
    let previewLineCount = 0;
    let previewTruncated = false;

    for (const line of rawDiff.split(/\r?\n/)) {
        const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/);
        if (hunkMatch) {
            oldLine = Number(hunkMatch[1]);
            newLine = Number(hunkMatch[2]);
            if (previewLineCount < MAX_PREVIEW_LINES_PER_FILE) {
                currentHunk = {
                    header: clipPreviewLine(line),
                    lines: []
                };
                hunks.push(currentHunk);
            }
            continue;
        }

        if (!currentHunk) {
            continue;
        }

        if (line.startsWith("+")) {
            additions += 1;
            if (previewLineCount < MAX_PREVIEW_LINES_PER_FILE) {
                currentHunk.lines.push({
                    type: "add",
                    newLine: newLine++,
                    content: clipPreviewLine(line.slice(1))
                });
                previewLineCount += 1;
            } else {
                previewTruncated = true;
                newLine++;
            }
        } else if (line.startsWith("-")) {
            deletions += 1;
            if (previewLineCount < MAX_PREVIEW_LINES_PER_FILE) {
                currentHunk.lines.push({
                    type: "del",
                    oldLine: oldLine++,
                    content: clipPreviewLine(line.slice(1))
                });
                previewLineCount += 1;
            } else {
                previewTruncated = true;
                oldLine++;
            }
        } else if (line.startsWith("\\")) {
            if (previewLineCount < MAX_PREVIEW_LINES_PER_FILE) {
                currentHunk.lines.push({
                    type: "meta",
                    content: clipPreviewLine(line)
                });
                previewLineCount += 1;
            }
        } else {
            if (previewLineCount < MAX_PREVIEW_LINES_PER_FILE) {
                currentHunk.lines.push({
                    type: "context",
                    oldLine: oldLine++,
                    newLine: newLine++,
                    content: clipPreviewLine(line.startsWith(" ") ? line.slice(1) : line)
                });
                previewLineCount += 1;
            } else {
                oldLine++;
                newLine++;
            }
        }
    }

    return { hunks, additions, deletions, isBinary: false, previewOmitted: previewTruncated };
}

/**
 * Generates real unified diff details and line counts for the selected eligible files.
 */
export async function getDiffForFiles(
    root: string,
    absolutePaths: string[]
): Promise<DiffPreviewResult> {
    const repoRoot = await resolveRepoRoot(root);
    const git = simpleGit(repoRoot);
    const status = await git.status();
    const eligibleRelPaths = filterActionablePaths(repoRoot, status, absolutePaths);

    const statusByPath = new Map(
        status.files.map(f => [f.path.replace(/\\/g, "/"), f])
    );
    const hasHead = await refExists(repoRoot, "HEAD");

    const files: FileDiffDetail[] = [];
    let combinedDiff = "";
    let totalAdditions = 0;
    let totalDeletions = 0;

    const appendCombinedDiff = (chunk: string) => {
        if (!chunk || combinedDiff.length >= MAX_COMBINED_DIFF_CHARS) {
            return;
        }
        const remaining = MAX_COMBINED_DIFF_CHARS - combinedDiff.length;
        combinedDiff += (combinedDiff ? "\n" : "") + chunk.slice(0, remaining);
    };

    for (const rel of eligibleRelPaths) {
        const abs = path.resolve(repoRoot, rel);
        const st = statusByPath.get(rel);
        const isUntracked = st?.index === "?" && st?.working_dir === "?";
        const isDeleted = st?.working_dir === "D";
        const generated = isGeneratedOrOversizedPreviewPath(rel);

        if (isUntracked) {
            try {
                const stat = fs.statSync(abs);
                if (generated || stat.size > 100 * 1024) {
                    files.push({
                        relativePath: rel,
                        absolutePath: abs,
                        changeType: "added",
                        additions: 0,
                        deletions: 0,
                        hunks: [],
                        previewOmitted: true
                    });
                    continue;
                }

                const buf = fs.readFileSync(abs);
                const sample = buf.subarray(0, 32768);
                const isBinary = sample.includes(0);
                if (isBinary) {
                    files.push({
                        relativePath: rel,
                        absolutePath: abs,
                        changeType: "added",
                        additions: 0,
                        deletions: 0,
                        hunks: [],
                        isBinary: true
                    });
                    appendCombinedDiff(`diff --git a/${rel} b/${rel}\nBinary file ${rel} added`);
                    continue;
                }

                const text = sample.toString("utf8");
                const rawLines = text.split(/\r?\n/);
                if (rawLines.length > 1 && rawLines[rawLines.length - 1] === "") {
                    rawLines.pop();
                }
                const previewSlice = rawLines.slice(0, MAX_PREVIEW_LINES_PER_FILE);
                const header = `@@ -0,0 +1,${previewSlice.length} @@`;
                const hunkLines: DiffLine[] = previewSlice.map((content, idx) => ({
                    type: "add",
                    newLine: idx + 1,
                    content: clipPreviewLine(content)
                }));
                const syntheticDiff = [
                    `diff --git a/${rel} b/${rel}`,
                    `new file mode 100644`,
                    `--- /dev/null`,
                    `+++ b/${rel}`,
                    `@@ -0,0 +1,${rawLines.length} @@`,
                    ...rawLines.slice(0, 120).map(l => `+${l}`)
                ].join("\n");

                appendCombinedDiff(syntheticDiff);
                totalAdditions += rawLines.length;
                files.push({
                    relativePath: rel,
                    absolutePath: abs,
                    changeType: "added",
                    additions: rawLines.length,
                    deletions: 0,
                    hunks: [{ header, lines: hunkLines }],
                    previewOmitted: rawLines.length > MAX_PREVIEW_LINES_PER_FILE
                });
            } catch {
                // Skip unreadable file cleanly.
            }
            continue;
        }

        if (generated) {
            files.push({
                relativePath: rel,
                absolutePath: abs,
                changeType: isDeleted ? "deleted" : "modified",
                additions: 0,
                deletions: 0,
                hunks: [],
                previewOmitted: true
            });
            continue;
        }

        const diffArgs = hasHead
            ? ["diff", "--no-color", "HEAD", "--", rel]
            : ["diff", "--no-color", "--", rel];
        const diffRes = spawnSync("git", diffArgs, {
            cwd: repoRoot,
            encoding: "utf8",
            windowsHide: true,
            maxBuffer: 1024 * 1024
        });
        const rawDiff = diffRes.stdout || "";
        if (rawDiff.trim()) {
            appendCombinedDiff(rawDiff);
        }

        const parsed = parseUnifiedDiffHunks(rawDiff);
        totalAdditions += parsed.additions;
        totalDeletions += parsed.deletions;

        files.push({
            relativePath: rel,
            absolutePath: abs,
            changeType: isDeleted ? "deleted" : "modified",
            additions: parsed.additions,
            deletions: parsed.deletions,
            hunks: parsed.hunks,
            isBinary: parsed.isBinary,
            previewOmitted: parsed.previewOmitted
        });
    }

    return {
        combinedDiff,
        files,
        totalAdditions,
        totalDeletions
    };
}
