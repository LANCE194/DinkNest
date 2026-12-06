const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const env = require('../../config/env');
const { db, query, tx, withExclusiveConnection } = require('../../config/db');
const { audit } = require('./audit');
const { HttpError } = require('../utils');
const fileStorage = require('../fileStorage');

const FORMAT = 'dinknest-backup';
const VERSION = 1;
const MAX_COMPRESSED_BYTES = 512 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 1024 * 1024 * 1024;
const EXCLUDED_CLUB_TABLES = new Set(['sessions', 'otp_codes', 'audit_logs']);
const quote = value => `"${String(value).replace(/"/g, '""')}"`;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
function requireRole(req, role) {
  if (!req.user || req.user.role !== role) throw new HttpError(403, 'You do not have permission to use this backup operation.', 'FORBIDDEN');
}
const backupDir = () => {
  const dir = path.join(env.storageDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

function archiveName(kind) {
  const id = crypto.randomUUID();
  return kind === 'full'
    ? `dinknest-full-${stamp()}-${id}.dnbackup.gz`
    : `dinknest-club-${stamp()}-${id}.dnclub.gz`;
}

function writeArchive(name, buffer) {
  if (env.remoteData) return fileStorage.put(`backups/${name}`, buffer, 'application/gzip').then(() => `backups/${name}`);
  const target = path.join(backupDir(), name);
  const temporary = `${target}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(temporary, buffer, { flag: 'wx' });
  fs.renameSync(temporary, target);
  return target;
}

function makeArchive(payload) {
  return zlib.gzipSync(Buffer.from(JSON.stringify(payload)), { level: 6 });
}

async function remoteSchemaSignature(client = { query }) {
  const { rows } = await client.query(`SELECT type, name, tbl_name, sql FROM sqlite_master
    WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND tbl_name <> '_stored_files' ORDER BY type, name`); // uploaded files are packed separately
  return rows.map(row => [row.type, row.name, row.tbl_name, row.sql]);
}

async function remoteTableNames(client = { query }) {
  return (await remoteSchemaSignature(client)).filter(row => row[0] === 'table').map(row => row[1]).sort();
}

async function remoteClubTables(client = { query }) {
  const tables = await remoteTableNames(client);
  const output = [];
  for (const table of tables) {
    if (EXCLUDED_CLUB_TABLES.has(table)) continue;
    const { rows } = await client.query(`PRAGMA table_info(${quote(table)})`);
    if (rows.some(column => column.name === 'club_id')) output.push(table);
  }
  return output.sort();
}

function isStoredPath(value) {
  return typeof value === 'string' &&
    /^(?:(?:proofs|qr|profiles|courts|events|media)\/[0-9a-f-]{36}\.(?:jpg|png)|chat-backups\/[0-9a-f-]{36}\.dnclub\.gz)$/i.test(value);
}

async function encodeRemoteFiles(paths) {
  const files = [];
  for (const relative of paths) {
    const content = await fileStorage.readBuffer(relative);
    files.push({ path: relative, sha256: hash(content), content: content.toString('base64') });
  }
  return files;
}

async function installRemoteFiles(files) {
  const originals = new Map();
  const installed = [];
  const contentType = relative => relative.endsWith('.jpg') ? 'image/jpeg' :
    relative.endsWith('.png') ? 'image/png' : 'application/gzip';
  const rollback = async () => {
    for (const relative of [...installed].reverse()) {
      const original = originals.get(relative);
      if (original) await fileStorage.put(relative, original, contentType(relative));
      else await fileStorage.remove(relative);
    }
  };
  try {
    for (const file of files) {
      try {
        originals.set(file.path, await fileStorage.readBuffer(file.path));
      } catch (error) {
        if (error.status !== 404) throw error;
        originals.set(file.path, null);
      }
      await fileStorage.put(file.path, file._buffer, contentType(file.path));
      installed.push(file.path);
    }
  } catch (error) {
    await rollback();
    throw error;
  }
  return { rollback, commit() {} };
}

function decodeArchive(buffer, kind) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_COMPRESSED_BYTES) {
    throw new HttpError(413, 'The backup file is empty or too large.', 'INVALID_BACKUP');
  }
  let payload;
  try {
    payload = JSON.parse(zlib.gunzipSync(buffer, { maxOutputLength: MAX_EXPANDED_BYTES }).toString('utf8'));
  } catch {
    throw new HttpError(422, 'This backup file is damaged or is not a DinkNest backup.', 'INVALID_BACKUP');
  }
  if (!payload || payload.format !== FORMAT || payload.version !== VERSION || payload.kind !== kind ||
      typeof payload.packageId !== 'string' || !/^[0-9a-f-]{36}$/i.test(payload.packageId)) {
    throw new HttpError(422, 'This backup is not a supported DinkNest backup.', 'INVALID_BACKUP');
  }
  return payload;
}

function safeStoragePath(relative) {
  if (typeof relative !== 'string' || relative.length > 240 || relative.includes('\\') ||
      relative.startsWith('/') || relative.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new HttpError(422, 'The backup contains an invalid storage path.', 'INVALID_BACKUP');
  }
  if (!/^(?:(?:proofs|qr|profiles|courts|events|media)\/[0-9a-f-]{36}\.(?:jpg|png)|chat-backups\/[0-9a-f-]{36}\.dnclub\.gz)$/i.test(relative)) {
    throw new HttpError(422, 'The backup contains an unsupported storage file.', 'INVALID_BACKUP');
  }
  const full = path.resolve(env.storageDir, ...relative.split('/'));
  const root = path.resolve(env.storageDir) + path.sep;
  if (!full.startsWith(root)) throw new HttpError(422, 'The backup contains an invalid storage path.', 'INVALID_BACKUP');
  return full;
}

function validateFiles(files) {
  if (!Array.isArray(files) || files.length > 20000) throw new HttpError(422, 'The backup file list is invalid.', 'INVALID_BACKUP');
  const seen = new Set();
  let total = 0;
  for (const file of files) {
    const fullPath = safeStoragePath(file && file.path);
    if (seen.has(file.path) || typeof file.content !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256 || '')) {
      throw new HttpError(422, 'The backup contains an invalid or repeated file.', 'INVALID_BACKUP');
    }
    const content = Buffer.from(file.content, 'base64');
    if (!content.length || content.toString('base64') !== file.content || hash(content) !== file.sha256) {
      throw new HttpError(422, 'A backup file failed its integrity check.', 'INVALID_BACKUP');
    }
    seen.add(file.path);
    total += content.length;
    if (total > MAX_EXPANDED_BYTES) throw new HttpError(413, 'The backup contains too much file data.', 'INVALID_BACKUP');
    file._buffer = content;
    file._fullPath = fullPath;
  }
  return files;
}

async function validateRemoteSnapshot(snapshot, client, schema) {
  if (!snapshot || snapshot.format !== 'dinknest-turso-tables' || snapshot.version !== 1 ||
      !Array.isArray(snapshot.schema) || !snapshot.tables || typeof snapshot.tables !== 'object' ||
      Array.isArray(snapshot.tables) || !Array.isArray(snapshot.sequences)) {
    throw new HttpError(422, 'This full backup does not contain a supported Turso database snapshot.', 'INVALID_BACKUP');
  }
  const omit = new Set(['backup_imports', 'chat_attachments', 'chat_attachments_message_idx']);
  const trustedSchema = schema.filter(row => !omit.has(row[1]));
  const backupSchema = snapshot.schema.filter(row => !omit.has(row[1]));
  if (JSON.stringify(backupSchema) !== JSON.stringify(trustedSchema)) {
    throw new HttpError(422, 'The database schema is not compatible with this DinkNest installation.', 'INCOMPATIBLE_BACKUP');
  }
  const tables = schema.filter(row => row[0] === 'table').map(row => row[1]).sort();
  const backupTables = Object.keys(snapshot.tables).sort();
  const compatibleTables = tables.filter(table => !omit.has(table));
  if (JSON.stringify(backupTables.filter(table => !omit.has(table))) !== JSON.stringify(compatibleTables)) {
    throw new HttpError(422, 'The database tables in this backup are incomplete or unsupported.', 'INVALID_BACKUP');
  }
  for (const table of backupTables) {
    const { rows: columnRows } = await client.query(`PRAGMA table_info(${quote(table)})`);
    const columns = columnRows.map(column => column.name);
    if (!Array.isArray(snapshot.tables[table]) || snapshot.tables[table].some(row =>
      !row || typeof row !== 'object' || Array.isArray(row) ||
      Object.keys(row).length !== columns.length || columns.some(column => !Object.prototype.hasOwnProperty.call(row, column)))) {
      throw new HttpError(422, `The ${table} table data in this backup is invalid.`, 'INVALID_BACKUP');
    }
  }
  if (!snapshot.tables.users || !snapshot.tables.users.some(user => user.role === 'super_admin' && user.status === 'active')) {
    throw new HttpError(422, 'The restored database must contain an active Super Admin.', 'INVALID_BACKUP');
  }
  for (const sequence of snapshot.sequences) {
    if (!sequence || typeof sequence.name !== 'string' || !tables.includes(sequence.name) ||
        !Number.isSafeInteger(sequence.seq) || sequence.seq < 0) {
      throw new HttpError(422, 'The database sequence data in this backup is invalid.', 'INVALID_BACKUP');
    }
  }
}

async function readRemoteSnapshot(client) {
  const schema = await remoteSchemaSignature(client);
  const tables = {};
  for (const table of schema.filter(row => row[0] === 'table').map(row => row[1]).sort()) {
    tables[table] = (await client.query(`SELECT * FROM ${quote(table)}`)).rows;
  }
  let sequences = [];
  try {
    sequences = (await client.query('SELECT name, seq FROM sqlite_sequence')).rows;
  } catch (error) {
    if (!/no such table|does not exist/i.test(error.message)) throw error;
  }
  return { format: 'dinknest-turso-tables', version: 1, schema, tables, sequences };
}

async function remoteReferencedFiles(tables) {
  const referenced = new Set();
  for (const rows of Object.values(tables)) {
    for (const row of rows) {
      for (const value of Object.values(row)) {
        if (isStoredPath(value)) referenced.add(value);
      }
    }
  }
  const available = new Set((await fileStorage.list()).map(file => file.pathname));
  return [...referenced].filter(relative => available.has(relative));
}

async function createRemoteClubArchive(req) {
  const clubId = req.user && req.user.clubId;
  if (!clubId) throw new HttpError(403, 'An Admin club is required to export this backup.', 'CLUB_REQUIRED');
  const snapshot = await tx(async client => {
    const club = (await client.query('SELECT id, name FROM clubs WHERE id=$1', [clubId])).rows[0];
    if (!club) throw new HttpError(404, 'The Admin club could not be found.', 'CLUB_NOT_FOUND');
    const tables = {};
    for (const table of await remoteClubTables(client)) {
      tables[table] = (await client.query(`SELECT * FROM ${quote(table)} WHERE club_id=$1`, [clubId])).rows;
    }
    return { club, tables };
  });
  const files = await encodeRemoteFiles(await remoteReferencedFiles(snapshot.tables));
  const payload = {
    format: FORMAT, version: VERSION, kind: 'club', packageId: crypto.randomUUID(),
    createdAt: new Date().toISOString(), club: snapshot.club, tables: snapshot.tables, files,
  };
  const buffer = makeArchive(payload);
  if (buffer.length > MAX_COMPRESSED_BYTES) throw new HttpError(413, 'The club backup is too large to export.', 'BACKUP_TOO_LARGE');
  return { name: archiveName('club'), buffer, clubId, clubName: snapshot.club.name, files: files.length };
}

async function createRemoteFullArchive() {
  const snapshot = await tx(readRemoteSnapshot);
  const files = await encodeRemoteFiles((await fileStorage.list())
    .map(file => file.pathname)
    .filter(isStoredPath));
  const databaseBytes = Buffer.from(JSON.stringify(snapshot));
  const payload = {
    format: FORMAT, version: VERSION, kind: 'full', packageId: crypto.randomUUID(),
    createdAt: new Date().toISOString(), database: databaseBytes.toString('base64'),
    databaseSha256: hash(databaseBytes), files,
  };
  const buffer = makeArchive(payload);
  if (buffer.length > MAX_COMPRESSED_BYTES) throw new HttpError(413, 'The full backup is too large to create.', 'BACKUP_TOO_LARGE');
  const name = archiveName('full');
  await writeArchive(name, buffer);
  return { name, bytes: buffer.length };
}

function tableNames(database) {
  return database.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map(row => row.name);
}

function tableColumns(database, table) {
  return database.prepare(`PRAGMA table_info(${quote(table)})`).all();
}

function hasColumn(database, table, column) {
  return tableColumns(database, table).some(item => item.name === column);
}

function storageFiles(relativeRoot = '') {
  const root = path.resolve(env.storageDir);
  const output = [];
  function walk(dir, relative) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!relative && entry.name === 'backups') continue;
      if (entry.name.startsWith('.restore-')) continue;
      const currentRelative = relative ? `${relative}/${entry.name}` : entry.name;
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(absolute, currentRelative);
      else if (entry.isFile()) output.push({ path: currentRelative, absolute });
    }
  }
  walk(path.join(root, relativeRoot), relativeRoot);
  return output;
}

function encodeFiles(paths) {
  return paths.map(({ path: relative, absolute }) => {
    const content = fs.readFileSync(absolute);
    return { path: relative, sha256: hash(content), content: content.toString('base64') };
  });
}

function installFiles(files) {
  fs.mkdirSync(env.storageDir, { recursive: true });
  const stage = fs.mkdtempSync(path.join(env.storageDir, '.restore-'));
  const originals = new Map();
  const installed = [];
  try {
    for (const file of files) {
      const stagedPath = path.join(stage, 'new', ...file.path.split('/'));
      fs.mkdirSync(path.dirname(stagedPath), { recursive: true });
      fs.writeFileSync(stagedPath, file._buffer, { flag: 'wx' });
      const destination = file._fullPath;
      if (fs.existsSync(destination)) {
        const oldPath = path.join(stage, 'old', ...file.path.split('/'));
        fs.mkdirSync(path.dirname(oldPath), { recursive: true });
        fs.copyFileSync(destination, oldPath);
        originals.set(destination, oldPath);
      } else {
        originals.set(destination, null);
      }
    }
    for (const file of files) {
      const destination = file._fullPath;
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(path.join(stage, 'new', ...file.path.split('/')), destination);
      installed.push(destination);
    }
  } catch (error) {
    for (const destination of installed.reverse()) {
      const original = originals.get(destination);
      if (original) fs.copyFileSync(original, destination);
      else if (fs.existsSync(destination)) fs.unlinkSync(destination);
    }
    fs.rmSync(stage, { recursive: true, force: true });
    throw error;
  }
  return {
    rollback() {
      for (const destination of installed.reverse()) {
        const original = originals.get(destination);
        if (original) fs.copyFileSync(original, destination);
        else if (fs.existsSync(destination)) fs.unlinkSync(destination);
      }
      fs.rmSync(stage, { recursive: true, force: true });
    },
    commit() { fs.rmSync(stage, { recursive: true, force: true }); },
  };
}

function clubTables(database) {
  return tableNames(database)
    .filter(table => !EXCLUDED_CLUB_TABLES.has(table) && hasColumn(database, table, 'club_id'))
    .sort();
}

async function makeClubArchive(req) {
  requireRole(req, 'admin');
  if (env.remoteData) return createRemoteClubArchive(req);
  const clubId = req.user && req.user.clubId;
  if (!clubId) throw new HttpError(403, 'An Admin club is required to export this backup.', 'CLUB_REQUIRED');
  return withExclusiveConnection(async database => {
    const club = database.prepare('SELECT id, name FROM clubs WHERE id=?').get(clubId);
    if (!club) throw new HttpError(404, 'The Admin club could not be found.', 'CLUB_NOT_FOUND');
    const tables = {};
    for (const table of clubTables(database)) {
      tables[table] = database.prepare(`SELECT * FROM ${quote(table)} WHERE club_id=?`).all(clubId);
    }
    const filePaths = new Set();
    for (const rows of Object.values(tables)) {
      for (const row of rows) {
        for (const value of Object.values(row)) {
          if (typeof value === 'string' && /^(?:proofs|qr|profiles|courts|events|media)\/[0-9a-f-]{36}\.(?:jpg|png)$/i.test(value)) {
            const fullPath = safeStoragePath(value);
            if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) filePaths.add(value);
          }
        }
      }
    }
    const files = encodeFiles([...filePaths].map(relative => ({ path: relative, absolute: safeStoragePath(relative) })));
    const payload = {
      format: FORMAT, version: VERSION, kind: 'club', packageId: crypto.randomUUID(),
      createdAt: new Date().toISOString(), club: { id: club.id, name: club.name }, tables, files,
    };
    const buffer = makeArchive(payload);
    if (buffer.length > MAX_COMPRESSED_BYTES) throw new HttpError(413, 'The club backup is too large to export.', 'BACKUP_TOO_LARGE');
    return { name: archiveName('club'), buffer, clubId, clubName: club.name, files: files.length };
  });
}

async function createClub(req) {
  const archive = await makeClubArchive(req);
  await writeArchive(archive.name, archive.buffer);
  await audit(req, 'backup.club_export', 'backup', archive.name, { club_id: archive.clubId });
  return { name: archive.name, bytes: archive.buffer.length, clubId: archive.clubId, clubName: archive.clubName };
}

async function createFull(req) {
  requireRole(req, 'super_admin');
  if (env.remoteData) {
    const result = await createRemoteFullArchive();
    await audit(req, 'backup.full_export', 'backup', result.name);
    return result;
  }
  if (env.databaseFile === ':memory:') throw new HttpError(409, 'A memory database cannot be backed up.');
  const result = await withExclusiveConnection(async database => {
    const temporaryDb = path.join(backupDir(), `.snapshot-${crypto.randomUUID()}.db`);
    try {
      database.exec(`VACUUM INTO '${temporaryDb.replace(/'/g, "''")}'`);
      const databaseBytes = fs.readFileSync(temporaryDb);
      const payload = {
        format: FORMAT, version: VERSION, kind: 'full', packageId: crypto.randomUUID(),
        createdAt: new Date().toISOString(), database: databaseBytes.toString('base64'),
        databaseSha256: hash(databaseBytes), files: encodeFiles(storageFiles()),
      };
      const buffer = makeArchive(payload);
      if (buffer.length > MAX_COMPRESSED_BYTES) throw new HttpError(413, 'The full backup is too large to create.', 'BACKUP_TOO_LARGE');
      const name = archiveName('full');
      writeArchive(name, buffer);
      return { name, bytes: buffer.length };
    } finally {
      if (fs.existsSync(temporaryDb)) fs.unlinkSync(temporaryDb);
    }
  });
  await audit(req, 'backup.full_export', 'backup', result.name);
  return result;
}

