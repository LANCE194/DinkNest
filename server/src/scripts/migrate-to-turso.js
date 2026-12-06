let Database;
let usingNodeSqlite = false;
try {
  Database = require('better-sqlite3');
} catch {
  usingNodeSqlite = true;
  ({ DatabaseSync: Database } = require('node:sqlite'));
}
const { createClient } = require('@libsql/client');
const env = require('../config/env');

const quote = value => `"${String(value).replace(/"/g, '""')}"`;

async function migrateToTurso() {
  if (!env.tursoDatabaseUrl || !env.tursoAuthToken) {
    throw new Error('Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN locally before running this migration.');
  }
  if (env.databaseFile === ':memory:') throw new Error('DATABASE_FILE must point to the existing SQLite database file.');

  const source = usingNodeSqlite
    ? new Database(env.databaseFile, { readOnly: true })
    : new Database(env.databaseFile, { readonly: true, fileMustExist: true });
  const target = createClient({ url: env.tursoDatabaseUrl, authToken: env.tursoAuthToken });
  try {
    const existing = await target.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    if (existing.rows.length) throw new Error('The Turso database is not empty. Import only into a new database to avoid overwriting data.');

    const violations = source.prepare('PRAGMA foreign_key_check').all();
    if (violations.length) throw new Error('The local SQLite database has foreign-key violations; fix those before migrating.');
    const objects = source.prepare(`SELECT type, name, sql FROM sqlite_master
      WHERE type IN ('table','index','trigger','view') AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
      ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'view' THEN 1 WHEN 'index' THEN 2 ELSE 3 END, name`).all();
    const tables = objects.filter(object => object.type === 'table');
    if (!tables.length) throw new Error('The local SQLite database has no application tables.');

    const statements = [{ sql: 'PRAGMA defer_foreign_keys=ON' }];
    for (const table of tables) statements.push({ sql: table.sql });
    const expectedCounts = new Map();
    for (const table of tables) {
      const columns = source.prepare(`PRAGMA table_info(${quote(table.name)})`).all().map(column => column.name);
      const rows = source.prepare(`SELECT * FROM ${quote(table.name)}`).all();
      expectedCounts.set(table.name, rows.length);
      if (!columns.length || !rows.length) continue;
      const insert = `INSERT INTO ${quote(table.name)} (${columns.map(quote).join(',')}) VALUES (${columns.map(() => '?').join(',')})`;
      for (const row of rows) {
        statements.push({ sql: insert, args: columns.map(column => row[column] === undefined ? null : row[column]) });
      }
    }
    for (const object of objects) if (object.type !== 'table') statements.push({ sql: object.sql });

    await target.batch(statements, 'write');
    for (const [table, expected] of expectedCounts) {
      const result = await target.execute(`SELECT COUNT(*) AS count FROM ${quote(table)}`);
      if (Number(result.rows[0].count) !== expected) {
        throw new Error(`The imported row count for ${table} did not match the local database.`);
      }
    }
    const remoteViolations = await target.execute('PRAGMA foreign_key_check');
    if (remoteViolations.rows.length) throw new Error('The imported Turso database has foreign-key violations.');
    console.log(`Migrated ${tables.length} tables from the local SQLite database to the empty Turso database.`);
  } finally {
    source.close();
    await target.close();
  }
}

if (require.main === module) {
  migrateToTurso().catch(error => {
    console.error(`Turso migration failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { migrateToTurso };
