"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.REPO_ROOT = exports.PACKAGE_ROOT = void 0;
exports.loadEnv = loadEnv;
/**
 * Minimal environment bootstrap for database scripts.
 *
 * Loads `<repo>/.env` when present (never overriding real environment
 * variables) and applies development defaults so `pnpm db:*` works out of
 * the box with the embedded PostgreSQL started by `pnpm db:up`.
 */
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
/**
 * N1 (re-audit): scripts run from TWO layouts — the TypeScript source
 * (…/packages/database/scripts) and the compiled image layout
 * (…/packages/database/dist-scripts/scripts). Fixed `..` counts only worked
 * for the source, so in the container the migrate step could not find
 * drizzle/ and policies/. Resolve by walking up to the directory that
 * actually contains the marker.
 */
function findUp(start, marker) {
    let dir = node_path_1.default.resolve(start);
    for (let i = 0; i < 8; i += 1) {
        if (node_fs_1.default.existsSync(node_path_1.default.join(dir, marker)))
            return dir;
        const parent = node_path_1.default.dirname(dir);
        if (parent === dir)
            break;
        dir = parent;
    }
    throw new Error(`Could not locate '${marker}' above ${start} — run scripts from the repository or the shipped image layout.`);
}
exports.PACKAGE_ROOT = findUp(__dirname, 'drizzle');
exports.REPO_ROOT = findUp(exports.PACKAGE_ROOT, 'pnpm-workspace.yaml');
function loadEnv(options = {}) {
    const envPath = node_path_1.default.join(exports.REPO_ROOT, '.env');
    if (node_fs_1.default.existsSync(envPath)) {
        for (const line of node_fs_1.default.readFileSync(envPath, 'utf8').split('\n')) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#'))
                continue;
            const eq = trimmed.indexOf('=');
            if (eq === -1)
                continue;
            const key = trimmed.slice(0, eq).trim();
            const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
            if (!(key in process.env))
                process.env[key] = value;
        }
    }
    if (options.developmentDefaults === false)
        return;
    // Development defaults (embedded PostgreSQL via `pnpm db:up`).
    process.env.NODE_ENV ??= 'development';
    process.env.DATABASE_URL ??= 'postgres://church_app:church_app@127.0.0.1:5160/church_connect';
    process.env.DATABASE_OWNER_URL ??=
        'postgres://postgres:postgres@127.0.0.1:5160/church_connect';
    process.env.ENCRYPTION_KEY ??= (0, node_crypto_1.createHash)('sha256').update('church-connect-development-encryption-key').digest('hex');
    process.env.JWT_SECRET ??= 'dev-secret-dev-secret-dev-secret-32';
    process.env.DEMO_MODE ??= 'true';
    process.env.STORAGE_DIR ??= node_path_1.default.join(exports.REPO_ROOT, '.data', 'storage');
}