function validateArchiveName(name) {
  if (typeof name !== 'string' || !/^dinknest-(?:full-[\w-]+\.dnbackup\.gz|club-[\w-]+\.dnclub\.gz|[\w-]+\.db)$/.test(name)) {
    throw new HttpError(404, 'Backup not found.');
  }
  return name;
}

function archivePath(name) {
  validateArchiveName(name);
  if (env.remoteData) return `backups/${name}`;
  const file = path.join(backupDir(), name);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, 'Backup not found.');
  return file;
}

async function sendArchive(res, name) {
  const file = archivePath(name);
  if (env.remoteData) return fileStorage.send(res, file, { downloadName: name });
  return new Promise((resolve, reject) => {
    res.download(file, name, error => error ? reject(error) : resolve());
  });
}

async function listFull() {
  if (env.remoteData) {
    return (await fileStorage.list('backups/'))
      .map(file => {
        const name = file.pathname.slice('backups/'.length);
        return { name, bytes: file.size, created_at: file.uploadedAt };
      })
      .filter(file => /^dinknest-full-[\w-]+\.dnbackup\.gz$/.test(file.name) || /^dinknest-[\w-]+\.db$/.test(file.name))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }
  return fs.readdirSync(backupDir())
    .filter(name => /^dinknest-full-[\w-]+\.dnbackup\.gz$/.test(name) || /^dinknest-[\w-]+\.db$/.test(name))
    .map(name => {
      const stat = fs.statSync(path.join(backupDir(), name));
      return { name, bytes: stat.size, created_at: stat.mtime };
    })
    .sort((a, b) => b.created_at - a.created_at);
}

