
import * as path from "path";
import { spawnSync } from "child_process";

const BLOCKED_PATTERNS: RegExp[] = [
    /^\.env(?:\..*)?$/i,
    /(^|\/)\.env(?:\..*)?$/i,
    /(^|\/)\.git(\/|$)/i,
    /(^|\/)node_modules(\/|$)/i,
    /(^|\/)\.ssh(\/|$)/i,
    /(^|\/)id_(rsa|dsa|ed25519|ecdsa)(\.pub)?$/i,
    /\.(pem|key|p12|pfx|keystore|jks|ppk)$/i,
    /(^|\/)credentials\.json$/i,
    /(^|\/)secrets?\.(json|ya?ml)$/i
];

export function isSensitivePath(relativePath: string): boolean {
    const normalized = relativePath
        .replace(/\\/g, "/")
        .replace(/^\.\/+/, "");

    return BLOCKED_PATTERNS.some(pattern =>
        pattern.test(normalized)
    );
}
export function getSafeRelativePaths(
    root: string,
    absolutePaths: string[]
): string[] {

    const safePaths = new Set<string>();

    for (const file of absolutePaths) {

        const absolute = path.resolve(root, file);

        const relative = path.relative(root, absolute);

        // Reject files outside the repository.
        if (
            !relative ||
            relative === ".." ||
            relative.startsWith(`..${path.sep}`) ||
            path.isAbsolute(relative)
        ) {
            continue;
        }

        const normalized = relative
            .split(path.sep)
            .join("/");

        if (isSensitivePath(normalized)) {
            continue;
        }

        safePaths.add(normalized);
    }

    return [...safePaths];
}

export function filterGitIgnoredPaths(
    root: string,
    relativePaths: string[]
): string[] {

    if (relativePaths.length === 0) {
        return [];
    }

    const result = spawnSync(
        "git",
        [
            "check-ignore",
            "-z",
            "--stdin"
        ],
        {
            cwd: root,
            input: Buffer.from(relativePaths.join("\0") + "\0", "utf8"),
            encoding: "buffer",
            windowsHide: true
        }
    );

    if (result.error) {
        throw result.error;
    }

    // Exit code 1 means no paths were ignored.
    if (result.status !== 0 && result.status !== 1) {
        throw new Error(
            `Git ignore check failed: ${result.stderr.toString()}`
        );
    }

    if (result.status === 1) {
        return relativePaths;
    }

    const ignored = new Set(
        result.stdout
            .toString("utf8")
            .split("\0")
            .filter(Boolean)
            .map(file => file.replace(/\\/g, "/"))
    );

    return relativePaths.filter(file => !ignored.has(file));
}