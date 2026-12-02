import * as vscode from "vscode";
import { getDashboardHtml, getNonce } from "./dashboardHtml";
import {
    DashboardPayload,
    ExtensionToWebviewMessage,
    WebviewToExtensionMessage
} from "./dashboardTypes";
import { DiffPreviewResult } from "./gitService";

export interface DashboardController {
    getState: () => Promise<DashboardPayload>;
    setAutoSync: (enabled: boolean) => Promise<void>;
    syncNow: () => Promise<void>;
    retryPush: () => Promise<void>;
    unstageAll: () => Promise<string[]>;
    approveValidation: (relativePath: string, fingerprint: string) => Promise<void>;
    clearValidationApproval: (relativePath: string) => Promise<void>;
    approveAllReview: () => Promise<number>;
    getDiff: (files: string[]) => Promise<DiffPreviewResult>;
    generateCommitDraft: (
        files: string[]
    ) => Promise<{ message: string; usedFallback: boolean; model: string }>;
    commitAndPush: (files: string[], message: string, includeStaged?: boolean) => Promise<void>;
    setOllamaModel: (model: string) => Promise<void>;
    openSettings: () => Promise<void>;
    openOutput: () => void;
}

function formatCompactError(error: unknown): string {
    const raw = (error instanceof Error ? error.message : String(error))
        .replace(/^Error:\s*/i, "")
        .replace(/\s+/g, " ")
        .trim();
    if (raw.length <= 180) {
        return raw || "Unexpected error";
    }
    return `${raw.slice(0, 177)}...`;
}

/**
 * Manages the AutoPush Webview dashboard panel separately from Git/AI logic.
 */
export class DashboardPanel {
    private static currentPanel: DashboardPanel | undefined;

    private readonly panel: vscode.WebviewPanel;
    private readonly controller: DashboardController;
    private readonly disposables: vscode.Disposable[] = [];
    private refreshInFlight = false;
    private refreshQueued = false;

    private constructor(
        panel: vscode.WebviewPanel,
        controller: DashboardController
    ) {
        this.panel = panel;
        this.controller = controller;

        const nonce = getNonce();
        this.panel.webview.html = getDashboardHtml(
            this.panel.webview.cspSource,
            nonce
        );

        this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

        this.panel.webview.onDidReceiveMessage(
            (message: WebviewToExtensionMessage) => {
                void this.handleMessage(message);
            },
            null,
            this.disposables
        );
    }

    public static createOrShow(controller: DashboardController): DashboardPanel {
        const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One;

        if (DashboardPanel.currentPanel) {
            DashboardPanel.currentPanel.panel.reveal(column);
            void DashboardPanel.currentPanel.refresh();
            return DashboardPanel.currentPanel;
        }

        const panel = vscode.window.createWebviewPanel(
            "autopush.dashboard",
            "AutoPush Dashboard",
            column,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: []
            }
        );