async function cleanupTemporaryUploads() {
  if (!env.remoteData) return 0;
  const expireBefore = Date.now() - 24 * 60 * 60 * 1000;
  const uploads = (await fileStorage.list('backups/imports/'))
    .filter(file => new Date(file.uploadedAt).getTime() < expireBefore);
  for (const upload of uploads) await fileStorage.remove(upload.pathname);
  return uploads.length;
}

function validateClubPayload(payload) {
  if (!payload.club || typeof payload.club.id !== 'string' || !payload.tables || typeof payload.tables !== 'object' || Array.isArray(payload.tables)) {
    throw new HttpError(422, 'This club backup is missing required data.', 'INVALID_BACKUP');
  }
  validateFiles(payload.files);
}

async function importRemoteClub(req, payload) {
  const files = payload.files;
  const installed = await installRemoteFiles(files);
  let result;
  try {
    result = await tx(async client => {
      const club = (await client.query('SELECT id FROM clubs WHERE id=$1', [payload.club.id])).rows[0];
      if (!club) throw new HttpError(404, 'This backup belongs to a club that does not exist in this system.', 'CLUB_NOT_FOUND');
      if ((await client.query('SELECT 1 FROM backup_imports WHERE package_id=$1', [payload.packageId])).rows.length) {
        throw new HttpError(409, 'This club backup has already been imported.', 'BACKUP_ALREADY_IMPORTED');
      }
      const allowedTables = new Set(await remoteClubTables(client));
      const tables = Object.keys(payload.tables);
      if (!tables.length || tables.some(table => !allowedTables.has(table))) {
        throw new HttpError(422, 'The backup contains tables that are not supported for club restore.', 'INVALID_BACKUP');
      }
      const tableInfo = new Map();
      for (const table of tables) {
        const columns = (await client.query(`PRAGMA table_info(${quote(table)})`)).rows;
        const names = columns.map(column => column.name);
        const primary = columns.filter(column => column.pk).sort((a, b) => a.pk - b.pk).map(column => column.name);
        if (!primary.length || !Array.isArray(payload.tables[table])) {
          throw new HttpError(422, 'The backup table data is invalid.', 'INVALID_BACKUP');
        }
        tableInfo.set(table, { names, primary });
        for (const row of payload.tables[table]) {
          if (!row || typeof row !== 'object' || Array.isArray(row) ||
              Object.keys(row).length !== names.length || names.some(name => !Object.prototype.hasOwnProperty.call(row, name)) ||
              row.club_id !== payload.club.id || (table === 'users' && row.role === 'super_admin')) {
            throw new HttpError(422, 'The backup contains invalid or cross-club records.', 'INVALID_BACKUP');
          }
          const where = primary.map((name, index) => `${quote(name)}=$${index + 1}`).join(' AND ');
          const existing = (await client.query(`SELECT club_id FROM ${quote(table)} WHERE ${where}`, primary.map(name => row[name]))).rows[0];
          if (existing && existing.club_id !== payload.club.id) {
            throw new HttpError(409, 'A record in this backup conflicts with another club.', 'BACKUP_CONFLICT');
          }
        }
      }
      await client.query('PRAGMA defer_foreign_keys=ON');
      let records = 0;
      for (const table of tables) {
        const { names, primary } = tableInfo.get(table);
        const nonPrimary = names.filter(name => !primary.includes(name));
        const where = primary.map((name, index) => `${quote(name)}=$${index + 1}`).join(' AND ');
        const fields = names.map(quote).join(', ');
        const placeholders = names.map((_, index) => `$${index + 1}`).join(', ');
        for (const row of payload.tables[table]) {
          const existing = (await client.query(`SELECT club_id FROM ${quote(table)} WHERE ${where}`, primary.map(name => row[name]))).rows[0];
          if (existing) {
            if (nonPrimary.length) {
              const set = nonPrimary.map((name, index) => `${quote(name)}=$${index + 1}`).join(', ');
              const args = [...nonPrimary.map(name => row[name] === undefined ? null : row[name]), ...primary.map(name => row[name])];
              const updateWhere = primary.map((name, index) => `${quote(name)}=$${nonPrimary.length + index + 1}`).join(' AND ');
              await client.query(`UPDATE ${quote(table)} SET ${set} WHERE ${updateWhere}`, args);
            }
          } else {
            await client.query(`INSERT INTO ${quote(table)} (${fields}) VALUES (${placeholders})`, names.map(name => row[name] === undefined ? null : row[name]));
          }
          records += 1;
        }
      }
      if ((await client.query('PRAGMA foreign_key_check')).rows.length) {
        throw new HttpError(422, 'The club backup has unresolved record references.', 'BACKUP_FOREIGN_KEY');
      }
      await client.query('INSERT INTO backup_imports (package_id, club_id, imported_by) VALUES ($1, $2, $3)', [payload.packageId, payload.club.id, req.user.id]);
      return { clubId: payload.club.id, clubName: payload.club.name, records, files: files.length };
    });
  } catch (error) {
    await installed.rollback();
    throw error;
  }
  installed.commit();
  await audit(req, 'backup.club_import', 'club', result.clubId, { package_id: payload.packageId, records: result.records });
  return result;
}

