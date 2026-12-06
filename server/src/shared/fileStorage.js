const fs = require('fs');
const path = require('path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const env = require('../config/env');
const { HttpError } = require('./utils');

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
  if (env.isVercel) {
    const { del } = require('@vercel/blob');
    await del(relative);
    return;
  }
  const target = localPath(relative);
  if (fs.existsSync(target)) fs.unlinkSync(target);
}

module.exports = { put, list, readBuffer, send, remove, localPath };