        DashboardPanel.currentPanel = new DashboardPanel(panel, controller);
        return DashboardPanel.currentPanel;
    }

    public static refreshIfVisible(): void {
        if (DashboardPanel.currentPanel) {
            void DashboardPanel.currentPanel.refresh();
        }
    }

    public static disposeIfVisible(): void {
        if (DashboardPanel.currentPanel) {
            DashboardPanel.currentPanel.panel.dispose();
        }
    }

    public async refresh(): Promise<void> {
        if (this.refreshInFlight) {
            this.refreshQueued = true;
            return;
        }
        this.refreshInFlight = true;
        try {
            const payload = await this.controller.getState();
            this.postMessage({ type: "state", payload });
        } catch (error) {
            this.postMessage({
                type: "actionResult",
                payload: {
                    ok: false,
                    action: "refresh",
                    message: formatCompactError(error)
                }
            });
        } finally {
            this.refreshInFlight = false;
            if (this.refreshQueued) {
                this.refreshQueued = false;
                void this.refresh();
            }
        }
    }

    private postMessage(message: ExtensionToWebviewMessage): void {
        void this.panel.webview.postMessage(message);
    }

    private async handleMessage(message: WebviewToExtensionMessage): Promise<void> {
        try {
            switch (message.type) {
                case "ready":
                case "refresh":
                    await this.refresh();
                    break;

                case "toggleAutoSync":
                    await this.controller.setAutoSync(message.enabled);
                    await this.refresh();
                    break;

                case "syncNow":
                    await this.controller.syncNow();
                    await this.refresh();
                    this.postMessage({
                        type: "actionResult",
                        payload: {
                            ok: true,
                            action: "syncNow",
                            message: "Synchronization completed."
                        }
                    });
                    break;

                case "retryPush":
                    await this.controller.retryPush();
                    await this.refresh();
                    this.postMessage({
                        type: "actionResult",
                        payload: {
                            ok: true,
                            action: "retryPush",
                            message: "Pending push resolved."
                        }
                    });
                    break;

                case "unstageAll": {
                    const unstaged = await this.controller.unstageAll();
                    await this.refresh();
                    this.postMessage({
                        type: "actionResult",
                        payload: {
                            ok: true,
                            action: "unstageAll",
                            message: unstaged.length > 0
                                ? `Unstaged ${unstaged.length} file(s). Ready to commit & push.`
                                : "No staged changes found."
                        }
                    });
                    break;
                }

                case "approveValidation":
                    await this.controller.approveValidation(
                        message.relativePath,
                        message.fingerprint
                    );
                    await this.refresh();
                    this.postMessage({
                        type: "actionResult",
                        payload: {
                            ok: true,
                            action: "approveValidation",
                            message: `Approved ${message.relativePath} for synchronization.`
                        }
                    });
                    break;

                case "clearValidationApproval":
                    await this.controller.clearValidationApproval(message.relativePath);
                    await this.refresh();
                    this.postMessage({
                        type: "actionResult",
                        payload: {
                            ok: true,
                            action: "clearValidationApproval",
                            message: `Revoked approval for ${message.relativePath}.`
                        }
                    });
                    break;

                case "approveAllReview": {
                    const count = await this.controller.approveAllReview();
                    await this.refresh();
                    this.postMessage({
                        type: "actionResult",
                        payload: {
                            ok: true,
                            action: "approveAllReview",
                            message: count > 0
                                ? `Approved ${count} file(s) requiring review.`
                                : "No reviewable files pending approval."
                        }
                    });
                    break;
                }

                case "requestDiff": {
                    const diff = await this.controller.getDiff(message.files);
                    this.postMessage({ type: "diff", payload: diff });
                    break;
                }

                case "generateCommitMessage": {
                    const draft = await this.controller.generateCommitDraft(message.files);
                    this.postMessage({ type: "commitDraft", payload: draft });
                    break;
                }

                case "commitAndPush":
                    await this.controller.commitAndPush(
                        message.files,
                        message.message,
                        message.includeStaged
                    );
                    await this.refresh();
                    this.postMessage({
                        type: "actionResult",
                        payload: {
                            ok: true,
                            action: "commitAndPush",
                            message: message.message.trim()
                                ? `Committed and pushed: ${message.message.trim()}`
                                : "Committed staged changes and pushed to GitHub."
                        }
                    });
                    break;

                case "setOllamaModel":
                    await this.controller.setOllamaModel(message.model);
                    await this.refresh();
                    break;

                case "openSettings":
                    await this.controller.openSettings();
                    break;

                case "openOutput":
                    this.controller.openOutput();
                    break;
            }
        } catch (error) {
            await this.refresh();
            this.postMessage({
                type: "actionResult",
                payload: {
                    ok: false,
                    action: message.type,
                    message: formatCompactError(error)
                }
            });
        }
    }

    public dispose(): void {
        DashboardPanel.currentPanel = undefined;
        while (this.disposables.length > 0) {
            const disposable = this.disposables.pop();
            disposable?.dispose();
        }
    }
}
