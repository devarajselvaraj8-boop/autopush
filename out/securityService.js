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
exports.isSensitivePath = isSensitivePath;
exports.getSafeRelativePaths = getSafeRelativePaths;
exports.filterGitIgnoredPaths = filterGitIgnoredPaths;
const path = __importStar(require("path"));
const child_process_1 = require("child_process");
const BLOCKED_PATTERNS = [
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
function isSensitivePath(relativePath) {
    const normalized = relativePath
        .replace(/\\/g, "/")
        .replace(/^\.\/+/, "");
    return BLOCKED_PATTERNS.some(pattern => pattern.test(normalized));
}
function getSafeRelativePaths(root, absolutePaths) {
    const safePaths = new Set();
    for (const file of absolutePaths) {
        const absolute = path.resolve(root, file);
        const relative = path.relative(root, absolute);
        // Reject files outside the repository.
        if (!relative ||
            relative === ".." ||
            relative.startsWith(`..${path.sep}`) ||
            path.isAbsolute(relative)) {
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
function filterGitIgnoredPaths(root, relativePaths) {
    if (relativePaths.length === 0) {
        return [];
    }
    const result = (0, child_process_1.spawnSync)("git", [
        "check-ignore",
        "-z",
        "--stdin"
    ], {
        cwd: root,
        input: Buffer.from(relativePaths.join("\0") + "\0", "utf8"),
        encoding: "buffer",
        windowsHide: true
    });
    if (result.error) {
        throw result.error;
    }
    // Exit code 1 means no paths were ignored.
    if (result.status !== 0 && result.status !== 1) {
        throw new Error(`Git ignore check failed: ${result.stderr.toString()}`);
    }
    if (result.status === 1) {
        return relativePaths;
    }
    const ignored = new Set(result.stdout
        .toString("utf8")
        .split("\0")
        .filter(Boolean)
        .map(file => file.replace(/\\/g, "/")));
    return relativePaths.filter(file => !ignored.has(file));
}
//# sourceMappingURL=securityService.js.map