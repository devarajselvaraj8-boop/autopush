import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { spawn, spawnSync } from "child_process";

export type ValidationOutcome = "VALID" | "NEEDS_REVIEW" | "REJECTED";

export type ValidationChangeType = "added" | "modified" | "deleted";

export interface FileValidationResult {
    relativePath: string;
    absolutePath: string;
    extension: string;
    changeType: ValidationChangeType;
    outcome: ValidationOutcome;
    reasons: string[];
    primaryReason: string;
    linesAdded: number;
    linesDeleted: number;
    validatorUsed: string;
    semanticValidated: boolean;
    fingerprint: string;
}

export interface BatchValidationReport {
    analyzedAt: string;
    totalAnalyzed: number;
    validCount: number;
    needsReviewCount: number;
    rejectedCount: number;
    overallOutcome: ValidationOutcome;
    blockingReason?: string;
    files: FileValidationResult[];
}

export interface ValidationEntryView extends FileValidationResult {
    approved: boolean;
}

export interface DashboardValidationSummary {
    analyzedAt: string;
    totalAnalyzed: number;
    validCount: number;
    needsReviewCount: number;
    rejectedCount: number;
    unapprovedReviewCount: number;
    overallOutcome: ValidationOutcome;
    blockingReason?: string;
    files: ValidationEntryView[];
}

interface ParsedDiffLines {
    addedLines: string[];
    deletedLines: string[];
    isBinary: boolean;
}

interface TypeScriptLike {
    ScriptTarget: { Latest: number };
    ScriptKind: { JS: number; JSX: number; TS: number; TSX: number };
    createSourceFile: (
        fileName: string,
        sourceText: string,
        languageVersion: number,
        setParentNodes?: boolean,
        scriptKind?: number
    ) => {
        parseDiagnostics?: Array<{ messageText: unknown; start?: number }>;
        getLineAndCharacterOfPosition: (pos: number) => { line: number; character: number };
    };
    flattenDiagnosticMessageText: (diag: unknown, newLine: string) => string;
}

const MAX_VALIDATION_BYTES = 256 * 1024;
const HTML_VOID_TAGS = new Set([
    "area", "base", "br", "col", "embed", "hr", "img",
    "input", "link", "meta", "param", "source", "track", "wbr"
]);
const HTML_RAW_TEXT_TAGS = new Set(["script", "style", "textarea", "title"]);
const KEYBOARD_RUNS = [
    "qwertyuiop",
    "poiuytrewq",
    "asdfghjkl",
    "lkjhgfdsa",
    "zxcvbnm",
    "mnbvcxz",
    "qazwsxedcrfvtgb",
    "yhnujmikolp"
];

const HIGH_CONFIDENCE_SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
    {
        label: "private key header",
        regex: /-----BEGIN (?:RSA |DSA |EC |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/
    },
    {
        label: "GitHub personal access token",
        regex: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/
    },
    {
        label: "AWS access key ID",
        regex: /\bAKIA[0-9A-Z]{16}\b/
    },
    {
        label: "Slack token",
        regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/
    },
    {
        label: "Stripe live secret key",
        regex: /\bsk_live_[0-9A-Za-z]{16,}\b/
    },
    {
        label: "Google API key",
        regex: /\bAIza[0-9A-Za-z\-_]{35}\b/
    },
    {
        label: "OpenAI-style secret key",
        regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/
    }
];

const ASSIGNMENT_SECRET_REGEX =
    /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|db[_-]?password|password)\b\s*[:=]\s*["']([^"'\r\n]{12,})["']/gi;

const PLACEHOLDER_SECRET_REGEX =
    /^(?:your[-_]|example|sample|placeholder|changeme|replace[-_]?me|dummy|test[-_]?(?:key|token|secret)|x{6,}|\*{6,}|<[^>]+>|\$\{[^}]+\})/i;

let cachedTsPath: string | null | undefined;

function loadTypeScript(repoRoot: string): TypeScriptLike | undefined {
    const candidates = [
        path.join(repoRoot, "node_modules", "typescript"),
        "typescript"
    ];

    if (cachedTsPath) {
        try {
            return require(cachedTsPath) as TypeScriptLike;
        } catch {
            cachedTsPath = undefined;
        }
    }

    for (const candidate of candidates) {
        try {
            const resolved = require.resolve(candidate);
            const mod = require(resolved) as TypeScriptLike;
            if (typeof mod?.createSourceFile === "function") {
                cachedTsPath = resolved;
                return mod;
            }
        } catch {
            // Try next location.
        }
    }

    return undefined;
}

function runAsyncTool(
    command: string,
    args: string[],
    cwd: string,
    stdinText: string,
    timeoutMs = 5000
): Promise<{ status: number | null; stdout: string; stderr: string; errorCode?: string }> {
    return new Promise(resolve => {
        let stdout = "";
        let stderr = "";
        let settled = false;

        const finish = (res: { status: number | null; stdout: string; stderr: string; errorCode?: string }) => {
            if (!settled) {
                settled = true;
                resolve(res);
            }
        };

        let child;
        try {
            child = spawn(command, args, { cwd, windowsHide: true });
        } catch (error) {
            const code = (error as NodeJS.ErrnoException)?.code;
            finish({ status: null, stdout: "", stderr: String(error), errorCode: code });
            return;
        }

        const timer = setTimeout(() => {
            try {
                child.kill();
            } catch {
                // Ignore kill errors.
            }
            finish({ status: null, stdout, stderr: "Validation tool timed out.", errorCode: "ETIMEDOUT" });
        }, timeoutMs);

        child.stdout.on("data", chunk => {
            stdout += String(chunk);
        });
        child.stderr.on("data", chunk => {
            stderr += String(chunk);
        });
        child.on("error", error => {
            clearTimeout(timer);
            const code = (error as NodeJS.ErrnoException)?.code;
            finish({ status: null, stdout, stderr: String(error), errorCode: code });
        });
        child.on("close", code => {
            clearTimeout(timer);
            finish({ status: code, stdout, stderr });
        });

        try {
            child.stdin.write(stdinText, "utf8");
            child.stdin.end();
        } catch {
            // Child closed stdin early.
        }
    });
}

function sha256(text: string | Buffer): string {
    return crypto.createHash("sha256").update(text).digest("hex");
}

