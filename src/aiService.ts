import * as vscode from "vscode";

export interface OllamaStatus {
    connected: boolean;
    url: string;
    model: string;
    availableModels: string[];
}

export interface CommitMessageGenerationResult {
    message: string;
    usedFallback: boolean;
    model: string;
}

/**
 * Checks whether the configured local Ollama server is reachable and lists installed models.
 */
export async function getOllamaStatus(): Promise<OllamaStatus> {
    const config = vscode.workspace.getConfiguration("autopush");
    const baseUrl = config.get<string>("ollamaUrl", "http://127.0.0.1:11434");
    const model = config.get<string>("ollamaModel", "gemma3:4b");

    try {
        const response = await fetch(
            `${baseUrl.replace(/\/$/, "")}/api/tags`,
            {
                method: "GET",
                signal: AbortSignal.timeout(2500)
            }
        );

        if (!response.ok) {
            return { connected: false, url: baseUrl, model, availableModels: [] };
        }

        const data = await response.json() as {
            models?: Array<{ name?: string; model?: string }>;
        };

        const availableModels = (data.models ?? [])
            .map(entry => entry.name ?? entry.model ?? "")
            .filter(Boolean);

        return {
            connected: true,
            url: baseUrl,
            model,
            availableModels
        };
    } catch {
        return {
            connected: false,
            url: baseUrl,
            model,
            availableModels: []
        };
    }
}

export async function generateCommitMessageWithMeta(
    diff: string,
    changedFiles: string[]
): Promise<CommitMessageGenerationResult> {

    const config = vscode.workspace.getConfiguration("autopush");

    const baseUrl = config.get<string>(
        "ollamaUrl",
        "http://127.0.0.1:11434"
    );

    const model = config.get<string>(
        "ollamaModel",
        "gemma3:4b"
    );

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
        const response = await fetch(
            `${baseUrl.replace(/\/$/, "")}/api/chat`,
            {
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
            }
        );

        if (!response.ok) {
            throw new Error(`Ollama HTTP ${response.status}`);
        }

        const data = await response.json() as {
            message?: { content?: string };
        };

        const message = data.message?.content
            ?.trim()
            .replace(/^["'`]+|["'`]+$/g, "")
            .split("\n")[0]
            .trim();

        if (
            message &&
            /^[a-z]+(\([a-z0-9_-]+\))?!?: .+/i.test(message) &&
            message.length <= 100
        ) {
            return {
                message,
                usedFallback: false,
                model
            };
        }

        throw new Error("Invalid AI commit message.");

    } catch (error) {
        console.warn("AI message generation failed:", error);

        return {
            message: `chore: update ${changedFiles.length} project file(s)`,
            usedFallback: true,
            model
        };
    }
}

export async function generateCommitMessage(
    diff: string,
    changedFiles: string[]
): Promise<string> {
    const result = await generateCommitMessageWithMeta(diff, changedFiles);
    return result.message;
}