async function importClub(req, buffer) {
  requireRole(req, 'super_admin');
  const payload = decodeArchive(buffer, 'club');
  validateClubPayload(payload);
  if (env.remoteData) return importRemoteClub(req, payload);
  const importedFiles = payload.files;
  let installed;
  let result;
  try {
    result = await withExclusiveConnection(async database => {
      const club = database.prepare('SELECT id FROM clubs WHERE id=?').get(payload.club.id);
      if (!club) throw new HttpError(404, 'This backup belongs to a club that does not exist in this system.', 'CLUB_NOT_FOUND');
      if (database.prepare('SELECT 1 FROM backup_imports WHERE package_id=?').get(payload.packageId)) {
        throw new HttpError(409, 'This club backup has already been imported.', 'BACKUP_ALREADY_IMPORTED');
      }
      const allowedTables = new Set(clubTables(database));
      const tables = Object.keys(payload.tables);
      if (!tables.length || tables.some(table => !allowedTables.has(table))) {
        throw new HttpError(422, 'The backup contains tables that are not supported for club restore.', 'INVALID_BACKUP');
      }
      for (const table of tables) {
        const columns = tableColumns(database, table);
        const names = columns.map(column => column.name);
        const primary = columns.filter(column => column.pk).sort((a, b) => a.pk - b.pk).map(column => column.name);
        if (!primary.length || !Array.isArray(payload.tables[table])) throw new HttpError(422, 'The backup table data is invalid.', 'INVALID_BACKUP');
        const findExisting = `SELECT club_id FROM ${quote(table)} WHERE ${primary.map(name => `${quote(name)}=?`).join(' AND ')}`;
        for (const row of payload.tables[table]) {
          if (!row || typeof row !== 'object' || Array.isArray(row) ||
              Object.keys(row).length !== names.length || names.some(name => !Object.prototype.hasOwnProperty.call(row, name)) ||
              row.club_id !== payload.club.id || (table === 'users' && row.role === 'super_admin')) {
            throw new HttpError(422, 'The backup contains invalid or cross-club records.', 'INVALID_BACKUP');
          }
          const existing = database.prepare(findExisting).get(...primary.map(name => row[name]));
          if (existing && existing.club_id !== payload.club.id) {
            throw new HttpError(409, 'A record in this backup conflicts with another club.', 'BACKUP_CONFLICT');
          }
        }
      }
      installed = installFiles(importedFiles);
      try {
        database.exec('BEGIN IMMEDIATE');
        database.exec('PRAGMA defer_foreign_keys=ON');
        let records = 0;
        for (const table of tables) {
          const columns = tableColumns(database, table);
          const names = columns.map(column => column.name);
          const primary = columns.filter(column => column.pk).sort((a, b) => a.pk - b.pk).map(column => column.name);
          const fields = names.map(quote).join(', ');
          const values = names.map(() => '?').join(', ');
          const nonPrimary = names.filter(name => !primary.includes(name));
          const findExisting = `SELECT club_id FROM ${quote(table)} WHERE ${primary.map(name => `${quote(name)}=?`).join(' AND ')}`;
          const update = nonPrimary.length
            ? database.prepare(`UPDATE ${quote(table)} SET ${nonPrimary.map(name => `${quote(name)}=?`).join(', ')} WHERE ${primary.map(name => `${quote(name)}=?`).join(' AND ')}`)
            : null;
          const insert = database.prepare(`INSERT INTO ${quote(table)} (${fields}) VALUES (${values})`);
          const find = database.prepare(findExisting);
          for (const row of payload.tables[table]) {
            if (find.get(...primary.map(name => row[name]))) {
              if (update) update.run(...nonPrimary.map(name => row[name] === undefined ? null : row[name]), ...primary.map(name => row[name]));
            } else {
              insert.run(...names.map(name => row[name] === undefined ? null : row[name]));
            }
            records += 1;
          }
        }
        const violations = database.prepare('PRAGMA foreign_key_check').all();
        if (violations.length) throw new HttpError(422, 'The club backup has unresolved record references.', 'BACKUP_FOREIGN_KEY');
        database.prepare('INSERT INTO backup_imports (package_id, club_id, imported_by) VALUES (?, ?, ?)')
          .run(payload.packageId, payload.club.id, req.user.id);
        database.exec('COMMIT');
        return { clubId: payload.club.id, clubName: payload.club.name, records, files: importedFiles.length };
      } catch (error) {
        try { database.exec('ROLLBACK'); } catch { /* the transaction may already have rolled back */ }
        installed.rollback();
        installed = null;
        throw error;
      }
    });
  } catch (error) {
    if (installed) installed.rollback();
    throw error;
  }
  installed.commit();
  await audit(req, 'backup.club_import', 'club', result.clubId, { package_id: payload.packageId, records: result.records });
  return result;
}

