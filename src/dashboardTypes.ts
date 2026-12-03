import { OllamaStatus } from "./aiService";
import { DashboardValidationSummary } from "./changeValidationService";
import {
    DashboardGitSnapshot,
    DiffPreviewResult,
    PendingPushInfo,
    RepositorySetupStatus
} from "./gitService";

export interface SyncHistoryEntry {
    id: string;
    timestamp: string;
    branch: string;
    commitHash?: string;
    message: string;
    status: "pushed" | "failed" | "pending" | "committed";
    filesCount: number;
    error?: string;
}

export interface DashboardPayload {
    hasWorkspace: boolean;
    autoSync: boolean;
    debounceSeconds: number;
    isSyncing: boolean;
    lastSyncAt?: string;
    lastError?: string;
    validationPausedReason?: string;
    pendingPush?: PendingPushInfo;
    setup: RepositorySetupStatus;
    git: DashboardGitSnapshot;
    ollama: OllamaStatus;
    validation?: DashboardValidationSummary;
    syncHistory: SyncHistoryEntry[];
}

export type WebviewToExtensionMessage =
    | { type: "ready" }
    | { type: "refresh" }
    | { type: "toggleAutoSync"; enabled: boolean }
    | { type: "syncNow" }
    | { type: "retryPush" }
    | { type: "unstageAll" }
    | { type: "approveValidation"; relativePath: string; fingerprint: string }
    | { type: "clearValidationApproval"; relativePath: string }
    | { type: "approveAllReview" }
    | { type: "requestDiff"; files: string[] }
    | { type: "generateCommitMessage"; files: string[] }
    | { type: "commitAndPush"; files: string[]; message: string; includeStaged?: boolean }
    | { type: "setOllamaModel"; model: string }
    | { type: "openSettings" }
    | { type: "openOutput" };

export type ExtensionToWebviewMessage =
    | { type: "state"; payload: DashboardPayload }
    | { type: "diff"; payload: DiffPreviewResult }
    | { type: "commitDraft"; payload: { message: string; usedFallback: boolean; model: string } }
    | { type: "actionResult"; payload: { ok: boolean; action: string; message: string } };
