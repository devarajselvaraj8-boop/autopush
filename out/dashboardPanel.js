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
Object.defineProperty(exports, "__esModule", { value: true });
exports.DashboardPanel = void 0;
const vscode = __importStar(require("vscode"));
const dashboardHtml_1 = require("./dashboardHtml");
function formatCompactError(error) {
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
class DashboardPanel {
    static currentPanel;
    panel;
    controller;
    disposables = [];
    refreshInFlight = false;
    refreshQueued = false;
    constructor(panel, controller) {
        this.panel = panel;
        this.controller = controller;
        const nonce = (0, dashboardHtml_1.getNonce)();
        this.panel.webview.html = (0, dashboardHtml_1.getDashboardHtml)(this.panel.webview.cspSource, nonce);
        this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
        this.panel.webview.onDidReceiveMessage((message) => {
            void this.handleMessage(message);
        }, null, this.disposables);
    }
    static createOrShow(controller) {
        const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One;
        if (DashboardPanel.currentPanel) {
            DashboardPanel.currentPanel.panel.reveal(column);
            void DashboardPanel.currentPanel.refresh();
            return DashboardPanel.currentPanel;
        }
        const panel = vscode.window.createWebviewPanel("autopush.dashboard", "AutoPush Dashboard", column, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: []
        });
        DashboardPanel.currentPanel = new DashboardPanel(panel, controller);
        return DashboardPanel.currentPanel;
    }
    static refreshIfVisible() {
        if (DashboardPanel.currentPanel) {
            void DashboardPanel.currentPanel.refresh();
        }
    }
    static disposeIfVisible() {
        if (DashboardPanel.currentPanel) {
            DashboardPanel.currentPanel.panel.dispose();
        }
    }
    async refresh() {
        if (this.refreshInFlight) {
            this.refreshQueued = true;
            return;
        }
        this.refreshInFlight = true;
        try {
            const payload = await this.controller.getState();
            this.postMessage({ type: "state", payload });
        }
        catch (error) {
            this.postMessage({
                type: "actionResult",
                payload: {
                    ok: false,
                    action: "refresh",
                    message: formatCompactError(error)
                }
            });
        }
        finally {
            this.refreshInFlight = false;
            if (this.refreshQueued) {
                this.refreshQueued = false;
                void this.refresh();
            }
        }
    }
    postMessage(message) {
        void this.panel.webview.postMessage(message);
    }
    async handleMessage(message) {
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
                    await this.controller.approveValidation(message.relativePath, message.fingerprint);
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
                    await this.controller.commitAndPush(message.files, message.message, message.includeStaged);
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
        }
        catch (error) {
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
    dispose() {
        DashboardPanel.currentPanel = undefined;
        while (this.disposables.length > 0) {
            const disposable = this.disposables.pop();
            disposable?.dispose();
        }
    }
}
exports.DashboardPanel = DashboardPanel;
//# sourceMappingURL=dashboardPanel.js.map