function schemaSignature(database, omitNewBackupObjects = false) {
  const omitted = omitNewBackupObjects
    ? new Set(['backup_imports', 'chat_attachments', 'chat_attachments_message_idx'])
    : new Set();
  return database.prepare(`SELECT type, name, tbl_name, sql FROM sqlite_master
    WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type, name`)
    .all()
    .filter(row => !omitted.has(row.name))
    .map(row => [row.type, row.name, row.tbl_name, row.sql]);
}

function validateFullDatabase(file) {
  const Database = db.constructor;
  let restoreDb;
  try {
    restoreDb = new Database(file);
    restoreDb.exec('PRAGMA foreign_keys=ON');
    const check = restoreDb.prepare('PRAGMA integrity_check').all();
    if (check.length !== 1 || Object.values(check[0])[0] !== 'ok') throw new Error('Database integrity check failed.');
    if (JSON.stringify(schemaSignature(restoreDb, true)) !== JSON.stringify(schemaSignature(db, true))) {
      throw new Error('The database schema is not a trusted DinkNest schema.');
    }
    require('../../scripts/migrate').migrate(restoreDb);
    if (!restoreDb.prepare(`SELECT 1 FROM users WHERE role='super_admin' AND status='active' LIMIT 1`).get()) {
      throw new Error('The restored database has no active Super Admin.');
    }
    const violations = restoreDb.prepare('PRAGMA foreign_key_check').all();
    if (violations.length) throw new Error('The restored database contains invalid references.');
    if (JSON.stringify(schemaSignature(restoreDb)) !== JSON.stringify(schemaSignature(db))) {
      throw new Error('The database schema is not compatible with this DinkNest installation.');
    }
    return true;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(422, error.message || 'The database in this backup is not valid.', 'INVALID_BACKUP');
  } finally {
    if (restoreDb && restoreDb.open) restoreDb.close();
  }
}

