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
exports.getNonce = getNonce;
exports.getDashboardHtml = getDashboardHtml;
const crypto = __importStar(require("crypto"));
function getNonce() {
    return crypto.randomBytes(16).toString("hex");
}
function getDashboardHtml(cspSource, nonce) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta
        http-equiv="Content-Security-Policy"
        content="default-src 'none'; img-src ${cspSource} data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';"
    />
    <title>AutoPush</title>
    <style nonce="${nonce}">
        :root {
            --bg: #f6f8fa;
            --card: #ffffff;
            --subtle: #f6f8fa;
            --subtle-hover: #f3f4f6;
            --border: #d0d7de;
            --border-light: #e5e7eb;
            --text: #1f2328;
            --muted: #656d76;
            --blue: #1f6feb;
            --blue-hover: #1a5fd0;
            --blue-bg: #ddf4ff;
            --blue-link: #0969da;
            --green: #1a7f37;
            --green-bg: #dafbe1;
            --red: #cf222e;
            --red-bg: #ffebe9;
            --red-border: #ff8182;
            --amber: #9a6700;
            --amber-bg: #fff8c5;
            --amber-border: #d4a72c;
            --shadow-sm: 0 1px 2px rgba(31, 35, 40, 0.04);
            --radius: 8px;
            --mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
            --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
        }

        *, *::before, *::after {
            box-sizing: border-box;
        }

        html, body {
            margin: 0;
            padding: 0;
            background: var(--bg);
            color: var(--text);
            font-family: var(--sans);
            font-size: 13px;
            line-height: 1.5;
            overflow-x: hidden;
        }

        .hidden {
            display: none !important;
        }

        .topbar {
            position: sticky;
            top: 0;
            z-index: 20;
            background: var(--card);
            border-bottom: 1px solid var(--border);
        }

        .topbar-inner {
            max-width: 1120px;
            margin: 0 auto;
            padding: 10px 20px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
        }

        .repo-crumbs {
            display: flex;
            align-items: center;
            gap: 8px;
            min-width: 0;
            flex: 1 1 auto;
        }

        .crumb-icon {
            width: 16px;
            height: 16px;
            color: var(--muted);
            flex: 0 0 auto;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }

        .repo-title {
            font-size: 14px;
            font-weight: 600;
            color: var(--text);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 340px;
        }

        .crumb-sep {
            color: #8c959f;
            font-weight: 400;
            flex: 0 0 auto;
        }

        .branch-pill {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 2px 8px;
            border-radius: 6px;
            background: var(--subtle);
            border: 1px solid var(--border-light);
            font-family: var(--mono);
            font-size: 12px;
            color: var(--text);
            max-width: 200px;
            min-width: 0;
        }

        .branch-pill span {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .topbar-actions {
            display: flex;
            align-items: center;
            gap: 8px;
            flex: 0 0 auto;
        }

        .status-pill {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 4px 10px;
            border-radius: 999px;
            border: 1px solid var(--border-light);
            background: var(--subtle);
            font-size: 12px;
            font-weight: 500;
            color: var(--muted);
            white-space: nowrap;
        }

        .status-pill.ok {
            color: var(--green);
            background: #f0fdf4;
            border-color: #bbf7d0;
        }

        .status-pill.warn {
            color: var(--amber);
            background: var(--amber-bg);
            border-color: #ecd882;
        }

        .status-pill.err {
            color: var(--red);
            background: var(--red-bg);
            border-color: var(--red-border);
        }

        .dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: currentColor;
            flex: 0 0 auto;
        }

        button {
            font-family: inherit;
            font-size: 12px;
            font-weight: 500;
            cursor: pointer;
            border-radius: 6px;
            border: 1px solid var(--border);
            background: var(--card);
            color: var(--text);
            padding: 5px 11px;
            line-height: 18px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            white-space: nowrap;
            transition: background-color 0.12s ease, border-color 0.12s ease;
        }

        button:hover:not(:disabled) {
            background: var(--subtle-hover);
            border-color: #afb8c1;
        }

        button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible {
            outline: 2px solid var(--blue);
            outline-offset: 1px;
        }

        button:disabled {
            opacity: 0.55;
            cursor: not-allowed;
        }

        .btn-primary {
            background: var(--blue);
            border-color: var(--blue);
            color: #ffffff;
        }

        .btn-primary:hover:not(:disabled) {
            background: var(--blue-hover);
            border-color: var(--blue-hover);
        }

        .btn-topbar {
            padding: 5px 10px;
            font-size: 12px;
            font-weight: 500;
            color: var(--text);
            background: var(--card);
            border: 1px solid var(--border);
            box-shadow: var(--shadow-sm);
        }

        .btn-link {
            border: none;
            background: transparent;
            color: var(--blue-link);
            padding: 2px 4px;
            font-weight: 500;
        }

        .btn-link:hover:not(:disabled) {
            background: transparent;
            text-decoration: underline;
        }

        .btn-sm {
            padding: 3px 9px;
            font-size: 12px;
            line-height: 16px;
        }

        svg.ico {
            width: 14px;
            height: 14px;
            flex: 0 0 auto;
            display: block;
        }

        .container {
            max-width: 1120px;
            margin: 0 auto;
            padding: 18px 20px 28px;
            display: flex;
            flex-direction: column;
            gap: 14px;
        }

        .page-head {
            display: flex;
            align-items: baseline;
            justify-content: space-between;
            gap: 12px;
        }

        .page-head h1 {
            margin: 0;
            font-size: 20px;
            font-weight: 600;
            letter-spacing: -0.01em;
            color: var(--text);
        }

        .page-head p {
            margin: 2px 0 0;
            font-size: 12px;
            color: var(--muted);
        }

        .banner {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 9px 13px;
            border-radius: var(--radius);
            border: 1px solid var(--border);
            background: var(--card);
            font-size: 12px;
            min-width: 0;
        }

        .banner.info {
            background: #f0f6ff;
            border-color: #b6d4fe;
            color: #084298;
        }

        .banner.ok {
            background: #f0fdf4;
            border-color: #bbf7d0;
            color: var(--green);
        }

        .banner.warn {
            background: var(--amber-bg);
            border-color: var(--amber-border);
            color: #6f4c00;
        }

        .banner.err {
            background: var(--red-bg);
            border-color: var(--red-border);
            color: #8b1118;
        }

        .banner-body {
            min-width: 0;
            flex: 1 1 auto;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
            overflow-wrap: anywhere;
            word-break: break-word;
        }

        .banner-title {
            font-weight: 600;
            margin-right: 6px;
        }

        .banner-actions {
            flex: 0 0 auto;
            display: flex;
            align-items: center;
            gap: 8px;
        }

        .summary-grid {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 14px;
        }

        .main-grid {
            display: grid;
            grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
            gap: 14px;
            align-items: stretch;
        }

        .summary-grid > *,
        .main-grid > * {
            min-width: 0;
        }

        .card {
            background: var(--card);
            border: 1px solid var(--border);
            border-radius: var(--radius);
            box-shadow: var(--shadow-sm);
            padding: 15px 16px;
            display: flex;
            flex-direction: column;
            gap: 10px;
            min-width: 0;
            overflow: hidden;
        }

        .card-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            min-width: 0;
        }

        .card-title {
            margin: 0;
            font-size: 13px;
            font-weight: 600;
            color: var(--text);
        }

        .kv-list {
            display: flex;
            flex-direction: column;
            gap: 6px;
            margin-top: 2px;
        }

        .kv-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            font-size: 12px;
            min-width: 0;
        }

        .kv-label {
            color: var(--muted);
            flex: 0 0 auto;
        }

        .kv-val {
            color: var(--text);
            font-weight: 500;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .summary-repo {
            font-size: 15px;
            font-weight: 600;
            color: var(--text);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .big-stat {
            display: flex;
            align-items: baseline;
            gap: 8px;
        }

        .big-count {
            font-size: 26px;
            font-weight: 600;
            line-height: 1.1;
            color: var(--text);
        }

        .big-label {
            font-size: 12px;
            color: var(--muted);
        }

        .stat-trio {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 8px;
            padding-top: 4px;
            border-top: 1px solid var(--border-light);
        }

        .stat-item {
            display: flex;
            flex-direction: column;
            gap: 1px;
        }

        .stat-num {
            font-size: 15px;
            font-weight: 600;
        }

        .stat-num.blue { color: var(--blue-link); }
        .stat-num.green { color: var(--green); }
        .stat-num.red { color: var(--red); }

        .stat-cap {
            font-size: 11px;
            color: var(--muted);
        }

        /* Toggle switch */
        .switch {
            position: relative;
            display: inline-block;
            width: 36px;
            height: 20px;
            flex: 0 0 auto;
        }

        .switch input {
            opacity: 0;
            width: 0;
            height: 0;
        }

        .slider {
            position: absolute;
            cursor: pointer;
            inset: 0;
            background: #d0d7de;
            border-radius: 999px;
            transition: background-color 0.15s ease;
        }

        .slider::before {
            content: "";
            position: absolute;
            height: 14px;
            width: 14px;
            left: 3px;
            top: 3px;
            background: #ffffff;
            border-radius: 50%;
            box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
            transition: transform 0.15s ease;
        }

        .switch input:checked + .slider {
            background: var(--blue);
        }

        .switch input:checked + .slider::before {
            transform: translateX(16px);
        }

        .switch input:disabled + .slider {
            opacity: 0.5;
            cursor: not-allowed;
        }

        .sync-sub {
            font-size: 12px;
            color: var(--muted);
            min-height: 18px;
        }

        .sync-actions {
            display: flex;
            align-items: center;
            gap: 8px;
            margin-top: auto;
            padding-top: 4px;
            flex-wrap: wrap;
        }

        /* Changed files */
        .files-toolbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            min-width: 0;
        }

        .search-input {
            flex: 1 1 auto;
            min-width: 0;
            border: 1px solid var(--border);
            border-radius: 6px;
            padding: 5px 9px;
            font-size: 12px;
            font-family: inherit;
            color: var(--text);
            background: var(--subtle);
        }

        .search-input:focus {
            background: var(--card);
        }

        .meta-count {
            font-size: 11px;
            color: var(--muted);
            white-space: nowrap;
            flex: 0 0 auto;
        }

        .check-label {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            font-size: 12px;
            color: var(--muted);
            cursor: pointer;
            user-select: none;
            white-space: nowrap;
        }

        .file-list {
            border: 1px solid var(--border);
            border-radius: 6px;
            background: var(--card);
            max-height: 272px;
            overflow-y: auto;
            overflow-x: hidden;
        }

        .file-row {
            display: flex;
            align-items: center;
            gap: 9px;
            padding: 7px 10px;
            border-bottom: 1px solid var(--border-light);
            min-width: 0;
        }

        .file-row:last-child {
            border-bottom: none;
        }

        .file-row:hover {
            background: var(--subtle);
        }

        .file-row.is-protected {
            background: #fafbfc;
            color: var(--muted);
        }

        .file-info {
            display: flex;
            flex-direction: column;
            min-width: 0;
            flex: 1 1 auto;
        }

        .file-name {
            font-size: 12px;
            font-weight: 500;
            color: var(--text);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .file-row.is-protected .file-name {
            color: var(--muted);
        }

        .file-dir {
            font-size: 11px;
            font-family: var(--mono);
            color: var(--muted);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .badge {
            font-size: 11px;
            font-weight: 500;
            padding: 1px 7px;
            border-radius: 999px;
            border: 1px solid transparent;
            flex: 0 0 auto;
            text-transform: capitalize;
        }

        .badge.modified {
            color: var(--blue-link);
            background: var(--blue-bg);
            border-color: #b6e3ff;
        }

        .badge.added {
            color: var(--green);
            background: var(--green-bg);
            border-color: #aceebb;
        }

        .badge.deleted {
            color: var(--red);
            background: var(--red-bg);
            border-color: #ffcecb;
        }

        .badge.ignored {
            color: var(--muted);
            background: var(--subtle);
            border-color: var(--border-light);
        }

        .badge.valid {
            color: var(--green);
            background: var(--green-bg);
            border-color: #aceebb;
        }

        .badge.review {
            color: var(--amber);
            background: var(--amber-bg);
            border-color: var(--amber-border);
        }

        .badge.rejected {
            color: var(--red);
            background: var(--red-bg);
            border-color: #ffcecb;
        }

        .val-pills {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-wrap: wrap;
        }

        .validation-list {
            border: 1px solid var(--border-light);
            border-radius: 6px;
            max-height: 220px;
            overflow-y: auto;
        }

        .val-row {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 10px;
            padding: 8px 11px;
            border-bottom: 1px solid var(--border-light);
            min-width: 0;
        }

        .val-row:last-child {
            border-bottom: none;
        }

        .val-main {
            min-width: 0;
            flex: 1 1 auto;
            display: flex;
            flex-direction: column;
            gap: 2px;
        }

        .val-head {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-wrap: wrap;
            min-width: 0;
        }

        .val-path {
            font-family: var(--mono);
            font-size: 12px;
            font-weight: 600;
            color: var(--text);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 420px;
        }

        .val-reason {
            font-size: 12px;
            color: var(--text);
            overflow-wrap: anywhere;
        }

        .val-meta {
            font-size: 11px;
            color: var(--muted);
        }

        .val-actions {
            flex: 0 0 auto;
            display: flex;
            align-items: center;
            gap: 6px;
        }

        .empty-state {
            padding: 24px 14px;
            text-align: center;
            color: var(--muted);
            font-size: 12px;
        }

        .footnote {
            font-size: 11px;
            color: var(--muted);
        }

        /* Commit composer */
        .ollama-controls {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }

        .select-sm {
            border: 1px solid var(--border);
            border-radius: 6px;
            padding: 3px 8px;
            font-size: 12px;
            font-family: inherit;
            background: var(--card);
            color: var(--text);
            max-width: 170px;
        }

        textarea.commit-input {
            width: 100%;
            min-height: 108px;
            max-height: 220px;
            resize: vertical;
            border: 1px solid var(--border);
            border-radius: 6px;
            padding: 9px 11px;
            font-family: var(--mono);
            font-size: 12px;
            line-height: 1.5;
            color: var(--text);
            background: var(--card);
        }

        .commit-actions {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            flex-wrap: wrap;
        }

        .diff-details {
            border: 1px solid var(--border-light);
            border-radius: 6px;
            background: var(--subtle);
            padding: 0;
            min-width: 0;
        }

        .diff-details summary {
            cursor: pointer;
            padding: 7px 10px;
            font-size: 12px;
            font-weight: 500;
            color: var(--text);
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            list-style: none;
            user-select: none;
        }

        .diff-details summary::-webkit-details-marker {
            display: none;
        }

        .diff-stats {
            font-family: var(--mono);
            font-size: 11px;
            color: var(--muted);
        }

        .diff-body {
            border-top: 1px solid var(--border-light);
            background: var(--card);
            padding: 8px;
            display: flex;
            flex-direction: column;
            gap: 8px;
            min-width: 0;
        }

        .diff-toolbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            min-width: 0;
        }

        .diff-file-select {
            flex: 1 1 auto;
            min-width: 0;
            border: 1px solid var(--border);
            border-radius: 6px;
            padding: 4px 8px;
            font-family: var(--mono);
            font-size: 11px;
            background: var(--subtle);
            color: var(--text);
        }

        .diff-view {
            border: 1px solid var(--border-light);
            border-radius: 6px;
            background: #fafbfc;
            max-height: 240px;
            overflow: auto;
            font-family: var(--mono);
            font-size: 11px;
            line-height: 1.45;
        }

        .diff-hunk-hdr {
            padding: 3px 8px;
            background: #ddf4ff;
            color: #0969da;
            border-bottom: 1px solid #d0e8ff;
            white-space: pre;
        }

        .diff-line {
            display: flex;
            align-items: stretch;
            min-width: max-content;
            padding: 0 8px 0 0;
        }

        .diff-line.add {
            background: #e6ffec;
        }

        .diff-line.del {
            background: #ffebe9;
        }

        .diff-ln {
            width: 38px;
            padding: 1px 6px;
            text-align: right;
            color: #8c959f;
            user-select: none;
            flex: 0 0 auto;
            border-right: 1px solid var(--border-light);
        }

        .diff-sigil {
            width: 18px;
            text-align: center;
            color: var(--muted);
            user-select: none;
            flex: 0 0 auto;
        }

        .diff-code {
            white-space: pre;
            padding: 1px 8px 1px 2px;
        }

        .diff-note {
            padding: 16px 12px;
            color: var(--muted);
            text-align: center;
            font-family: var(--sans);
            font-size: 12px;
        }

        /* Recent activity */
        .activity-list {
            border: 1px solid var(--border-light);
            border-radius: 6px;
            max-height: 210px;
            overflow-y: auto;
        }

        .activity-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 8px 11px;
            border-bottom: 1px solid var(--border-light);
            min-width: 0;
        }

        .activity-row:last-child {
            border-bottom: none;
        }

        .activity-left {
            display: flex;
            align-items: flex-start;
            gap: 8px;
            min-width: 0;
            flex: 1 1 auto;
        }

        .activity-icon {
            width: 18px;
            height: 18px;
            border-radius: 50%;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 11px;
            font-weight: 700;
            flex: 0 0 auto;
            margin-top: 1px;
        }

        .activity-icon.ok {
            background: var(--green-bg);
            color: var(--green);
        }

        .activity-icon.err {
            background: var(--red-bg);
            color: var(--red);
        }

        .activity-icon.warn {
            background: var(--amber-bg);
            color: var(--amber);
        }

        .activity-main {
            min-width: 0;
            flex: 1 1 auto;
        }

        .activity-msg {
            font-size: 12px;
            font-weight: 500;
            color: var(--text);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .activity-meta {
            font-size: 11px;
            color: var(--muted);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .activity-hash {
            font-family: var(--mono);
            font-size: 11px;
            color: var(--muted);
            background: var(--subtle);
            border: 1px solid var(--border-light);
            border-radius: 5px;
            padding: 1px 6px;
            flex: 0 0 auto;
        }

        .setup-grid {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 10px;
        }

        .setup-item {
            border: 1px solid var(--border-light);
            border-radius: 6px;
            padding: 8px 10px;
            background: var(--subtle);
            display: flex;
            flex-direction: column;
            gap: 2px;
            min-width: 0;
        }

        .setup-label {
            font-size: 11px;
            color: var(--muted);
        }

        .setup-val {
            font-size: 12px;
            font-weight: 600;
            color: var(--text);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .setup-val.ok {
            color: var(--green);
        }

        .setup-val.warn {
            color: var(--amber);
        }

        .setup-guide {
            display: flex;
            flex-direction: column;
            gap: 6px;
            border-top: 1px solid var(--border-light);
            padding-top: 10px;
        }

        .setup-guide-note {
            font-size: 12px;
            color: var(--muted);
            margin: 0;
        }

        .setup-commands {
            margin: 0;
            padding: 9px 11px;
            border: 1px solid var(--border);
            border-radius: 6px;
            background: #fafbfc;
            font-family: var(--mono);
            font-size: 11px;
            line-height: 1.5;
            color: var(--text);
            overflow-x: auto;
        }

        @media (max-width: 820px) {
            .summary-grid,
            .main-grid {
                grid-template-columns: minmax(0, 1fr);
            }
            .setup-grid {
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }
        }

        @media (max-width: 560px) {
            .setup-grid {
                grid-template-columns: minmax(0, 1fr);
            }
            .topbar-inner {
                padding: 9px 12px;
            }
            .container {
                padding: 14px 12px 24px;
            }
            .btn-label-hide-sm {
                display: none;
            }
            .repo-title {
                max-width: 140px;
            }
        }
    </style>
</head>
<body>
    <header class="topbar">
        <div class="topbar-inner">
            <div class="repo-crumbs">
                <span class="crumb-icon" title="Repository">
                    <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path>
                        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>
                    </svg>
                </span>
                <span id="repoName" class="repo-title">Loading…</span>
                <span class="crumb-sep">/</span>
                <span class="branch-pill" title="Current branch">
                    <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <line x1="6" y1="3" x2="6" y2="15"></line>
                        <circle cx="18" cy="6" r="3"></circle>
                        <circle cx="6" cy="18" r="3"></circle>
                        <path d="M18 9a9 9 0 0 1-9 9"></path>
                    </svg>
                    <span id="branchName">—</span>
                </span>
            </div>

            <div class="topbar-actions">
                <span id="remoteStatus" class="status-pill">
                    <span class="dot"></span>
                    <span id="remoteStatusText">Checking…</span>
                </span>
                <button id="btnRefresh" type="button" class="btn-topbar" title="Refresh workspace status">
                    <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <polyline points="23 4 23 10 17 10"></polyline>
                        <polyline points="1 20 1 14 7 14"></polyline>
                        <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
                    </svg>
                    <span class="btn-label-hide-sm">Refresh</span>
                </button>
                <button id="btnSettings" type="button" class="btn-topbar" title="Open AutoPush Settings">
                    <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="3"></circle>
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                    </svg>
                    <span>Settings</span>
                </button>
            </div>
        </div>
    </header>

    <main class="container">
        <section class="page-head">
            <div>
                <h1>Overview</h1>
                <p id="heroSubtitle">Automatic Git synchronization and local AI commit messages.</p>
            </div>
        </section>

        <div id="feedbackBanner" class="banner info hidden"></div>
        <div id="alertBanner" class="banner warn hidden"></div>

        <section id="setupCard" class="card">
            <div class="card-head">
                <h2 class="card-title">Repository Setup &amp; Activation</h2>
                <div class="val-pills">
                    <span id="setupStatusBadge" class="status-pill warn">
                        <span class="dot"></span>
                        <span id="setupStatusText">Setup Required</span>
                    </span>
                    <button id="btnVerifySetup" type="button" class="btn-sm">Verify Setup</button>
                </div>
            </div>
            <div class="setup-grid">
                <div class="setup-item">
                    <span class="setup-label">Git repository</span>
                    <span id="setupRepoVal" class="setup-val">—</span>
                </div>
                <div class="setup-item">
                    <span class="setup-label">Initial commit</span>
                    <span id="setupCommitVal" class="setup-val">—</span>
                </div>
                <div class="setup-item">
                    <span class="setup-label">GitHub remote</span>
                    <span id="setupRemoteVal" class="setup-val">—</span>
                </div>
                <div class="setup-item">
                    <span class="setup-label">Upstream branch</span>
                    <span id="setupUpstreamVal" class="setup-val">—</span>
                </div>
            </div>
            <div id="setupGuide" class="setup-guide hidden">
                <p id="setupGuideNote" class="setup-guide-note">
                    Complete manual Git initialization, initial commit, remote configuration, and first push before enabling AutoPush. AutoPush manages only subsequent changes.
                </p>
                <pre id="setupCommands" class="setup-commands"></pre>
            </div>
        </section>

        <section class="summary-grid">
            <article class="card">
                <div class="card-head">
                    <h2 class="card-title">Repository status</h2>
                </div>
                <div id="summaryRepoName" class="summary-repo">—</div>
                <div class="kv-list">
                    <div class="kv-row">
                        <span class="kv-label">Connection</span>
                        <span id="summaryConnection" class="kv-val">—</span>
                    </div>
                    <div class="kv-row">
                        <span class="kv-label">Branch</span>
                        <span id="summaryBranch" class="kv-val">—</span>
                    </div>
                    <div class="kv-row">
                        <span class="kv-label">Last synced</span>
                        <span id="summaryLastSync" class="kv-val">Never</span>
                    </div>
                </div>
            </article>

            <article class="card">
                <div class="card-head">
                    <h2 class="card-title">Changed files</h2>
                </div>
                <div class="big-stat">
                    <span id="totalChangedCount" class="big-count">0</span>
                    <span class="big-label">files awaiting sync</span>
                </div>
                <div class="stat-trio">
                    <div class="stat-item">
                        <span id="modifiedCount" class="stat-num blue">0</span>
                        <span class="stat-cap">Modified</span>
                    </div>
                    <div class="stat-item">
                        <span id="addedCount" class="stat-num green">0</span>
                        <span class="stat-cap">Added</span>
                    </div>
                    <div class="stat-item">
                        <span id="deletedCount" class="stat-num red">0</span>
                        <span class="stat-cap">Deleted</span>
                    </div>
                </div>
            </article>

            <article class="card">
                <div class="card-head">
                    <h2 class="card-title">Automatic synchronization</h2>
                    <label class="switch" title="Toggle automatic synchronization">
                        <input id="toggleAutoSync" type="checkbox" />
                        <span class="slider"></span>
                    </label>
                </div>
                <div id="autoSyncText" class="sync-sub">Checking configuration…</div>
                <div id="lastSyncText" class="sync-sub">Last sync: Never</div>
                <div class="sync-actions">
                    <button id="btnSyncNow" type="button" class="btn-primary">Sync Now</button>
                    <button id="btnRetryPush" type="button" class="hidden">Retry Push</button>
                </div>
            </article>
        </section>

        <section class="main-grid">
            <article class="card">
                <div class="card-head">
                    <h2 class="card-title">Changed Files</h2>
                    <label class="check-label">
                        <input id="selectAllCheck" type="checkbox" />
                        <span>Select all (<span id="selectedCount">0</span>)</span>
                    </label>
                </div>
                <div class="files-toolbar">
                    <input id="fileSearch" class="search-input" type="search" placeholder="Filter files by name or path…" />
                    <span id="fileCountMeta" class="meta-count">0 files</span>
                </div>
                <div id="fileList" class="file-list">
                    <div class="empty-state">Working tree is clean.</div>
                </div>
                <div id="protectedNote" class="footnote hidden"></div>
            </article>

            <article class="card">
                <div class="card-head">
                    <h2 class="card-title">Commit Message</h2>
                    <div class="ollama-controls">
                        <span id="ollamaStatus" class="status-pill">
                            <span class="dot"></span>
                            <span id="ollamaStatusText">Ollama…</span>
                        </span>
                        <select id="modelSelect" class="select-sm" title="Select Ollama model"></select>
                    </div>
                </div>
                <div id="ollamaHint" class="footnote">Generated locally with Ollama.</div>
                <textarea id="commitMessage" class="commit-input" placeholder="Describe your changes or click Generate Message…"></textarea>
                <div id="draftHint" class="footnote">Ready to generate or write a commit message.</div>
                <div class="commit-actions">
                    <button id="btnGenerate" type="button">
                        <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"></path>
                        </svg>
                        <span id="btnGenerateText">Generate Message</span>
                    </button>
                    <button id="btnCommitPush" type="button" class="btn-primary">
                        <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <line x1="12" y1="19" x2="12" y2="5"></line>
                            <polyline points="5 12 12 5 19 12"></polyline>
                        </svg>
                        <span id="btnCommitPushText">Commit &amp; Push</span>
                    </button>
                </div>

                <details id="diffDetails" class="diff-details">
                    <summary>
                        <span>Inspect Diff</span>
                        <span id="diffSummary" class="diff-stats">+0 -0</span>
                    </summary>
                    <div class="diff-body">
                        <div class="diff-toolbar">
                            <select id="diffFileSelect" class="diff-file-select" title="Choose file to inspect"></select>
                        </div>
                        <div id="diffView" class="diff-view">
                            <div class="diff-note">Expand to inspect diff for selected files.</div>
                        </div>
                    </div>
                </details>
            </article>
        </section>

        <section class="card">
            <div class="card-head">
                <h2 class="card-title">Change Validation</h2>
                <div class="val-pills">
                    <span id="valTotalCount" class="status-pill">0 analyzed</span>
                    <span id="valValidCount" class="status-pill ok">0 valid</span>
                    <span id="valReviewCount" class="status-pill warn">0 review</span>
                    <span id="valRejectedCount" class="status-pill err">0 rejected</span>
                    <button id="btnApproveAllReview" type="button" class="btn-sm hidden">Approve All Review</button>
                </div>
            </div>
            <div id="validationList" class="validation-list">
                <div class="empty-state">No changed files analyzed yet.</div>
            </div>
        </section>

        <section class="card">
            <div class="card-head">
                <h2 class="card-title">Recent Activity</h2>
                <button id="btnOpenLog" type="button" class="btn-link">View output log &rarr;</button>
            </div>
            <div id="activityList" class="activity-list">
                <div class="empty-state">No recent synchronization activity yet.</div>
            </div>
        </section>
    </main>

    <script nonce="${nonce}">
` + String.raw `(function () {
    const vscode = acquireVsCodeApi();

    const el = {
        repoName: document.getElementById("repoName"),
        branchName: document.getElementById("branchName"),
        remoteStatus: document.getElementById("remoteStatus"),
        remoteStatusText: document.getElementById("remoteStatusText"),
        btnRefresh: document.getElementById("btnRefresh"),
        btnSettings: document.getElementById("btnSettings"),
        heroSubtitle: document.getElementById("heroSubtitle"),
        feedbackBanner: document.getElementById("feedbackBanner"),
        alertBanner: document.getElementById("alertBanner"),
        setupCard: document.getElementById("setupCard"),
        setupStatusBadge: document.getElementById("setupStatusBadge"),
        setupStatusText: document.getElementById("setupStatusText"),
        btnVerifySetup: document.getElementById("btnVerifySetup"),
        setupRepoVal: document.getElementById("setupRepoVal"),
        setupCommitVal: document.getElementById("setupCommitVal"),
        setupRemoteVal: document.getElementById("setupRemoteVal"),
        setupUpstreamVal: document.getElementById("setupUpstreamVal"),
        setupGuide: document.getElementById("setupGuide"),
        setupGuideNote: document.getElementById("setupGuideNote"),
        setupCommands: document.getElementById("setupCommands"),
        summaryRepoName: document.getElementById("summaryRepoName"),
        summaryConnection: document.getElementById("summaryConnection"),
        summaryBranch: document.getElementById("summaryBranch"),
        summaryLastSync: document.getElementById("summaryLastSync"),
        totalChangedCount: document.getElementById("totalChangedCount"),
        modifiedCount: document.getElementById("modifiedCount"),
        addedCount: document.getElementById("addedCount"),
        deletedCount: document.getElementById("deletedCount"),
        toggleAutoSync: document.getElementById("toggleAutoSync"),
        autoSyncText: document.getElementById("autoSyncText"),
        lastSyncText: document.getElementById("lastSyncText"),
        btnSyncNow: document.getElementById("btnSyncNow"),
        btnRetryPush: document.getElementById("btnRetryPush"),
        selectAllCheck: document.getElementById("selectAllCheck"),
        selectedCount: document.getElementById("selectedCount"),
        fileSearch: document.getElementById("fileSearch"),
        fileCountMeta: document.getElementById("fileCountMeta"),
        fileList: document.getElementById("fileList"),
        protectedNote: document.getElementById("protectedNote"),
        ollamaStatus: document.getElementById("ollamaStatus"),
        ollamaStatusText: document.getElementById("ollamaStatusText"),
        modelSelect: document.getElementById("modelSelect"),
        ollamaHint: document.getElementById("ollamaHint"),
        commitMessage: document.getElementById("commitMessage"),
        draftHint: document.getElementById("draftHint"),
        btnGenerate: document.getElementById("btnGenerate"),
        btnGenerateText: document.getElementById("btnGenerateText"),
        btnCommitPush: document.getElementById("btnCommitPush"),
        btnCommitPushText: document.getElementById("btnCommitPushText"),
        diffDetails: document.getElementById("diffDetails"),
        diffSummary: document.getElementById("diffSummary"),
        diffFileSelect: document.getElementById("diffFileSelect"),
        diffView: document.getElementById("diffView"),
        valTotalCount: document.getElementById("valTotalCount"),
        valValidCount: document.getElementById("valValidCount"),
        valReviewCount: document.getElementById("valReviewCount"),
        valRejectedCount: document.getElementById("valRejectedCount"),
        btnApproveAllReview: document.getElementById("btnApproveAllReview"),
        validationList: document.getElementById("validationList"),
        activityList: document.getElementById("activityList"),
        btnOpenLog: document.getElementById("btnOpenLog")
    };

    let state = null;
    let diffData = null;
    let selectedFiles = new Set();
    let selectionInitialized = false;
    let dirtyDraft = false;
    let searchQuery = "";
    let selectedDiffPath = "";
    let pendingAction = null;

    function escapeHtml(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function shortText(value, maxLen) {
        const compact = String(value || "").replace(/\s+/g, " ").trim();
        if (!compact) return "";
        if (compact.length <= maxLen) return compact;
        return compact.slice(0, Math.max(0, maxLen - 1)).trimEnd() + "\u2026";
    }

    function formatRelativeTime(isoString) {
        if (!isoString) return "Never";
        const ts = Date.parse(isoString);
        if (!Number.isFinite(ts)) return "Unknown";
        const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
        if (diffSec < 60) return diffSec < 10 ? "Just now" : diffSec + "s ago";
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return diffMin + "m ago";
        const diffHr = Math.floor(diffMin / 60);
        if (diffHr < 24) return diffHr + "h ago";
        return new Date(ts).toLocaleDateString();
    }

    function getEligibleFiles() {
        if (!state || !state.git || !Array.isArray(state.git.files)) return [];
        return state.git.files.filter(function (f) { return !f.protected; });
    }

    function getSelectedEligiblePaths() {
        return getEligibleFiles()
            .filter(function (f) { return selectedFiles.has(f.absolutePath); })
            .map(function (f) { return f.absolutePath; });
    }

    function syncSelectedSet() {
        const eligible = getEligibleFiles();
        const eligibleSet = new Set(eligible.map(function (f) { return f.absolutePath; }));
        if (!selectionInitialized) {
            selectedFiles = new Set(eligibleSet);
            selectionInitialized = true;
            return;
        }
        const next = new Set();
        for (const path of selectedFiles) {
            if (eligibleSet.has(path)) next.add(path);
        }
        selectedFiles = next;
    }

    function requestDiffIfOpen() {
        if (!el.diffDetails.open) return;
        const files = getSelectedEligiblePaths();
        if (files.length === 0) {
            diffData = null;
            renderDiff();
            return;
        }
        vscode.postMessage({ type: "requestDiff", files: files });
    }

    function showFeedback(kind, message) {
        if (!message) {
            el.feedbackBanner.className = "banner info hidden";
            el.feedbackBanner.innerHTML = "";
            return;
        }
        el.feedbackBanner.className = "banner " + kind;
        el.feedbackBanner.innerHTML =
            '<div class="banner-body">' + escapeHtml(shortText(message, 180)) + "</div>";
    }

    function getSetupInfo() {
        if (state && state.setup) {
            return state.setup;
        }
        const g = (state && state.git) || {};
        const ready = Boolean(state && state.hasWorkspace && g.isGitRepo && g.hasRemote && !g.detached);
        return {
            hasWorkspace: Boolean(state && state.hasWorkspace),
            isGitRepo: Boolean(g.isGitRepo),
            hasInitialCommit: ready,
            hasRemote: Boolean(g.hasRemote),
            remoteUrl: g.remoteUrl,
            isGitHubRemote: Boolean(g.hasRemote),
            branch: g.branch || "\u2014",
            detached: Boolean(g.detached),
            hasUpstream: ready,
            upstreamBranch: ready && g.branch ? "origin/" + g.branch : undefined,
            ready: ready,
            statusLabel: ready ? "Ready" : "Setup Required",
            missingSteps: [],
            manualInstructions: []
        };
    }

    function renderSetupCard() {
        const setup = getSetupInfo();
        const ready = Boolean(setup.ready && !setup.ambiguousReason);

        el.setupStatusBadge.className = ready ? "status-pill ok" : "status-pill warn";
        el.setupStatusText.textContent = setup.ambiguousReason
            ? "Paused (Ambiguous)"
            : ready
                ? "Ready"
                : "Setup Required";

        el.setupRepoVal.className = "setup-val " + (setup.isGitRepo ? "ok" : "warn");
        el.setupRepoVal.textContent = !setup.hasWorkspace
            ? "No folder open"
            : setup.isGitRepo
                ? "Detected"
                : "Not initialized";

        el.setupCommitVal.className = "setup-val " + (setup.hasInitialCommit ? "ok" : "warn");
        el.setupCommitVal.textContent = setup.hasInitialCommit ? "Present" : "Missing";

        const hasValidGitHubRemote = Boolean(setup.hasRemote && setup.isGitHubRemote);
        el.setupRemoteVal.className = "setup-val " + (hasValidGitHubRemote ? "ok" : "warn");
        el.setupRemoteVal.textContent = !setup.hasRemote
            ? "Not configured"
            : !setup.isGitHubRemote
                ? "Non-GitHub remote"
                : (setup.remoteUrl || "Connected");
        el.setupRemoteVal.title = setup.remoteUrl || "";

        el.setupUpstreamVal.className = "setup-val " + (setup.hasUpstream ? "ok" : "warn");
        el.setupUpstreamVal.textContent = setup.hasUpstream
            ? (setup.upstreamBranch || "Tracking")
            : (setup.detached ? "Detached HEAD" : "Not set");

        const instructions = Array.isArray(setup.manualInstructions) ? setup.manualInstructions : [];
        if (ready || instructions.length === 0) {
            el.setupGuide.classList.add("hidden");
            el.setupCommands.textContent = "";
        } else {
            el.setupGuide.classList.remove("hidden");
            el.setupCommands.textContent = instructions.join("\n");
        }
    }

    function renderAlert() {
        const setup = getSetupInfo();
        if (!state) {
            el.alertBanner.className = "banner warn hidden";
            el.alertBanner.innerHTML = "";
            return;
        }
        if (!state.hasWorkspace) {
            el.alertBanner.className = "banner info";
            el.alertBanner.innerHTML = '<div class="banner-body"><span class="banner-title">No workspace open</span>Open a Git project folder in VS Code to begin manual Git setup.</div>';
            return;
        }
        if (state.git.hasConflicts || setup.ambiguousReason) {
            el.alertBanner.className = "banner err";
            el.alertBanner.innerHTML = '<div class="banner-body"><span class="banner-title">Repository attention required</span>' +
                escapeHtml(shortText(setup.ambiguousReason || "Resolve Git merge conflicts before committing or pushing.", 180)) + "</div>";
            return;
        }
        if (!setup.ready) {
            el.alertBanner.className = "banner warn hidden";
            el.alertBanner.innerHTML = "";
            return;
        }
        if (state.pendingPush) {
            const p = state.pendingPush;
            const errNote = p.lastError ? " — " + shortText(p.lastError, 140) : "";
            el.alertBanner.className = "banner warn";
            el.alertBanner.innerHTML =
                '<div class="banner-body"><span class="banner-title">Pending push on ' + escapeHtml(p.branch || state.git.branch) + "</span>" +
                "Local commit " + escapeHtml((p.commitHash || "").slice(0, 7)) + " awaiting push" + escapeHtml(errNote) + "</div>" +
                '<div class="banner-actions"><button id="btnAlertRetry" type="button" class="btn-sm">Retry Push</button></div>';
            const btn = document.getElementById("btnAlertRetry");
            if (btn) {
                btn.disabled = Boolean(state.isSyncing);
                btn.addEventListener("click", function () {
                    vscode.postMessage({ type: "retryPush" });
                });
            }
            return;
        }
        if (state.git.hasUnrelatedStaged) {
            const stagedList = Array.isArray(state.git.stagedFiles) ? state.git.stagedFiles : [];
            const shown = stagedList.slice(0, 3).join(", ");
            const moreCount = stagedList.length > 3 ? " +" + (stagedList.length - 3) + " more" : "";
            const preview = shown ? shown + moreCount : "index changes";
            if (state.git.hasStagedSensitive) {
                el.alertBanner.className = "banner err";
                el.alertBanner.innerHTML =
                    '<div class="banner-body"><span class="banner-title">Sensitive file staged in Git index</span>' +
                    escapeHtml(preview) + " must be unstaged before AutoPush can commit or push.</div>" +
                    '<div class="banner-actions"><button id="btnUnstageStaged" type="button" class="btn-sm">Unstage Staged</button></div>';
            } else {
                el.alertBanner.className = "banner warn";
                el.alertBanner.innerHTML =
                    '<div class="banner-body"><span class="banner-title">Staged changes detected</span>' +
                    escapeHtml(preview) + " — unstage to edit in Changed Files, or commit staged + selected changes now.</div>" +
                    '<div class="banner-actions">' +
                    '<button id="btnUnstageStaged" type="button" class="btn-sm">Unstage Staged</button>' +
                    (state.git.hasRemote
                        ? '<button id="btnCommitStaged" type="button" class="btn-sm btn-primary">Commit Staged &amp; Push</button>'
                        : "") +
                    "</div>";
            }
            const btnUnstage = document.getElementById("btnUnstageStaged");
            if (btnUnstage) {
                btnUnstage.disabled = Boolean(state.isSyncing);
                btnUnstage.addEventListener("click", function () {
                    vscode.postMessage({ type: "unstageAll" });
                });
            }
            const btnCommitStaged = document.getElementById("btnCommitStaged");
            if (btnCommitStaged) {
                btnCommitStaged.disabled = Boolean(state.isSyncing);
                btnCommitStaged.addEventListener("click", function () {
                    pendingAction = "commit";
                    renderCommitCard();
                    vscode.postMessage({
                        type: "commitAndPush",
                        files: getSelectedEligiblePaths(),
                        message: (el.commitMessage.value || "").trim(),
                        includeStaged: true
                    });
                });
            }
            return;
        }
        if (state.validation && state.validation.rejectedCount > 0) {
            el.alertBanner.className = "banner err";
            el.alertBanner.innerHTML =
                '<div class="banner-body"><span class="banner-title">Validation rejected changes</span>' +
                escapeHtml(shortText(state.validation.blockingReason || "Fix rejected files before syncing.", 180)) + "</div>";
            return;
        }
        if (state.validation && state.validation.unapprovedReviewCount > 0) {
            el.alertBanner.className = "banner warn";
            el.alertBanner.innerHTML =
                '<div class="banner-body"><span class="banner-title">Review required before sync</span>' +
                escapeHtml(shortText(state.validation.blockingReason || "Approve reviewed changes below to push.", 160)) + "</div>" +
                '<div class="banner-actions"><button id="btnAlertApproveReview" type="button" class="btn-sm btn-primary">Approve Review</button></div>';
            const btnApprove = document.getElementById("btnAlertApproveReview");
            if (btnApprove) {
                btnApprove.disabled = Boolean(state.isSyncing);
                btnApprove.addEventListener("click", function () {
                    vscode.postMessage({ type: "approveAllReview" });
                });
            }
            return;
        }
        if (state.lastError) {
            el.alertBanner.className = "banner err";
            el.alertBanner.innerHTML = '<div class="banner-body"><span class="banner-title">Last sync error</span>' + escapeHtml(shortText(state.lastError, 180)) + "</div>";
            return;
        }
        if (!state.git.hasRemote) {
            el.alertBanner.className = "banner warn";
            el.alertBanner.innerHTML = '<div class="banner-body"><span class="banner-title">No Git remote configured</span>Commits can still be created locally, or add an origin remote to push.</div>';
            return;
        }
        el.alertBanner.className = "banner warn hidden";
        el.alertBanner.innerHTML = "";
    }

    function renderHeaderAndSummary() {
        const g = state.git;
        const setup = getSetupInfo();
        const ready = Boolean(setup.ready && !setup.ambiguousReason);
        const repoLabel = state.hasWorkspace ? (g.repoDisplayName || "Workspace") : "No workspace";
        const branchLabel = g.isGitRepo ? (g.branch || "HEAD") : "—";

        el.repoName.textContent = repoLabel;
        el.branchName.textContent = branchLabel;
        el.summaryRepoName.textContent = repoLabel;
        el.summaryBranch.textContent = g.isGitRepo ? (branchLabel + (g.detached ? " (detached)" : "")) : "Not a repository";

        const syncedStr = formatRelativeTime(state.lastSyncAt);
        el.summaryLastSync.textContent = syncedStr;
        el.lastSyncText.textContent = "Last sync: " + syncedStr;

        if (!state.hasWorkspace) {
            el.remoteStatus.className = "status-pill";
            el.remoteStatusText.textContent = "No workspace";
            el.summaryConnection.textContent = "No workspace";
        } else if (!g.isGitRepo) {
            el.remoteStatus.className = "status-pill warn";
            el.remoteStatusText.textContent = "Setup Required";
            el.summaryConnection.textContent = "Not initialized";
        } else if (!ready) {
            el.remoteStatus.className = "status-pill warn";
            el.remoteStatusText.textContent = "Setup Required";
            el.summaryConnection.textContent = !setup.hasRemote
                ? "Local only"
                : !setup.isGitHubRemote
                    ? "Non-GitHub remote"
                    : "Upstream missing";
        } else {
            el.remoteStatus.className = "status-pill ok";
            el.remoteStatusText.textContent = "Ready";
            el.summaryConnection.textContent = "Connected";
        }

        el.totalChangedCount.textContent = String(g.counts.totalEligible);
        el.modifiedCount.textContent = String(g.counts.modified);
        el.addedCount.textContent = String(g.counts.added);
        el.deletedCount.textContent = String(g.counts.deleted);

        el.toggleAutoSync.checked = Boolean(ready && state.autoSync);
        el.toggleAutoSync.disabled = !ready;

        if (state.isSyncing) {
            el.autoSyncText.textContent = "Synchronizing changes…";
        } else if (!ready) {
            el.autoSyncText.textContent = "Complete manual GitHub setup above before enabling AutoSync.";
        } else if (state.autoSync) {
            el.autoSyncText.textContent = "Watching " + branchLabel + " (" + state.debounceSeconds + "s debounce)";
        } else {
            el.autoSyncText.textContent = "Ready. Enable AutoSync or use Sync Now.";
        }

        el.btnSyncNow.disabled = !ready || state.isSyncing || g.hasConflicts || (g.counts.totalEligible === 0 && !state.pendingPush);
        el.btnSyncNow.textContent = state.isSyncing ? "Syncing…" : "Sync Now";

        if (state.pendingPush) {
            el.btnRetryPush.classList.remove("hidden");
            el.btnRetryPush.disabled = Boolean(state.isSyncing || g.hasConflicts);
        } else {
            el.btnRetryPush.classList.add("hidden");
        }
    }

    function renderFileList() {
        const allFiles = state.git.files || [];
        const eligible = getEligibleFiles();
        const selectedPaths = getSelectedEligiblePaths();
        el.selectedCount.textContent = String(selectedPaths.length);

        const q = searchQuery.trim().toLowerCase();
        const visible = q
            ? allFiles.filter(function (f) {
                return (f.relativePath || "").toLowerCase().includes(q) ||
                    (f.fileName || "").toLowerCase().includes(q);
            })
            : allFiles;

        el.fileCountMeta.textContent = q
            ? visible.length + " of " + allFiles.length + " files"
            : allFiles.length + (allFiles.length === 1 ? " file" : " files");

        el.selectAllCheck.disabled = eligible.length === 0;
        el.selectAllCheck.checked = eligible.length > 0 && selectedPaths.length === eligible.length;

        if (allFiles.length === 0) {
            el.fileList.innerHTML = state.git.hasUnrelatedStaged
                ? '<div class="empty-state">Changes are staged in the Git index — click Unstage Staged or Commit Staged &amp; Push above.</div>'
                : '<div class="empty-state">Working tree is clean — no awaiting changes.</div>';
        } else if (visible.length === 0) {
            el.fileList.innerHTML = '<div class="empty-state">No files match "' + escapeHtml(searchQuery) + '".</div>';
        } else {
            el.fileList.innerHTML = visible.map(function (f) {
                const checked = !f.protected && selectedFiles.has(f.absolutePath);
                const badgeText = f.protected ? "Protected" : f.changeType;
                const badgeCls = f.protected ? "ignored" : f.changeType;
                return '<div class="file-row' + (f.protected ? " is-protected" : "") + '">' +
                    '<input type="checkbox" class="file-check" data-abs="' + escapeHtml(f.absolutePath) + '"' +
                    (checked ? " checked" : "") +
                    (f.protected ? " disabled" : "") + " />" +
                    '<div class="file-info">' +
                    '<span class="file-name" title="' + escapeHtml(f.relativePath) + '">' + escapeHtml(f.fileName || f.relativePath) + "</span>" +
                    '<span class="file-dir">' + escapeHtml(f.directory || "/") + "</span>" +
                    "</div>" +
                    '<span class="badge ' + escapeHtml(badgeCls) + '">' + escapeHtml(badgeText) + "</span>" +
                    "</div>";
            }).join("");
        }

        if (state.git.counts.protected > 0) {
            el.protectedNote.textContent = state.git.counts.protected + " protected or ignored file(s) excluded from commit.";
            el.protectedNote.classList.remove("hidden");
        } else {
            el.protectedNote.textContent = "";
            el.protectedNote.classList.add("hidden");
        }
    }

    function renderCommitCard() {
        const ol = state.ollama;
        el.ollamaStatus.className = ol.connected ? "status-pill ok" : "status-pill warn";
        el.ollamaStatusText.textContent = ol.connected ? "Ollama ready" : "Fallback mode";

        const models = Array.isArray(ol.availableModels) && ol.availableModels.length > 0
            ? ol.availableModels
            : [ol.model || "gemma3:4b"];
        el.modelSelect.innerHTML = models.map(function (m) {
            const sel = m === ol.model ? " selected" : "";
            return '<option value="' + escapeHtml(m) + '"' + sel + ">" + escapeHtml(m) + "</option>";
        }).join("");
        el.modelSelect.value = ol.model || models[0];
        el.modelSelect.disabled = !state.hasWorkspace;

        el.ollamaHint.textContent = ol.connected
            ? "Connected to local Ollama (" + (ol.model || "gemma3:4b") + ")."
            : "Ollama not detected — deterministic fallback messages will be used.";

        const selectedCount = getSelectedEligiblePaths().length;
        const setup = getSetupInfo();
        const setupOk = Boolean(setup.ready && !setup.ambiguousReason);
        const canAct = state.hasWorkspace && state.git.isGitRepo && !state.git.hasConflicts && !state.isSyncing;

        el.btnGenerate.disabled = !canAct || selectedCount === 0 || pendingAction === "generate";
        el.btnCommitPush.disabled = !setupOk || !canAct || selectedCount === 0 || pendingAction === "commit";
        el.btnGenerateText.textContent = pendingAction === "generate" ? "Generating\u2026" : "Generate Message";
        el.btnCommitPushText.textContent = pendingAction === "commit" ? "Pushing\u2026" : "Commit & Push";
    }

    function renderDiff() {
        if (!diffData || !Array.isArray(diffData.files) || diffData.files.length === 0) {
            el.diffSummary.textContent = "+0 -0";
            el.diffFileSelect.innerHTML = '<option value="">No diff loaded</option>';
            el.diffFileSelect.disabled = true;
            el.diffView.innerHTML = '<div class="diff-note">' +
                (el.diffDetails.open ? "No text changes to display for selected files." : "Expand to inspect diff for selected files.") +
                "</div>";
            return;
        }

        el.diffSummary.textContent = "+" + diffData.totalAdditions + " -" + diffData.totalDeletions;
        el.diffFileSelect.disabled = false;

        const paths = diffData.files.map(function (f) { return f.relativePath; });
        if (!selectedDiffPath || !paths.includes(selectedDiffPath)) {
            selectedDiffPath = paths[0];
        }

        el.diffFileSelect.innerHTML = diffData.files.map(function (f) {
            const sel = f.relativePath === selectedDiffPath ? " selected" : "";
            return '<option value="' + escapeHtml(f.relativePath) + '"' + sel + ">" +
                escapeHtml(f.relativePath) + " (+" + f.additions + " -" + f.deletions + ")</option>";
        }).join("");
        el.diffFileSelect.value = selectedDiffPath;

        const file = diffData.files.find(function (f) { return f.relativePath === selectedDiffPath; }) || diffData.files[0];

        if (file.previewOmitted) {
            el.diffView.innerHTML = '<div class="diff-note">Diff preview omitted for large or generated file (' + escapeHtml(file.relativePath) + ").</div>";
            return;
        }
        if (file.isBinary) {
            el.diffView.innerHTML = '<div class="diff-note">Binary file changed — text preview unavailable.</div>';
            return;
        }
        if (!file.hunks || file.hunks.length === 0) {
            el.diffView.innerHTML = '<div class="diff-note">No line hunks available (' + escapeHtml(file.changeType) + ").</div>";
            return;
        }

        const chunks = [];
        for (const h of file.hunks) {
            chunks.push('<div class="diff-hunk-hdr">' + escapeHtml(h.header) + "</div>");
            for (const line of h.lines || []) {
                const cls = line.type === "add" ? " add" : line.type === "del" ? " del" : "";
                const ln = line.type === "del" ? (line.oldLine ?? "") : (line.newLine ?? line.oldLine ?? "");
                const sig = line.type === "add" ? "+" : line.type === "del" ? "-" : " ";
                chunks.push(
                    '<div class="diff-line' + cls + '">' +
                    '<span class="diff-ln">' + escapeHtml(ln) + "</span>" +
                    '<span class="diff-sigil">' + sig + "</span>" +
                    '<span class="diff-code">' + escapeHtml(line.content) + "</span>" +
                    "</div>"
                );
            }
        }
        el.diffView.innerHTML = chunks.join("");
    }

    function renderActivity() {
        const items = Array.isArray(state.syncHistory) && state.syncHistory.length > 0
            ? state.syncHistory.slice(0, 8)
            : (state.git.recentCommits || []).slice(0, 8).map(function (c) {
                return {
                    id: c.hash,
                    timestamp: c.committedAt,
                    branch: c.branch || state.git.branch,
                    commitHash: c.hash,
                    message: c.subject,
                    status: c.pushed ? "pushed" : "committed",
                    filesCount: 0
                };
            });

        if (items.length === 0) {
            el.activityList.innerHTML = '<div class="empty-state">No recent synchronization activity yet.</div>';
            return;
        }

        el.activityList.innerHTML = items.map(function (item) {
            const isErr = item.status === "failed";
            const isWarn = item.status === "pending" || item.status === "committed";
            const iconCls = isErr ? "err" : isWarn ? "warn" : "ok";
            const iconGlyph = isErr ? "!" : isWarn ? "\u2022" : "\u2713";
            const statusText = item.status === "pushed"
                ? "Pushed"
                : item.status === "failed"
                    ? "Failed" + (item.error ? ": " + shortText(item.error, 70) : "")
                    : item.status === "pending"
                        ? "Pending push"
                        : "Committed";
            const filesNote = item.filesCount > 0 ? " \u00b7 " + item.filesCount + " file" + (item.filesCount === 1 ? "" : "s") : "";
            const metaLine = (item.branch || "HEAD") + " \u00b7 " + formatRelativeTime(item.timestamp) + filesNote + " \u00b7 " + statusText;
            const hashBadge = item.commitHash ? '<span class="activity-hash">' + escapeHtml(item.commitHash.slice(0, 7)) + "</span>" : "";

            return '<div class="activity-row">' +
                '<div class="activity-left">' +
                '<span class="activity-icon ' + iconCls + '">' + iconGlyph + "</span>" +
                '<div class="activity-main">' +
                '<div class="activity-msg" title="' + escapeHtml(item.message) + '">' + escapeHtml(shortText(item.message || "Update workspace", 90)) + "</div>" +
                '<div class="activity-meta">' + escapeHtml(metaLine) + "</div>" +
                "</div>" +
                "</div>" +
                hashBadge +
                "</div>";
        }).join("");
    }

    function renderValidation() {
        const val = state && state.validation;
        if (!val || val.totalAnalyzed === 0) {
            el.valTotalCount.textContent = "0 analyzed";
            el.valValidCount.textContent = "0 valid";
            el.valReviewCount.textContent = "0 review";
            el.valRejectedCount.textContent = "0 rejected";
            el.btnApproveAllReview.classList.add("hidden");
            el.validationList.innerHTML = '<div class="empty-state">No changed files analyzed yet.</div>';
            return;
        }

        el.valTotalCount.textContent = String(val.totalAnalyzed) + " analyzed";
        el.valValidCount.textContent = String(val.validCount) + " valid";
        el.valReviewCount.textContent = String(val.needsReviewCount) + " review";
        el.valRejectedCount.textContent = String(val.rejectedCount) + " rejected";

        if (val.unapprovedReviewCount > 0) {
            el.btnApproveAllReview.classList.remove("hidden");
            el.btnApproveAllReview.disabled = Boolean(state.isSyncing);
        } else {
            el.btnApproveAllReview.classList.add("hidden");
        }

        const files = Array.isArray(val.files) ? val.files : [];
        el.validationList.innerHTML = files.map(function (f) {
            const isRejected = f.outcome === "REJECTED";
            const isReview = f.outcome === "NEEDS_REVIEW";
            const badgeCls = isRejected
                ? "rejected"
                : isReview && !f.approved
                    ? "review"
                    : "valid";
            const badgeText = isRejected
                ? "Rejected"
                : isReview
                    ? (f.approved ? "Approved" : "Needs Review")
                    : "Valid";

            let actionHtml = "";
            if (isReview && !f.approved) {
                actionHtml = '<button type="button" class="btn-sm" data-action="approve" data-rel="' +
                    escapeHtml(f.relativePath) + '" data-fp="' + escapeHtml(f.fingerprint) + '">Approve</button>';
            } else if (isReview && f.approved) {
                actionHtml = '<button type="button" class="btn-link" data-action="revoke" data-rel="' +
                    escapeHtml(f.relativePath) + '">Revoke</button>';
            }

            const diffMeta = "+" + (f.linesAdded || 0) + " -" + (f.linesDeleted || 0) +
                " \u00b7 " + (f.validatorUsed || "Validator") +
                (f.semanticValidated ? "" : " (basic)");

            return '<div class="val-row">' +
                '<div class="val-main">' +
                '<div class="val-head">' +
                '<span class="badge ' + badgeCls + '">' + badgeText + "</span>" +
                '<span class="val-path" title="' + escapeHtml(f.relativePath) + '">' + escapeHtml(f.relativePath) + "</span>" +
                "</div>" +
                '<div class="val-reason">' + escapeHtml(shortText(f.primaryReason, 180)) + "</div>" +
                '<div class="val-meta">' + escapeHtml(diffMeta) + "</div>" +
                "</div>" +
                '<div class="val-actions">' + actionHtml + "</div>" +
                "</div>";
        }).join("");
    }

    function renderAll() {
        if (!state) return;
        syncSelectedSet();
        renderHeaderAndSummary();
        renderSetupCard();
        renderAlert();
        renderFileList();
        renderCommitCard();
        renderValidation();
        renderActivity();
        renderDiff();
    }

    // Event bindings
    el.btnRefresh.addEventListener("click", function () {
        showFeedback("info", "");
        vscode.postMessage({ type: "refresh" });
    });

    el.btnVerifySetup.addEventListener("click", function () {
        showFeedback("info", "");
        vscode.postMessage({ type: "refresh" });
    });

    el.btnSettings.addEventListener("click", function () {
        vscode.postMessage({ type: "openSettings" });
    });

    el.btnOpenLog.addEventListener("click", function () {
        vscode.postMessage({ type: "openOutput" });
    });

    el.toggleAutoSync.addEventListener("change", function () {
        vscode.postMessage({ type: "toggleAutoSync", enabled: Boolean(el.toggleAutoSync.checked) });
    });

    el.btnSyncNow.addEventListener("click", function () {
        vscode.postMessage({ type: "syncNow" });
    });

    el.btnRetryPush.addEventListener("click", function () {
        vscode.postMessage({ type: "retryPush" });
    });

    el.fileSearch.addEventListener("input", function () {
        searchQuery = el.fileSearch.value || "";
        renderFileList();
    });

    el.selectAllCheck.addEventListener("change", function () {
        const eligible = getEligibleFiles();
        if (el.selectAllCheck.checked) {
            selectedFiles = new Set(eligible.map(function (f) { return f.absolutePath; }));
        } else {
            selectedFiles.clear();
        }
        renderFileList();
        renderCommitCard();
        requestDiffIfOpen();
    });

    el.fileList.addEventListener("change", function (event) {
        const target = event.target;
        if (!target || !target.getAttribute) return;
        const abs = target.getAttribute("data-abs");
        if (!abs) return;
        if (target.checked) selectedFiles.add(abs);
        else selectedFiles.delete(abs);
        renderFileList();
        renderCommitCard();
        requestDiffIfOpen();
    });

    el.modelSelect.addEventListener("change", function () {
        vscode.postMessage({ type: "setOllamaModel", model: el.modelSelect.value });
    });

    el.commitMessage.addEventListener("input", function () {
        dirtyDraft = true;
        el.draftHint.textContent = "Edited manually.";
    });

    el.btnGenerate.addEventListener("click", function () {
        const files = getSelectedEligiblePaths();
        if (files.length === 0) return;
        pendingAction = "generate";
        renderCommitCard();
        vscode.postMessage({ type: "generateCommitMessage", files: files });
    });

    el.btnCommitPush.addEventListener("click", function () {
        const files = getSelectedEligiblePaths();
        if (files.length === 0) return;
        pendingAction = "commit";
        renderCommitCard();
        vscode.postMessage({
            type: "commitAndPush",
            files: files,
            message: (el.commitMessage.value || "").trim()
        });
    });

    el.diffDetails.addEventListener("toggle", function () {
        requestDiffIfOpen();
    });

    el.diffFileSelect.addEventListener("change", function () {
        selectedDiffPath = el.diffFileSelect.value || "";
        renderDiff();
    });

    el.btnApproveAllReview.addEventListener("click", function () {
        vscode.postMessage({ type: "approveAllReview" });
    });

    el.validationList.addEventListener("click", function (event) {
        const target = event.target;
        if (!target || !target.getAttribute) return;
        const action = target.getAttribute("data-action");
        const rel = target.getAttribute("data-rel");
        if (!action || !rel) return;
        if (action === "approve") {
            const fp = target.getAttribute("data-fp") || "";
            vscode.postMessage({ type: "approveValidation", relativePath: rel, fingerprint: fp });
        } else if (action === "revoke") {
            vscode.postMessage({ type: "clearValidationApproval", relativePath: rel });
        }
    });

    window.addEventListener("message", function (event) {
        const msg = event.data;
        if (!msg || !msg.type) return;

        if (msg.type === "state") {
            state = msg.payload;
            renderAll();
            requestDiffIfOpen();
            return;
        }

        if (msg.type === "diff") {
            diffData = msg.payload;
            renderDiff();
            return;
        }

        if (msg.type === "commitDraft") {
            pendingAction = null;
            el.commitMessage.value = msg.payload.message || "";
            dirtyDraft = false;
            el.draftHint.textContent = msg.payload.usedFallback
                ? "Generated using local deterministic fallback (" + (msg.payload.model || "fallback") + ")."
                : "Generated locally by " + (msg.payload.model || "Ollama") + ".";
            if (state) renderCommitCard();
            return;
        }

        if (msg.type === "actionResult") {
            pendingAction = null;
            const errMsg = msg.payload.message || "";
            const isDupStaged = !msg.payload.ok && state && state.git && state.git.hasUnrelatedStaged && /staged/i.test(errMsg);
            const isDupValidation = !msg.payload.ok && state && state.validation &&
                (state.validation.rejectedCount > 0 || state.validation.unapprovedReviewCount > 0) &&
                /validation|review required/i.test(errMsg);
            const isDupLastErr = !msg.payload.ok && state && state.lastError &&
                shortText(state.lastError, 180) === shortText(errMsg, 180);
            if (!isDupStaged && !isDupValidation && !isDupLastErr) {
                showFeedback(msg.payload.ok ? "ok" : "err", errMsg);
            } else {
                showFeedback("info", "");
            }
            if (msg.payload.ok && msg.payload.action === "commitAndPush") {
                el.commitMessage.value = "";
                dirtyDraft = false;
                el.draftHint.textContent = "Ready to generate or write a commit message.";
            }
            if (state) renderCommitCard();
        }
    });

    vscode.postMessage({ type: "ready" });
})();` + `
    </script>
</body>
</html>`;
}
//# sourceMappingURL=dashboardHtml.js.map