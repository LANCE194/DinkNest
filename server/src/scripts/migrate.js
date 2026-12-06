// Creates / updates the SQLite database. Safe to run on every start.
const fs = require('fs'); const path = require('path');
const { exec, db, expand, query, driver } = require('../config/db');
const dir = path.join(__dirname, '../../../database');
function applied(database, name) {
  return !!database.prepare('SELECT 1 FROM _migrations WHERE name=?').get(name);
}
function markApplied(database, name) {
  database.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString());
}
function runMigration(database, file) {
  const migrationPath = path.join(dir, 'migrations', file);
  if (file.endsWith('.js')) require(migrationPath).up(database);
  else database.exec(expand(fs.readFileSync(migrationPath, 'utf8')));
  markApplied(database, file);
}
/** Turso: same schema, migrations and base data, through the remote client. Safe to run on every start. */
async function migrateRemote() {
  await exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT)');
  const mig = path.join(dir, 'migrations');
  const files = fs.existsSync(mig) ? fs.readdirSync(mig).filter(x => /^\d+_.+\.(?:js|sql)$/.test(x)).sort() : [];
  const done = async name => (await query('SELECT 1 FROM _migrations WHERE name=$1', [name])).rows.length > 0;
  const mark = name => query('INSERT INTO _migrations (name, applied_at) VALUES ($1, $2)', [name, new Date().toISOString()]);
  const usersTable = (await query(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'`)).rows.length > 0;
  const usersHaveClub = usersTable && (await query(`SELECT 1 FROM pragma_table_info('users') WHERE name='club_id'`)).rows.length > 0;
  // JS migrations upgrade very old local databases. A Turso database is created from the current schema (or copied with
  // npm run migrate:turso), so they have nothing to do there; an old, un-upgraded copy is refused with clear steps.
  if (usersTable && !usersHaveClub) throw new Error('This Turso database uses an old DinkNest layout. Upgrade it locally (npm start once), then copy it with npm run migrate:turso.');
  await exec(fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8'));
  for (const file of files) {
    if (await done(file)) continue;
    if (file.endsWith('.sql')) await exec(fs.readFileSync(path.join(mig, file), 'utf8'));
    await mark(file); console.log('applied migration', file);
  }
  await exec(fs.readFileSync(path.join(dir, 'seeds/001_base.sql'), 'utf8'));
}
function migrate(database = db) {
  if (driver === 'turso' && database === db) return migrateRemote();
  database.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT)');
  const mig = path.join(dir, 'migrations');
  const files = fs.existsSync(mig) ? fs.readdirSync(mig).filter(x => /^\d+_.+\.(?:js|sql)$/.test(x)).sort() : [];
  for (const file of files) {
    if (file.endsWith('.js') && require(path.join(mig, file)).beforeSchema && !applied(database, file)) {
      runMigration(database, file);
      console.log('applied migration', file);
    }
  }
  const schema = fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8');
  if (database === db) exec(schema);
  else database.exec(expand(schema));
  for (const file of files) {
    if (applied(database, file)) continue;
    runMigration(database, file);
    console.log('applied migration', file);
  }
  const seeds = fs.readFileSync(path.join(dir, 'seeds/001_base.sql'), 'utf8');
  if (database === db) exec(seeds);
  else database.exec(expand(seeds));
}
module.exports = { migrate };
if (require.main === module) { Promise.resolve(migrate()).then(() => console.log('Database ready (schema + base data).'), error => { console.error(error); process.exit(1); }); }