async function importRemoteFull(req, buffer) {
  const payload = decodeArchive(buffer, 'full');
  if (typeof payload.database !== 'string' || !/^[0-9a-f]{64}$/.test(payload.databaseSha256 || '')) {
    throw new HttpError(422, 'This full backup is missing its database snapshot.', 'INVALID_BACKUP');
  }
  const databaseBytes = Buffer.from(payload.database, 'base64');
  if (!databaseBytes.length || databaseBytes.toString('base64') !== payload.database || hash(databaseBytes) !== payload.databaseSha256) {
    throw new HttpError(422, 'The database in this backup failed its integrity check.', 'INVALID_BACKUP');
  }
  let snapshot;
  try {
    snapshot = JSON.parse(databaseBytes.toString('utf8'));
  } catch {
    throw new HttpError(422, 'The database in this backup is not a valid Turso snapshot.', 'INVALID_BACKUP');
  }
  const files = validateFiles(payload.files);
  await tx(async client => validateRemoteSnapshot(snapshot, client, await remoteSchemaSignature(client)));
  const safety = await createFull(req);
  const installed = await installRemoteFiles(files);
  try {
    await tx(async client => {
      await validateRemoteSnapshot(snapshot, client, await remoteSchemaSignature(client));
      const targetTables = await remoteTableNames(client);
      await client.query('PRAGMA defer_foreign_keys=ON');
      for (const table of [...targetTables].reverse()) await client.query(`DELETE FROM ${quote(table)}`);
      let hasSequences = false;
      try {
        await client.query('DELETE FROM sqlite_sequence');
        hasSequences = true;
      } catch (error) {
        if (!/no such table|does not exist/i.test(error.message)) throw error;
      }
      for (const table of Object.keys(snapshot.tables)) {
        const { rows: columnRows } = await client.query(`PRAGMA table_info(${quote(table)})`);
        const columns = columnRows.map(column => column.name);
        const fields = columns.map(quote).join(', ');
        const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
        for (const row of snapshot.tables[table]) {
          await client.query(`INSERT INTO ${quote(table)} (${fields}) VALUES (${placeholders})`, columns.map(column => row[column]));
        }
      }
      if (hasSequences) {
        for (const sequence of snapshot.sequences) {
          await client.query('INSERT OR REPLACE INTO sqlite_sequence (name, seq) VALUES ($1, $2)', [sequence.name, sequence.seq]);
        }
      }
      if ((await client.query('PRAGMA foreign_key_check')).rows.length) {
        throw new HttpError(422, 'The database restore would leave invalid record references.', 'BACKUP_FOREIGN_KEY');
      }
    });
  } catch (error) {
    await installed.rollback();
    throw error;
  }
  installed.commit();
  await audit(req, 'backup.full_import', 'backup', payload.packageId, { safety_backup: safety.name });
  return { packageId: payload.packageId, files: files.length, safetyBackup: safety.name, reauthenticationRequired: true };
}

