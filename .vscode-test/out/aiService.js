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
exports.getOllamaStatus = getOllamaStatus;
exports.generateCommitMessageWithMeta = generateCommitMessageWithMeta;
exports.generateCommitMessage = generateCommitMessage;
const vscode = __importStar(require("vscode"));
/**
 * Checks whether the configured local Ollama server is reachable and lists installed models.
 */
async function getOllamaStatus() {
    const config = vscode.workspace.getConfiguration("autopush");
    const baseUrl = config.get("ollamaUrl", "http://127.0.0.1:11434");
    const model = config.get("ollamaModel", "gemma3:4b");
    try {
        const response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/tags`, {
            method: "GET",
            signal: AbortSignal.timeout(2500)
        });
        if (!response.ok) {
            return { connected: false, url: baseUrl, model, availableModels: [] };
        }
        const data = await response.json();
        const availableModels = (data.models ?? [])
            .map(entry => entry.name ?? entry.model ?? "")
            .filter(Boolean);
        return {
            connected: true,
            url: baseUrl,
            model,
            availableModels
        };
    }
    catch {
        return {
            connected: false,
            url: baseUrl,
            model,
            availableModels: []
        };
    }
}
async function generateCommitMessageWithMeta(diff, changedFiles) {
    const config = vscode.workspace.getConfiguration("autopush");
    const baseUrl = config.get("ollamaUrl", "http://127.0.0.1:11434");
    const model = config.get("ollamaModel", "gemma3:4b");
    // Limit the diff to control memory and processing time.
    const limitedDiff = diff.slice(0, 12000);
    const prompt = `
You are a professional software engineer.

Generate ONE meaningful Git commit message.

Rules:
- Use conventional commit format.
- Format: type: short description
- Keep it under 72 characters.
- Use lowercase where appropriate.
- Do not use markdown.
- Do not explain your answer.

Changed files:
${changedFiles.join("\n")}

Git diff:
${limitedDiff}

Return only the commit message.
`;
    try {
        const response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/chat`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                model,
                messages: [
                    {
                        role: "user",
                        content: prompt
                    }
                ],
                stream: false,
                options: {
                    temperature: 0.2
                }
            }),
            signal: AbortSignal.timeout(60000)
        });
        if (!response.ok) {
            throw new Error(`Ollama HTTP ${response.status}`);
        }
        const data = await response.json();
        const message = data.message?.content
            ?.trim()
            .replace(/^["'`]+|["'`]+$/g, "")
            .split("\n")[0]
            .trim();
        if (message &&
            /^[a-z]+(\([a-z0-9_-]+\))?!?: .+/i.test(message) &&
            message.length <= 100) {
            return {
                message,
                usedFallback: false,
                model
            };
        }
        throw new Error("Invalid AI commit message.");
    }
    catch (error) {
        console.warn("AI message generation failed:", error);
        return {
            message: `chore: update ${changedFiles.length} project file(s)`,
            usedFallback: true,
            model
        };
    }
}
async function generateCommitMessage(diff, changedFiles) {
    const result = await generateCommitMessageWithMeta(diff, changedFiles);
    return result.message;
}
//# sourceMappingURL=aiService.js.map