"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/** Stop the embedded PostgreSQL server (development). */
const node_child_process_1 = require("node:child_process");
const node_path_1 = __importDefault(require("node:path"));
const node_util_1 = require("node:util");
const env_1 = require("./env");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const DATA_DIR = node_path_1.default.join(env_1.REPO_ROOT, '.data', 'pg');
async function main() {
    (0, env_1.loadEnv)();
    const entry = require.resolve('@embedded-postgres/linux-x64');
    const pkgRoot = node_path_1.default.dirname(node_path_1.default.dirname(entry));
    const bin = node_path_1.default.join(pkgRoot, 'native', 'bin', 'pg_ctl');
    await execFileAsync(bin, ['-D', DATA_DIR, '-m', 'fast', 'stop'], { cwd: env_1.REPO_ROOT });
    console.log('PostgreSQL stopped.');
}
main().catch((err) => {
    console.error('db:down failed:', err.message);
    process.exit(1);
});