async function importFull(req, buffer) {
  requireRole(req, 'super_admin');
  if (env.remoteData) return importRemoteFull(req, buffer);
  if (env.databaseFile === ':memory:') throw new HttpError(409, 'A memory database cannot be restored.');
  const isLegacyDatabase = Buffer.isBuffer(buffer) && buffer.subarray(0, 16).toString('ascii') === 'SQLite format 3\0';
  const payload = isLegacyDatabase
    ? { packageId: crypto.randomUUID(), database: buffer.toString('base64'), databaseSha256: hash(buffer), files: [] }
    : decodeArchive(buffer, 'full');
  if (typeof payload.database !== 'string' || !/^[0-9a-f]{64}$/.test(payload.databaseSha256 || '')) {
    throw new HttpError(422, 'This full backup is missing its database file.', 'INVALID_BACKUP');
  }
  const databaseBytes = Buffer.from(payload.database, 'base64');
  if (!databaseBytes.length || databaseBytes.toString('base64') !== payload.database || hash(databaseBytes) !== payload.databaseSha256) {
    throw new HttpError(422, 'The database in this backup failed its integrity check.', 'INVALID_BACKUP');
  }
  const files = validateFiles(payload.files);
  const temporaryDb = path.join(backupDir(), `.restore-${crypto.randomUUID()}.db`);
  fs.writeFileSync(temporaryDb, databaseBytes, { flag: 'wx' });
  try {
    validateFullDatabase(temporaryDb);
    const safety = await createFull(req);
    let installed;
    try {
      await withExclusiveConnection(async database => {
        database.prepare('ATTACH DATABASE ? AS restore_source').run(temporaryDb);
        try {
          const sourceTables = database.prepare('SELECT name FROM restore_source.sqlite_master WHERE type=? AND name NOT LIKE ? ORDER BY rowid')
            .all('table', 'sqlite_%').map(row => row.name);
          const targetTables = tableNames(database);
          if (JSON.stringify([...sourceTables].sort()) !== JSON.stringify([...targetTables].sort())) {
            throw new HttpError(422, 'The database schema changed while preparing the restore.', 'INCOMPATIBLE_BACKUP');
          }
          installed = installFiles(files);
          database.exec('BEGIN IMMEDIATE');
          database.exec('PRAGMA defer_foreign_keys=ON');
          for (const table of [...targetTables].reverse()) database.exec(`DELETE FROM main.${quote(table)}`);
          if (database.prepare(`SELECT 1 FROM main.sqlite_master WHERE type='table' AND name='sqlite_sequence'`).get()) {
            database.exec('DELETE FROM main.sqlite_sequence');
          }
          for (const table of sourceTables) database.exec(`INSERT INTO main.${quote(table)} SELECT * FROM restore_source.${quote(table)}`);
          if (database.prepare(`SELECT 1 FROM restore_source.sqlite_master WHERE type='table' AND name='sqlite_sequence'`).get()) {
            const sequences = database.prepare('SELECT name, seq FROM restore_source.sqlite_sequence').all();
            const insertSequence = database.prepare('INSERT OR REPLACE INTO main.sqlite_sequence (name, seq) VALUES (?, ?)');
            for (const sequence of sequences) insertSequence.run(sequence.name, sequence.seq);
          }
          const violations = database.prepare('PRAGMA foreign_key_check').all();
          if (violations.length) throw new HttpError(422, 'The database restore would leave invalid record references.', 'BACKUP_FOREIGN_KEY');
          database.exec('COMMIT');
        } catch (error) {
          try { database.exec('ROLLBACK'); } catch { /* the transaction may already have rolled back */ }
          if (installed) { installed.rollback(); installed = null; }
          throw error;
        } finally {
          database.exec('DETACH DATABASE restore_source');
        }
      });
    } catch (error) {
      if (installed) installed.rollback();
      throw error;
    }
    installed.commit();
    await audit(req, 'backup.full_import', 'backup', payload.packageId, { safety_backup: safety.name });
    return { packageId: payload.packageId, files: files.length, safetyBackup: safety.name, reauthenticationRequired: true };
  } finally {
    if (fs.existsSync(temporaryDb)) fs.unlinkSync(temporaryDb);
  }
}

module.exports = {
  archivePath, sendArchive, createClub, createFull, decodeArchive, importClub, importFull,
  listFull, cleanupTemporaryUploads, makeClubArchive, validateFiles, FORMAT, VERSION,
};