function hasBinaryBytes(buf: Buffer): boolean {
    const sample = buf.subarray(0, 16384);
    return sample.includes(0);
}

function splitNonTrailingLines(text: string): string[] {
    if (!text) {
        return [];
    }
    const lines = text.split(/\r?\n/);
    if (lines.length > 1 && lines[lines.length - 1] === "") {
        lines.pop();
    }
    return lines;
}

function runGitDiff(repoRoot: string, args: string[]): { stdout: string; isBinary: boolean } {
    const res = spawnSync("git", args, {
        cwd: repoRoot,
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024
    });
    const stdout = res.stdout || "";
    const isBinary = /^Binary files .+ differ$/m.test(stdout) || /^GIT binary patch$/m.test(stdout);
    return { stdout, isBinary };
}

function parseUnifiedDiffLines(rawDiff: string, isBinary: boolean): ParsedDiffLines {
    if (isBinary) {
        return { addedLines: [], deletedLines: [], isBinary: true };
    }

    const addedLines: string[] = [];
    const deletedLines: string[] = [];
    let inHunk = false;

    for (const line of rawDiff.split(/\r?\n/)) {
        if (line.startsWith("@@")) {
            inHunk = true;
            continue;
        }
        if (!inHunk) {
            continue;
        }
        if (line.startsWith("+") && !line.startsWith("+++")) {
            addedLines.push(line.slice(1));
        } else if (line.startsWith("-") && !line.startsWith("---")) {
            deletedLines.push(line.slice(1));
        } else if (line.startsWith("diff --git ")) {
            inHunk = false;
        }
    }

    return { addedLines, deletedLines, isBinary: false };
}

function detectSecretInText(text: string): string | undefined {
    if (!text) {
        return undefined;
    }

    for (const item of HIGH_CONFIDENCE_SECRET_PATTERNS) {
        if (item.regex.test(text)) {
            return `Prohibited secret pattern detected (${item.label}).`;
        }
    }

    ASSIGNMENT_SECRET_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ASSIGNMENT_SECRET_REGEX.exec(text)) !== null) {
        const value = match[1] ?? "";
        if (!PLACEHOLDER_SECRET_REGEX.test(value) && new Set(value).size >= 6) {
            return "Hardcoded credential or API secret detected in added/modified code.";
        }
    }

    return undefined;
}

function looksLikeRandomGibberishWord(token: string): boolean {
    if (token.length < 7) {
        return false;
    }

    // Ignore CamelCase/PascalCase code identifiers (e.g. CustomElementRenderer, PostgreSQL).
    if (/[a-z][A-Z]/.test(token)) {
        return false;
    }

    // Ignore pure UPPERCASE acronyms.
    if (/^[A-Z]+$/.test(token)) {
        return false;
    }

    const lower = token.toLowerCase();
    for (const row of KEYBOARD_RUNS) {
        for (let i = 0; i <= row.length - 6; i++) {
            if (lower.includes(row.slice(i, i + 6))) {
                return true;
            }
        }
    }

    // 7+ consecutive ASCII consonants rarely happen in natural language or valid identifiers.
    if (/[bcdfghjklmnpqrstvwxz]{7,}/.test(lower)) {
        return true;
    }

    // Repeated 2-4 letter n-grams (e.g. asdfasdf, qweqweqwe, zxcvzxcv)
    if (/^([a-z]{2,4})\1{2,}$/.test(lower) || /([a-z]{3,4})\1{2,}/.test(lower)) {
        return true;
    }

    if (lower.length >= 9) {
        const vowels = (lower.match(/[aeiouy]/g) ?? []).length;
        if (vowels / lower.length < 0.12) {
            return true;
        }
    }

    return false;
}

const SHORT_KEYMASH_TOKENS = /^(?:asdf+|qwer+|zxcv+|hjkl+|jklm+|sdfg+|dfgh+|fghj+|ghjk+|uiop+|yuio+|cvbn+|vbnm+|qazw+|wsxd+)$/i;

function detectSuspiciousProseLines(lines: string[], isMarkupOrProse: boolean): {
    rejected?: string;
    review?: string;
} {
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            continue;
        }

        // Skip URLs, data URIs, integrity hashes, hex constants, and fenced delimiters.
        if (
            /^https?:\/\/\S+$/i.test(line) ||
            /^data:[a-z0-9/+.-]+;base64,/i.test(line) ||
            /^[-=*#_~`]{3,}$/.test(line)
        ) {
            continue;
        }

        // 6+ identical ASCII letters repeated consecutively (aaaaaaa, xxxxxx, jjjjjj).
        const repeatMatch = line.match(/([a-zA-Z])\1{5,}/);
        if (repeatMatch) {
            return {
                rejected: `Repeated accidental character sequence detected ('${repeatMatch[0].slice(0, 12)}').`
            };
        }

        // Scrub URLs, hex literals, UUIDs, and code spans before word check.
        const cleaned = line
            .replace(/https?:\/\/\S+/gi, " ")
            .replace(/`[^`]+`/g, " ")
            .replace(/\b0x[0-9a-f]+\b/gi, " ")
            .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, " ")
            .replace(/\b[0-9a-f]{16,}\b/gi, " ");

        const words = cleaned.match(/[A-Za-z]+/g) ?? [];
        let shortKeymashHits = 0;
        for (const word of words) {
            if (SHORT_KEYMASH_TOKENS.test(word)) {
                shortKeymashHits++;
            }
            if (looksLikeRandomGibberishWord(word)) {
                if (isMarkupOrProse) {
                    return {
                        rejected: `Suspicious random or keyboard-mash text detected ('${word.slice(0, 20)}').`
                    };
                }
                return {
                    review: `Unusual random-looking identifier or text detected ('${word.slice(0, 20)}').`
                };
            }
        }

        if (shortKeymashHits >= 2 || (isMarkupOrProse && shortKeymashHits >= 1 && words.length <= 2)) {
            return {
                rejected: "Suspicious accidental keyboard-mash tokens detected in text."
            };
        }

        // Long runs of punctuation symbols alone in markup/prose (e.g. `;lkj;lkj` or `!@#$%^&*()`).
        if (isMarkupOrProse && /[^A-Za-z0-9\s<>="':;/.,!?(){}\[\]\-_+#*&%$@^`|\\~]{5,}/.test(cleaned)) {
            return {
                rejected: "Suspicious accidental symbol sequence detected in text."
            };
        }
    }

    return {};
}

