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
/** Drop & recreate the development database, then migrate and seed. */
const pg_1 = require("pg");
const config_1 = require("@church-connect/config");
const env_1 = require("./env");
const migrate_1 = require("./migrate");
async function main() {
    (0, env_1.loadEnv)();
    const config = (0, config_1.loadAppConfig)();
    const url = new URL(config.databaseOwnerUrl);
    const dbName = url.pathname.replace(/^\//, '') || 'church_connect';
    const admin = new pg_1.Pool({
        connectionString: `${url.protocol}//${url.username}:${url.password}@${url.host}/postgres`,
        max: 1,
    });
    // Terminate any lingering connections so DROP DATABASE cannot be blocked.
    await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`, [dbName]);
    await admin.query(`DROP DATABASE IF EXISTS ${JSON.stringify(dbName)}`);
    await admin.query(`CREATE DATABASE ${JSON.stringify(dbName)}`);
    await admin.end();
    console.log(`Database "${dbName}" recreated.`);
    await (0, migrate_1.applyMigrations)(config.databaseOwnerUrl, config.DATABASE_URL);
    const { runSeed } = await Promise.resolve().then(() => __importStar(require('./seed')));
    const { createPool, createDb } = await Promise.resolve().then(() => __importStar(require('../src/client')));
    const pool = createPool(config.databaseOwnerUrl, 1);
    try {
        await runSeed(createDb(pool));
        console.log('Seed complete.');
    }
    finally {
        await pool.end();
    }
}
main().catch((err) => {
    console.error('Reset failed:', err.message);
    process.exit(1);
});
