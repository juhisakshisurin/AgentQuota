"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DbClient = void 0;
exports.getDb = getDb;
exports.createTestDb = createTestDb;
exports.closeDb = closeDb;
const node_sqlite_1 = require("node:sqlite");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const schema_1 = require("./schema");
class DbClient {
    raw;
    constructor(filename) {
        this.raw = new node_sqlite_1.DatabaseSync(filename);
    }
    exec(sql) {
        this.raw.exec(sql);
    }
    pragma(statement) {
        this.raw.exec(`PRAGMA ${statement};`);
    }
    prepare(sql) {
        const stmt = this.raw.prepare(sql);
        return {
            get: (...params) => stmt.get(...params),
            all: (...params) => stmt.all(...params),
            run: (...params) => stmt.run(...params),
        };
    }
    transaction(fn) {
        const runTx = (beginSql) => {
            this.raw.exec(beginSql);
            try {
                const result = fn();
                this.raw.exec('COMMIT');
                return result;
            }
            catch (err) {
                try {
                    this.raw.exec('ROLLBACK');
                }
                catch {
                    // ignore rollback error if already rolled back
                }
                throw err;
            }
        };
        const wrapper = (() => runTx('BEGIN'));
        wrapper.immediate = () => runTx('BEGIN IMMEDIATE');
        return wrapper;
    }
    close() {
        this.raw.close();
    }
}
exports.DbClient = DbClient;
let dbInstance = null;
function getDb(dbPath) {
    if (dbInstance && !dbPath) {
        return dbInstance;
    }
    const resolvedPath = dbPath ||
        process.env.AGENTQUOTA_DB_PATH ||
        path_1.default.join(__dirname, '..', '..', 'data', 'agentquota.db');
    if (resolvedPath !== ':memory:') {
        const dir = path_1.default.dirname(resolvedPath);
        if (!fs_1.default.existsSync(dir)) {
            fs_1.default.mkdirSync(dir, { recursive: true });
        }
    }
    const db = new DbClient(resolvedPath);
    (0, schema_1.runMigrations)(db);
    if (!dbPath) {
        dbInstance = db;
    }
    return db;
}
function createTestDb() {
    const db = new DbClient(':memory:');
    (0, schema_1.runMigrations)(db);
    return db;
}
function closeDb() {
    if (dbInstance) {
        dbInstance.close();
        dbInstance = null;
    }
}