function validateHtmlContent(
    content: string,
    addedLines: string[]
): { outcome: ValidationOutcome; reasons: string[] } {
    const reasons: string[] = [];
    const stack: Array<{ tag: string; line: number }> = [];
    const visibleTextChunks: string[] = [];

    let i = 0;
    let line = 1;
    let sawHtmlClose = false;
    let trailingAfterHtml = "";

    const countNewlines = (str: string) => {
        for (let k = 0; k < str.length; k++) {
            if (str[k] === "\n") {
                line++;
            }
        }
    };

    while (i < content.length) {
        const ch = content[i];

        if (ch !== "<") {
            const nextLt = content.indexOf("<", i);
            const slice = nextLt === -1 ? content.slice(i) : content.slice(i, nextLt);
            countNewlines(slice);
            if (sawHtmlClose && slice.trim()) {
                trailingAfterHtml += slice;
            } else if (slice.trim()) {
                visibleTextChunks.push(slice);
            }
            i = nextLt === -1 ? content.length : nextLt;
            continue;
        }

        // Comment <!-- ... -->
        if (content.startsWith("<!--", i)) {
            const endComment = content.indexOf("-->", i + 4);
            if (endComment === -1) {
                reasons.push(`Line ${line}: Unclosed HTML comment '<!--'.`);
                return { outcome: "REJECTED", reasons };
            }
            countNewlines(content.slice(i, endComment + 3));
            i = endComment + 3;
            continue;
        }

        // DOCTYPE or CDATA
        if (content.startsWith("<!", i) || content.startsWith("<?", i)) {
            const endDecl = content.indexOf(">", i + 2);
            if (endDecl === -1) {
                reasons.push(`Line ${line}: Unclosed HTML declaration starting with '${content.slice(i, i + 10)}'.`);
                return { outcome: "REJECTED", reasons };
            }
            countNewlines(content.slice(i, endDecl + 1));
            i = endDecl + 1;
            continue;
        }

        const nextChar = content[i + 1] ?? "";
        if (nextChar === ">" || (nextChar === "/" && content[i + 2] === ">")) {
            reasons.push(`Line ${line}: Empty malformed HTML tag '${content.slice(i, i + 4)}'.`);
            return { outcome: "REJECTED", reasons };
        }

        // Plain prose '<' (e.g. "x < 5"), only parse as tag if <[a-zA-Z/]
        if (!/[a-zA-Z/]/.test(nextChar)) {
            if (content[i] === "\n") {
                line++;
            }
            i++;
            continue;
        }

        const tagStartLine = line;
        let j = i + 1;
        let quote: string | null = null;
        let tagClosed = false;

        while (j < content.length) {
            const c = content[j];
            if (c === "\n") {
                line++;
            }
            if (quote) {
                if (c === quote) {
                    quote = null;
                }
            } else {
                if (c === '"' || c === "'") {
                    quote = c;
                } else if (c === "<") {
                    // Encountered '<' inside unclosed tag!
                    reasons.push(`Line ${tagStartLine}: Malformed HTML tag missing closing '>'.`);
                    return { outcome: "REJECTED", reasons };
                } else if (c === ">") {
                    tagClosed = true;
                    break;
                }
            }
            j++;
        }

        if (!tagClosed || quote !== null) {
            reasons.push(`Line ${tagStartLine}: Unclosed HTML tag or attribute quote.`);
            return { outcome: "REJECTED", reasons };
        }

        const rawTag = content.slice(i + 1, j).trim();
        i = j + 1;

        if (rawTag.startsWith("/")) {
            const closeNameMatch = rawTag.slice(1).match(/^([a-zA-Z][a-zA-Z0-9:-]*)\s*$/);
            if (!closeNameMatch) {
                reasons.push(`Line ${tagStartLine}: Malformed closing HTML tag '</${rawTag.slice(1)}>'.`);
                return { outcome: "REJECTED", reasons };
            }
            const tagName = closeNameMatch[1].toLowerCase();
            if (HTML_VOID_TAGS.has(tagName)) {
                continue;
            }
            if (stack.length === 0 || stack[stack.length - 1].tag !== tagName) {
                const top = stack[stack.length - 1];
                reasons.push(
                    top
                        ? `Line ${tagStartLine}: Unexpected </${tagName}> closing tag (expected </${top.tag}> opened on line ${top.line}).`
                        : `Line ${tagStartLine}: Unexpected </${tagName}> closing tag with no matching opener.`
                );
                return { outcome: "REJECTED", reasons };
            }
            stack.pop();
            if (tagName === "html") {
                sawHtmlClose = true;
            }
            continue;
        }

        const selfClosing = rawTag.endsWith("/");
        const nameMatch = rawTag.match(/^([a-zA-Z][a-zA-Z0-9:-]*)(?=[\s/]|$)/);
        if (!nameMatch) {
            reasons.push(`Line ${tagStartLine}: Invalid HTML tag syntax '<${rawTag.slice(0, 24)}>'.`);
            return { outcome: "REJECTED", reasons };
        }
        const tagName = nameMatch[1].toLowerCase();

        // Raw text tags (script/style/textarea/title): skip internal content cleanly up to </tagName>
        if (!selfClosing && HTML_RAW_TEXT_TAGS.has(tagName)) {
            const closeRegex = new RegExp(`</${tagName}\\s*>`, "i");
            const remaining = content.slice(i);
            const match = closeRegex.exec(remaining);
            if (!match) {
                reasons.push(`Line ${tagStartLine}: Unclosed <${tagName}> tag.`);
                return { outcome: "REJECTED", reasons };
            }
            countNewlines(remaining.slice(0, match.index + match[0].length));
            i += match.index + match[0].length;
            continue;
        }

        if (!selfClosing && !HTML_VOID_TAGS.has(tagName)) {
            stack.push({ tag: tagName, line: tagStartLine });
        }
    }

    if (stack.length > 0) {
        const unclosed = stack.slice(-3).map(s => `<${s.tag}> (line ${s.line})`).join(", ");
        reasons.push(`Unclosed HTML tag(s): ${unclosed}.`);
        return { outcome: "REJECTED", reasons };
    }

    if (trailingAfterHtml.trim()) {
        reasons.push("Unexpected non-empty content added after closing </html> tag.");
        return { outcome: "REJECTED", reasons };
    }

    // Validate visible HTML text & added lines (strip tags/attributes from added lines so attributes like data-xyz or SVG paths aren't flagged).
    const addedVisibleLines = addedLines
        .map(l => l.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").trim())
        .filter(Boolean);

    const textLinesToCheck = addedVisibleLines.length > 0
        ? addedVisibleLines
        : visibleTextChunks;

    const suspicious = detectSuspiciousProseLines(textLinesToCheck, true);
    if (suspicious.rejected) {
        reasons.push(suspicious.rejected);
        return { outcome: "REJECTED", reasons };
    }
    if (suspicious.review) {
        reasons.push(suspicious.review);
        return { outcome: "NEEDS_REVIEW", reasons };
    }

    return { outcome: "VALID", reasons: ["Valid HTML structure and content."] };
}

function validateCssContent(
    content: string,
    addedLines: string[]
): { outcome: ValidationOutcome; reasons: string[] } {
    const reasons: string[] = [];
    let braceDepth = 0;
    let parenDepth = 0;
    let quote: string | null = null;
    let inComment = false;
    let line = 1;
    let segment = "";
    const stackContexts: Array<"at-rule" | "rule"> = [];

    const checkDeclarationSegment = (rawStmt: string, stmtLine: number): string | undefined => {
        const stmt = rawStmt.trim();
        if (!stmt || braceDepth === 0) {
            return undefined;
        }
        const ctx = stackContexts[stackContexts.length - 1];
        if (ctx === "at-rule") {
            // Nested rule or at-rule statement like @import or from/to keyframe selector not opened yet
            return undefined;
        }
        const colonIdx = stmt.indexOf(":");
        if (colonIdx === -1) {
            return `Line ${stmtLine}: Invalid CSS declaration '${stmt.slice(0, 32)}' missing ':'.`;
        }
        const prop = stmt.slice(0, colonIdx).trim();
        const val = stmt.slice(colonIdx + 1).trim();
        if (!/^(?:--[A-Za-z0-9_-]+|[a-zA-Z*-][a-zA-Z0-9_-]*)$/.test(prop)) {
            return `Line ${stmtLine}: Invalid CSS property name '${prop.slice(0, 28)}'.`;
        }
        if (!val && !prop.startsWith("--")) {
            return `Line ${stmtLine}: Missing value for CSS property '${prop}'.`;
        }
        return undefined;
    };

    for (let i = 0; i < content.length; i++) {
        const ch = content[i];
        const next = content[i + 1] ?? "";

        if (ch === "\n") {
            line++;
        }

        if (inComment) {
            if (ch === "*" && next === "/") {
                inComment = false;
                i++;
            }
            continue;
        }

        if (quote) {
            segment += ch;
            if (ch === "\\" && next) {
                segment += next;
                if (next === "\n") {
                    line++;
                }
                i++;
            } else if (ch === quote) {
                quote = null;
            }
            continue;
        }

        if (ch === "/" && next === "*") {
            inComment = true;
            i++;
            continue;
        }

        if (ch === '"' || ch === "'") {
            quote = ch;
            segment += ch;
            continue;
        }

        if (ch === "(") {
            parenDepth++;
            segment += ch;
            continue;
        }

        if (ch === ")") {
            parenDepth--;
            if (parenDepth < 0) {
                reasons.push(`Line ${line}: Unexpected closing ')' in CSS.`);
                return { outcome: "REJECTED", reasons };
            }
            segment += ch;
            continue;
        }

        if (ch === "{") {
            const header = segment.trim();
            if (!header) {
                reasons.push(`Line ${line}: Empty CSS selector or rule header before '{'.`);
                return { outcome: "REJECTED", reasons };
            }
            stackContexts.push(header.startsWith("@") ? "at-rule" : "rule");
            braceDepth++;
            segment = "";
            continue;
        }

        if (ch === "}") {
            if (segment.trim()) {
                const err = checkDeclarationSegment(segment, line);
                if (err) {
                    reasons.push(err);
                    return { outcome: "REJECTED", reasons };
                }
            }
            braceDepth--;
            if (braceDepth < 0) {
                reasons.push(`Line ${line}: Unexpected closing '}' in CSS.`);
                return { outcome: "REJECTED", reasons };
            }
            stackContexts.pop();
            segment = "";
            continue;
        }

        if (ch === ";" && parenDepth === 0) {
            if (segment.trim()) {
                const err = checkDeclarationSegment(segment, line);
                if (err) {
                    reasons.push(err);
                    return { outcome: "REJECTED", reasons };
                }
            }
            segment = "";
            continue;
        }

        segment += ch;
    }

    if (inComment) {
        reasons.push("Unclosed CSS block comment '/*'.");
        return { outcome: "REJECTED", reasons };
    }
    if (quote) {
        reasons.push(`Unclosed CSS string literal (${quote}).`);
        return { outcome: "REJECTED", reasons };
    }
    if (parenDepth !== 0) {
        reasons.push("Unbalanced parentheses in CSS.");
        return { outcome: "REJECTED", reasons };
    }
    if (braceDepth !== 0) {
        reasons.push("Unbalanced '{' / '}' braces in CSS.");
        return { outcome: "REJECTED", reasons };
    }
    if (segment.trim()) {
        reasons.push(`Dangling incomplete CSS statement '${segment.trim().slice(0, 32)}'.`);
        return { outcome: "REJECTED", reasons };
    }

    const suspicious = detectSuspiciousProseLines(addedLines, false);
    if (suspicious.rejected) {
        reasons.push(suspicious.rejected);
        return { outcome: "REJECTED", reasons };
    }
    if (suspicious.review) {
        reasons.push(suspicious.review);
        return { outcome: "NEEDS_REVIEW", reasons };
    }

    return { outcome: "VALID", reasons: ["Valid CSS selectors and declarations."] };
}

function validateBasicDelimiters(content: string): string | undefined {
    let brace = 0;
    let paren = 0;
    let bracket = 0;
    let quote: string | null = null;
    let inLineComment = false;
    let inBlockComment = false;

    for (let i = 0; i < content.length; i++) {
        const ch = content[i];
        const next = content[i + 1] ?? "";

        if (inLineComment) {
            if (ch === "\n") {
                inLineComment = false;
            }
            continue;
        }
        if (inBlockComment) {
            if (ch === "*" && next === "/") {
                inBlockComment = false;
                i++;
            }
            continue;
        }
        if (quote) {
            if (ch === "\\" && next) {
                i++;
            } else if (ch === "\n" && quote !== "`") {
                return `Unterminated string literal (${quote}).`;
            } else if (ch === quote) {
                quote = null;
            }
            continue;
        }

        if (ch === "/" && next === "/") {
            inLineComment = true;
            i++;
            continue;
        }
        if (ch === "/" && next === "*") {
            inBlockComment = true;
            i++;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") {
            quote = ch;
            continue;
        }
        if (ch === "{") brace++;
        else if (ch === "}") {
            if (--brace < 0) return "Unexpected closing '}'.";
        } else if (ch === "(") paren++;
        else if (ch === ")") {
            if (--paren < 0) return "Unexpected closing ')'.";
        } else if (ch === "[") bracket++;
        else if (ch === "]") {
            if (--bracket < 0) return "Unexpected closing ']'.";
        }
    }

    if (inBlockComment) return "Unclosed block comment '/*'.";
    if (quote) return `Unterminated string literal (${quote}).`;
    if (brace !== 0 || paren !== 0 || bracket !== 0) {
        return "Unbalanced brackets, parentheses, or braces.";
    }
    return undefined;
}

async function validateJsOrTs(
    repoRoot: string,
    absPath: string,
    ext: string,
    content: string,
    addedLines: string[]
): Promise<{
    outcome: ValidationOutcome;
    reasons: string[];
    validatorUsed: string;
    semanticValidated: boolean;
}> {
    const ts = loadTypeScript(repoRoot);
    if (ts) {
        const kind = ext === ".tsx"
            ? ts.ScriptKind.TSX
            : ext === ".jsx"
                ? ts.ScriptKind.JSX
                : (ext === ".ts" || ext === ".mts" || ext === ".cts")
                    ? ts.ScriptKind.TS
                    : ts.ScriptKind.JS;

        const sf = ts.createSourceFile(absPath, content, ts.ScriptTarget.Latest, true, kind);
        const diagnostics = sf.parseDiagnostics ?? [];
        if (diagnostics.length > 0) {
            const first = diagnostics[0];
            const pos = sf.getLineAndCharacterOfPosition(first.start ?? 0);
            const msg = ts.flattenDiagnosticMessageText(first.messageText, " ");
            return {
                outcome: "REJECTED",
                reasons: [`Line ${pos.line + 1}: ${msg}`],
                validatorUsed: "TypeScript syntax parser",
                semanticValidated: true
            };
        }

        const suspicious = detectSuspiciousProseLines(addedLines, false);
        if (suspicious.rejected) {
            return {
                outcome: "REJECTED",
                reasons: [suspicious.rejected],
                validatorUsed: "TypeScript syntax parser",
                semanticValidated: true
            };
        }
        if (suspicious.review) {
            return {
                outcome: "NEEDS_REVIEW",
                reasons: [suspicious.review],
                validatorUsed: "TypeScript syntax parser",
                semanticValidated: true
            };
        }

        return {
            outcome: "VALID",
            reasons: ["Syntax check passed via TypeScript parser."],
            validatorUsed: "TypeScript syntax parser",
            semanticValidated: true
        };
    }

    if (ext === ".js" || ext === ".mjs" || ext === ".cjs") {
        const checkArgs = ext === ".mjs"
            ? ["--input-type=module", "--check"]
            : ext === ".cjs"
                ? ["--input-type=commonjs", "--check"]
                : ["--check", absPath];

        let check = await runAsyncTool("node", checkArgs, repoRoot, content);
        if (
            ext === ".js" &&
            check.status !== 0 &&
            /Cannot use import statement outside a module|Unexpected token 'export'/i.test(check.stderr)
        ) {
            check = await runAsyncTool("node", ["--input-type=module", "--check"], repoRoot, content);
        }

        if (check.errorCode === undefined && check.status === 0) {
            const suspicious = detectSuspiciousProseLines(addedLines, false);
            if (suspicious.rejected) {
                return {
                    outcome: "REJECTED",
                    reasons: [suspicious.rejected],
                    validatorUsed: "Node.js syntax checker",
                    semanticValidated: true
                };
            }
            if (suspicious.review) {
                return {
                    outcome: "NEEDS_REVIEW",
                    reasons: [suspicious.review],
                    validatorUsed: "Node.js syntax checker",
                    semanticValidated: true
                };
            }
            return {
                outcome: "VALID",
                reasons: ["Syntax check passed via Node.js."],
                validatorUsed: "Node.js syntax checker",
                semanticValidated: true
            };
        }

        if (check.errorCode === undefined && check.status !== 0) {
            const summaryLine = check.stderr
                .split(/\r?\n/)
                .find(l => /SyntaxError|Unexpected/i.test(l)) || check.stderr.trim().slice(0, 140);
            return {
                outcome: "REJECTED",
                reasons: [summaryLine || "JavaScript syntax error."],
                validatorUsed: "Node.js syntax checker",
                semanticValidated: true
            };
        }
    }

    // Fallback for .ts/.tsx/.jsx when TypeScript compiler tooling is unavailable.
    const delimErr = validateBasicDelimiters(content);
    if (delimErr) {
        return {
            outcome: "REJECTED",
            reasons: [delimErr],
            validatorUsed: "Basic delimiter check (TypeScript tooling unavailable)",
            semanticValidated: false
        };
    }

    const suspicious = detectSuspiciousProseLines(addedLines, false);
    if (suspicious.rejected) {
        return {
            outcome: "REJECTED",
            reasons: [suspicious.rejected],
            validatorUsed: "Basic delimiter check (TypeScript tooling unavailable)",
            semanticValidated: false
        };
    }

    return {
        outcome: "NEEDS_REVIEW",
        reasons: ["Full TypeScript/JSX tooling unavailable — basic bracket check passed; manual review recommended."],
        validatorUsed: "Basic delimiter check (TypeScript tooling unavailable)",
        semanticValidated: false
    };
}

async function validatePython(
    repoRoot: string,
    content: string,
    addedLines: string[]
): Promise<{
    outcome: ValidationOutcome;
    reasons: string[];
    validatorUsed: string;
    semanticValidated: boolean;
}> {
    const pyScript = "import ast, sys; ast.parse(sys.stdin.read())";
    let res = await runAsyncTool("python", ["-c", pyScript], repoRoot, content);
    if (res.errorCode === "ENOENT") {
        res = await runAsyncTool("py", ["-3", "-c", pyScript], repoRoot, content);
    }

    if (res.errorCode === undefined) {
        if (res.status === 0) {
            const suspicious = detectSuspiciousProseLines(addedLines, false);
            if (suspicious.rejected) {
                return {
                    outcome: "REJECTED",
                    reasons: [suspicious.rejected],
                    validatorUsed: "Python ast.parse",
                    semanticValidated: true
                };
            }
            if (suspicious.review) {
                return {
                    outcome: "NEEDS_REVIEW",
                    reasons: [suspicious.review],
                    validatorUsed: "Python ast.parse",
                    semanticValidated: true
                };
            }
            return {
                outcome: "VALID",
                reasons: ["Python syntax check passed via ast.parse."],
                validatorUsed: "Python ast.parse",
                semanticValidated: true
            };
        }

        const errLine = res.stderr
            .split(/\r?\n/)
            .filter(Boolean)
            .slice(-2)
            .join(" — ");
        return {
            outcome: "REJECTED",
            reasons: [errLine || "Python syntax error."],
            validatorUsed: "Python ast.parse",
            semanticValidated: true
        };
    }

    const suspicious = detectSuspiciousProseLines(addedLines, false);
    if (suspicious.rejected) {
        return {
            outcome: "REJECTED",
            reasons: [suspicious.rejected],
            validatorUsed: "Basic Python diff check (python unavailable)",
            semanticValidated: false
        };
    }

    return {
        outcome: "NEEDS_REVIEW",
        reasons: ["Python runtime not found in PATH — syntax check is inconclusive."],
        validatorUsed: "Basic Python diff check (python unavailable)",
        semanticValidated: false
    };
}

function validateMarkdownContent(
    content: string,
    addedLines: string[]
): { outcome: ValidationOutcome; reasons: string[] } {
    const reasons: string[] = [];
    let fenceMarker: string | null = null;

    for (const rawLine of content.split(/\r?\n/)) {
        const match = rawLine.trim().match(/^(`{3,}|~{3,})/);
        if (match) {
            const token = match[1][0];
            if (!fenceMarker) {
                fenceMarker = token;
            } else if (fenceMarker === token) {
                fenceMarker = null;
            }
        }
    }

    if (fenceMarker) {
        reasons.push("Unclosed fenced code block detected in Markdown.");
        return { outcome: "NEEDS_REVIEW", reasons };
    }

    // Check added non-code-fence lines for accidental random/repeated characters.
    let insideFence = false;
    const proseLines: string[] = [];
    for (const line of addedLines) {
        if (/^\s*(`{3,}|~{3,})/.test(line)) {
            insideFence = !insideFence;
            continue;
        }
        if (!insideFence) {
            proseLines.push(line);
        }
    }

    const suspicious = detectSuspiciousProseLines(proseLines, true);
    if (suspicious.rejected) {
        reasons.push(suspicious.rejected);
        return { outcome: "REJECTED", reasons };
    }
    if (suspicious.review) {
        reasons.push(suspicious.review);
        return { outcome: "NEEDS_REVIEW", reasons };
    }

    return { outcome: "VALID", reasons: ["Valid Markdown structure and content."] };
}

/**
 * Computes a deterministic content+status fingerprint so edits after approval invalidate stale approvals.
 */
export function computeFileFingerprint(
    absPath: string,
    changeType: ValidationChangeType
): string {
    if (changeType === "deleted") {
        return sha256(`deleted:${absPath}`);
    }
    try {
        const stat = fs.statSync(absPath);
        if (stat.size > MAX_VALIDATION_BYTES) {
            return sha256(`large:${absPath}:${stat.size}:${stat.mtimeMs}`);
        }
        const buf = fs.readFileSync(absPath);
        return sha256(Buffer.concat([Buffer.from(`${changeType}:`), buf]));
    } catch {
        return sha256(`missing:${absPath}`);
    }
}

/**
 * Validates one changed file using file-type checks and Git diff line analysis.
 */
export async function validateFileChange(
    repoRoot: string,
    relativePath: string,
    changeType: ValidationChangeType,
    hasHead: boolean
): Promise<FileValidationResult> {
    const normalizedRel = relativePath.replace(/\\/g, "/");
    const absPath = path.resolve(repoRoot, normalizedRel);
    const ext = path.extname(normalizedRel).toLowerCase() || "(none)";
    const fingerprint = computeFileFingerprint(absPath, changeType);

    if (changeType === "deleted") {
        const diffRes = hasHead
            ? runGitDiff(repoRoot, ["diff", "--no-color", "HEAD", "--", normalizedRel])
            : { stdout: "", isBinary: false };
        const parsed = parseUnifiedDiffLines(diffRes.stdout, diffRes.isBinary);
        const deletedCount = parsed.deletedLines.length;

        if (parsed.isBinary) {
            const reason = "Deleted binary file — manual review required.";
            return {
                relativePath: normalizedRel,
                absolutePath: absPath,
                extension: ext,
                changeType,
                outcome: "NEEDS_REVIEW",
                reasons: [reason],
                primaryReason: reason,
                linesAdded: 0,
                linesDeleted: deletedCount,
                validatorUsed: "Git diff analyzer",
                semanticValidated: false,
                fingerprint
            };
        }

        if (deletedCount >= 5) {
            const reason = `Whole file deleted (${deletedCount} line(s) removed) — approve deletion before syncing.`;
            return {
                relativePath: normalizedRel,
                absolutePath: absPath,
                extension: ext,
                changeType,
                outcome: "NEEDS_REVIEW",
                reasons: [reason],
                primaryReason: reason,
                linesAdded: 0,
                linesDeleted: deletedCount,
                validatorUsed: "Git diff analyzer",
                semanticValidated: true,
                fingerprint
            };
        }

        const reason = deletedCount > 0
            ? `Small file deletion (${deletedCount} line(s) removed).`
            : "Empty file deletion.";
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: "VALID",
            reasons: [reason],
            primaryReason: reason,
            linesAdded: 0,
            linesDeleted: deletedCount,
            validatorUsed: "Git diff analyzer",
            semanticValidated: true,
            fingerprint
        };
    }

    let buf: Buffer;
    try {
        const stat = fs.statSync(absPath);
        if (stat.size > MAX_VALIDATION_BYTES) {
            const reason = `Large file (${Math.round(stat.size / 1024)} KB) exceeds inline parser limit — review recommended.`;
            return {
                relativePath: normalizedRel,
                absolutePath: absPath,
                extension: ext,
                changeType,
                outcome: "NEEDS_REVIEW",
                reasons: [reason],
                primaryReason: reason,
                linesAdded: 0,
                linesDeleted: 0,
                validatorUsed: "Size/binary guard",
                semanticValidated: false,
                fingerprint
            };
        }
        buf = fs.readFileSync(absPath);
    } catch {
        const reason = "File could not be read for validation.";
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: "NEEDS_REVIEW",
            reasons: [reason],
            primaryReason: reason,
            linesAdded: 0,
            linesDeleted: 0,
            validatorUsed: "Filesystem check",
            semanticValidated: false,
            fingerprint
        };
    }

    if (hasBinaryBytes(buf)) {
        const reason = "Binary or generated file detected — semantic validation unavailable.";
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: "NEEDS_REVIEW",
            reasons: [reason],
            primaryReason: reason,
            linesAdded: 0,
            linesDeleted: 0,
            validatorUsed: "Binary detector",
            semanticValidated: false,
            fingerprint
        };
    }

    const content = buf.toString("utf8");
    const parsedDiff: ParsedDiffLines = changeType === "added"
        ? {
            addedLines: splitNonTrailingLines(content),
            deletedLines: [],
            isBinary: false
        }
        : (() => {
            const diffArgs = hasHead
                ? ["diff", "--no-color", "HEAD", "--", normalizedRel]
                : ["diff", "--no-color", "--", normalizedRel];
            const res = runGitDiff(repoRoot, diffArgs);
            return parseUnifiedDiffLines(res.stdout, res.isBinary);
        })();

    if (parsedDiff.isBinary) {
        const reason = "Binary diff detected — semantic validation unavailable.";
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: "NEEDS_REVIEW",
            reasons: [reason],
            primaryReason: reason,
            linesAdded: 0,
            linesDeleted: 0,
            validatorUsed: "Git diff analyzer",
            semanticValidated: false,
            fingerprint
        };
    }

    const linesAdded = parsedDiff.addedLines.length;
    const linesDeleted = parsedDiff.deletedLines.length;
    const baseName = path.posix.basename(normalizedRel).toLowerCase();

    // Generated/minified outputs shouldn't push blindly without review.
    if (/\.(map|min\.js|min\.css|vsix)$/i.test(normalizedRel)) {
        const reason = "Generated or minified artifact detected — review recommended.";
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: "NEEDS_REVIEW",
            reasons: [reason],
            primaryReason: reason,
            linesAdded,
            linesDeleted,
            validatorUsed: "Generated file guard",
            semanticValidated: false,
            fingerprint
        };
    }

    // Secret check across ALL file types before anything else.
    const diffSecretErr = detectSecretInText(parsedDiff.addedLines.join("\n"));
    const contentSecretErr = diffSecretErr ?? detectSecretInText(content);
    if (contentSecretErr) {
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: "REJECTED",
            reasons: [contentSecretErr],
            primaryReason: contentSecretErr,
            linesAdded,
            linesDeleted,
            validatorUsed: "Secret pattern scanner",
            semanticValidated: true,
            fingerprint
        };
    }

    // Empty changes check (allow .gitkeep intentionally empty; JSON empty falls through to JSON.parse for clear syntax error).
    if (ext !== ".json" && baseName !== ".gitkeep") {
        const nonEmptyAdded = parsedDiff.addedLines.some(l => l.trim().length > 0);
        const nonEmptyDeleted = parsedDiff.deletedLines.some(l => l.trim().length > 0);
        if (
            (changeType === "added" && content.trim().length === 0) ||
            (changeType === "modified" && linesAdded === 0 && linesDeleted === 0) ||
            (changeType === "modified" && !nonEmptyAdded && !nonEmptyDeleted)
        ) {
            const reason = "Empty or whitespace-only change detected — confirm before pushing.";
            return {
                relativePath: normalizedRel,
                absolutePath: absPath,
                extension: ext,
                changeType,
                outcome: "NEEDS_REVIEW",
                reasons: [reason],
                primaryReason: reason,
                linesAdded,
                linesDeleted,
                validatorUsed: "Git diff analyzer",
                semanticValidated: true,
                fingerprint
            };
        }
    }

    // Large unexpected deletion check on modified files.
    if (changeType === "modified" && linesDeleted >= 25 && linesDeleted >= Math.max(1, linesAdded) * 2) {
        const reason = `Large unexpected deletion (${linesDeleted} lines deleted vs ${linesAdded} added) — review required.`;
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: "NEEDS_REVIEW",
            reasons: [reason],
            primaryReason: reason,
            linesAdded,
            linesDeleted,
            validatorUsed: "Git diff analyzer",
            semanticValidated: true,
            fingerprint
        };
    }

    // File-extension-aware syntax and structural validation.
    if (ext === ".json") {
        try {
            JSON.parse(content);
            const suspicious = detectSuspiciousProseLines(parsedDiff.addedLines, false);
            if (suspicious.rejected) {
                return {
                    relativePath: normalizedRel,
                    absolutePath: absPath,
                    extension: ext,
                    changeType,
                    outcome: "REJECTED",
                    reasons: [suspicious.rejected],
                    primaryReason: suspicious.rejected,
                    linesAdded,
                    linesDeleted,
                    validatorUsed: "JSON.parse",
                    semanticValidated: true,
                    fingerprint
                };
            }
            const reason = "Valid JSON syntax.";
            return {
                relativePath: normalizedRel,
                absolutePath: absPath,
                extension: ext,
                changeType,
                outcome: "VALID",
                reasons: [reason],
                primaryReason: reason,
                linesAdded,
                linesDeleted,
                validatorUsed: "JSON.parse",
                semanticValidated: true,
                fingerprint
            };
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            const reason = `Malformed JSON: ${msg}`;
            return {
                relativePath: normalizedRel,
                absolutePath: absPath,
                extension: ext,
                changeType,
                outcome: "REJECTED",
                reasons: [reason],
                primaryReason: reason,
                linesAdded,
                linesDeleted,
                validatorUsed: "JSON.parse",
                semanticValidated: true,
                fingerprint
            };
        }
    }

    if (ext === ".html" || ext === ".htm") {
        const res = validateHtmlContent(content, parsedDiff.addedLines);
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: res.outcome,
            reasons: res.reasons,
            primaryReason: res.reasons[0] || "HTML check completed.",
            linesAdded,
            linesDeleted,
            validatorUsed: "HTML structural parser",
            semanticValidated: true,
            fingerprint
        };
    }

    if (ext === ".css") {
        const res = validateCssContent(content, parsedDiff.addedLines);
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: res.outcome,
            reasons: res.reasons,
            primaryReason: res.reasons[0] || "CSS check completed.",
            linesAdded,
            linesDeleted,
            validatorUsed: "CSS structural parser",
            semanticValidated: true,
            fingerprint
        };
    }

    if ([".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".jsx", ".tsx"].includes(ext)) {
        const res = await validateJsOrTs(repoRoot, absPath, ext, content, parsedDiff.addedLines);
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: res.outcome,
            reasons: res.reasons,
            primaryReason: res.reasons[0] || "JS/TS check completed.",
            linesAdded,
            linesDeleted,
            validatorUsed: res.validatorUsed,
            semanticValidated: res.semanticValidated,
            fingerprint
        };
    }

    if (ext === ".py") {
        const res = await validatePython(repoRoot, content, parsedDiff.addedLines);
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: res.outcome,
            reasons: res.reasons,
            primaryReason: res.reasons[0] || "Python check completed.",
            linesAdded,
            linesDeleted,
            validatorUsed: res.validatorUsed,
            semanticValidated: res.semanticValidated,
            fingerprint
        };
    }

    if (ext === ".md" || ext === ".markdown") {
        const res = validateMarkdownContent(content, parsedDiff.addedLines);
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: res.outcome,
            reasons: res.reasons,
            primaryReason: res.reasons[0] || "Markdown check completed.",
            linesAdded,
            linesDeleted,
            validatorUsed: "Markdown & prose analyzer",
            semanticValidated: true,
            fingerprint
        };
    }

    // Unknown/generic file extensions: conservative basic checks, never claim semantic validation.
    const genericSuspicious = detectSuspiciousProseLines(parsedDiff.addedLines, false);
    if (genericSuspicious.rejected) {
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: "REJECTED",
            reasons: [genericSuspicious.rejected],
            primaryReason: genericSuspicious.rejected,
            linesAdded,
            linesDeleted,
            validatorUsed: "Conservative generic diff check",
            semanticValidated: false,
            fingerprint
        };
    }
    if (genericSuspicious.review) {
        return {
            relativePath: normalizedRel,
            absolutePath: absPath,
            extension: ext,
            changeType,
            outcome: "NEEDS_REVIEW",
            reasons: [genericSuspicious.review],
            primaryReason: genericSuspicious.review,
            linesAdded,
            linesDeleted,
            validatorUsed: "Conservative generic diff check",
            semanticValidated: false,
            fingerprint
        };
    }

    const genericReason = `Basic diff safety checks passed (no semantic parser for '${ext}' files).`;
    return {
        relativePath: normalizedRel,
        absolutePath: absPath,
        extension: ext,
        changeType,
        outcome: "VALID",
        reasons: [genericReason],
        primaryReason: genericReason,
        linesAdded,
        linesDeleted,
        validatorUsed: "Conservative generic diff check",
        semanticValidated: false,
        fingerprint
    };
}

