const fs = require('fs');
const path = require('path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const env = require('../config/env');
const { HttpError } = require('./utils');

// ---- 'database' driver: files kept in the _stored_files table (Turso), in 256 KB chunks ----
const CHUNK = 256 * 1024;
const inDatabase = () => env.fileStorage === 'database';
let tableReady;
function dbStore() {
  const { query, exec } = require('../config/db');
  if (!tableReady) {
    tableReady = Promise.resolve(exec(`CREATE TABLE IF NOT EXISTS _stored_files (path TEXT NOT NULL, chunk INTEGER NOT NULL, mime TEXT,
      size INTEGER, data BLOB NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (path, chunk))`)).catch(error => { tableReady = null; throw error; });
  }
  return tableReady.then(() => query);
}
const toBuffer = value => (Buffer.isBuffer(value) ? value : value instanceof ArrayBuffer ? Buffer.from(value)
  : ArrayBuffer.isView(value) ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : Buffer.from(value || ''));
async function dbPut(relative, buffer, contentType) {
  const query = await dbStore(); const now = new Date().toISOString();
  await query('DELETE FROM _stored_files WHERE path=$1', [relative]);
  const parts = Math.max(1, Math.ceil(buffer.length / CHUNK));
  for (let i = 0; i < parts; i += 1) {
    await query('INSERT INTO _stored_files (path, chunk, mime, size, data, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [relative, i, contentType || 'application/octet-stream', buffer.length, buffer.subarray(i * CHUNK, (i + 1) * CHUNK), now]);
  }
}
async function dbRead(relative) {
  const query = await dbStore();
  const { rows } = await query('SELECT chunk, mime, size, data FROM _stored_files WHERE path=$1 ORDER BY chunk', [relative]);
  if (!rows.length) throw new HttpError(404, 'Not found');
  const buffer = Buffer.concat(rows.map(row => toBuffer(row.data)));
  if (Number(rows[0].size) !== buffer.length) throw new HttpError(404, 'Not found'); // incomplete file
  return { buffer, mime: rows[0].mime || 'application/octet-stream' };
}

function safeRelativePath(relative) {
  if (typeof relative !== 'string' || relative.includes('\\') || relative.startsWith('/') ||
      relative.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new HttpError(404, 'Not found');
  }
  return relative;
}

function localPath(relative) {
  const resolved = path.resolve(env.storageDir, ...safeRelativePath(relative).split('/'));
  if (!resolved.startsWith(`${path.resolve(env.storageDir)}${path.sep}`)) throw new HttpError(404, 'Not found');
  return resolved;
}

async function put(relative, buffer, contentType) {
  safeRelativePath(relative);
  if (inDatabase()) return dbPut(relative, buffer, contentType);
  if (env.isVercel) {
    const { put: putBlob } = require('@vercel/blob');
    await putBlob(relative, buffer, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType, multipart: buffer.length > 5 * 1024 * 1024 });
    return;
  }
  const target = localPath(relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buffer);
}

async function list(prefix = '') {
  if (inDatabase()) {
    const query = await dbStore();
    const { rows } = await query('SELECT path, size, created_at FROM _stored_files WHERE chunk=0 AND substr(path, 1, length($1))=$1 ORDER BY path', [prefix]);
    return rows.map(row => ({ pathname: row.path, size: Number(row.size), uploadedAt: new Date(row.created_at) }));
  }
  if (env.isVercel) {
    const { list: listBlobs } = require('@vercel/blob');
    const items = [];
    let cursor;
    do {
      const page = await listBlobs({ prefix, cursor, limit: 1000 });
      items.push(...page.blobs.map(blob => ({ pathname: blob.pathname, size: blob.size, uploadedAt: blob.uploadedAt })));
      cursor = page.cursor;
    } while (cursor);
    return items;
  }
  const root = path.resolve(env.storageDir);
  const items = [];
  function walk(directory, relative) {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const pathname = relative ? `${relative}/${entry.name}` : entry.name;
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(fullPath, pathname);
      else if (entry.isFile() && pathname.startsWith(prefix)) {
        const stat = fs.statSync(fullPath);
        items.push({ pathname, size: stat.size, uploadedAt: stat.mtime });
      }
    }
  }
  walk(root, '');
  return items;
}

async function readBuffer(relative) {
  safeRelativePath(relative);
  if (inDatabase()) return (await dbRead(relative)).buffer;
  if (env.isVercel) {
    const { get } = require('@vercel/blob');
    const result = await get(relative, { access: 'private' });
    if (!result || result.statusCode !== 200 || !result.stream) throw new HttpError(404, 'Not found');
    const chunks = [];
    for await (const chunk of Readable.fromWeb(result.stream)) chunks.push(chunk);
    return Buffer.concat(chunks);
  }
  const target = localPath(relative);
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new HttpError(404, 'Not found');
  return fs.readFileSync(target);
}

async function send(res, relative, { downloadName, cacheControl = 'private, no-store' } = {}) {
  safeRelativePath(relative);
  if (inDatabase()) {
    const { buffer, mime } = await dbRead(relative);
    res.set('Content-Type', mime); res.set('Cache-Control', cacheControl); res.set('X-Content-Type-Options', 'nosniff');
    if (downloadName) res.set('Content-Disposition', 'attachment; filename="' + String(downloadName).replace(/[^\w. -]/g, '_') + '"');
    res.end(buffer); return;
  }
  if (env.isVercel) {
    const { get } = require('@vercel/blob');
    const result = await get(relative, { access: 'private' });
    if (!result || result.statusCode !== 200 || !result.stream) throw new HttpError(404, 'Not found');
    res.set('Content-Type', result.blob.contentType || 'application/octet-stream');
    res.set('Cache-Control', cacheControl);
    res.set('X-Content-Type-Options', 'nosniff');
    if (downloadName) {
      const safeName = String(downloadName).replace(/[\r\n"\\]/g, '_');
      res.set('Content-Disposition', `attachment; filename="${safeName}"`);
    }
    await pipeline(Readable.fromWeb(result.stream), res);
    return;
  }
  const target = localPath(relative);
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new HttpError(404, 'Not found');
  await new Promise((resolve, reject) => {
    const callback = error => error ? reject(error) : resolve();
    if (downloadName) res.download(target, downloadName, callback);
    else res.sendFile(target, callback);
  });
}

async function remove(relative) {
  safeRelativePath(relative);
  if (inDatabase()) { const query = await dbStore(); await query('DELETE FROM _stored_files WHERE path=$1', [relative]); return; }
  if (env.isVercel) {
    const { del } = require('@vercel/blob');
    await del(relative);
    return;
  }
  const target = localPath(relative);
  if (fs.existsSync(target)) fs.unlinkSync(target);
}

module.exports = { put, list, readBuffer, send, remove, localPath };