/**
 * Validates an entire batch of eligible changed files together so mixed batches fail safely.
 */
export async function validateChangeBatch(
    repoRoot: string,
    items: Array<{ relativePath: string; changeType: ValidationChangeType }>,
    approvedFingerprints?: ReadonlyMap<string, string>
): Promise<BatchValidationReport> {
    const headRes = spawnSync("git", ["rev-parse", "--verify", "--quiet", "HEAD"], {
        cwd: repoRoot,
        encoding: "utf8",
        windowsHide: true
    });
    const hasHead = headRes.status === 0;

    const results: FileValidationResult[] = [];
    for (const item of items) {
        results.push(
            await validateFileChange(repoRoot, item.relativePath, item.changeType, hasHead)
        );
    }

    const validCount = results.filter(r => r.outcome === "VALID").length;
    const needsReviewCount = results.filter(r => r.outcome === "NEEDS_REVIEW").length;
    const rejectedCount = results.filter(r => r.outcome === "REJECTED").length;
    const unapprovedReview = results.filter(
        r => r.outcome === "NEEDS_REVIEW" && approvedFingerprints?.get(r.relativePath) !== r.fingerprint
    );

    let overallOutcome: ValidationOutcome = "VALID";
    let blockingReason: string | undefined;

    if (rejectedCount > 0) {
        overallOutcome = "REJECTED";
        const firstRejected = results.find(r => r.outcome === "REJECTED")!;
        blockingReason =
            `${rejectedCount} file(s) rejected (${firstRejected.relativePath}: ${firstRejected.primaryReason})`;
    } else if (unapprovedReview.length > 0) {
        overallOutcome = "NEEDS_REVIEW";
        const firstReview = unapprovedReview[0];
        blockingReason =
            `${unapprovedReview.length} file(s) require manual review (${firstReview.relativePath}: ${firstReview.primaryReason})`;
    }

    return {
        analyzedAt: new Date().toISOString(),
        totalAnalyzed: results.length,
        validCount,
        needsReviewCount,
        rejectedCount,
        overallOutcome,
        blockingReason,
        files: results
    };
}
