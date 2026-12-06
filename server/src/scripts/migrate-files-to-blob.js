const fs = require('fs');
const path = require('path');
const { put } = require('@vercel/blob');
const env = require('../config/env');

function listFiles(directory, relative = '') {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!relative && entry.name.startsWith('.restore-')) continue;
    const childRelative = relative ? `${relative}/${entry.name}` : entry.name;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(fullPath, childRelative));
    else if (entry.isFile()) files.push({ fullPath, pathname: childRelative });
  }
  return files;
}

async function migrateFilesToBlob() {
  const hasBlobAuth = process.env.BLOB_READ_WRITE_TOKEN ||
    (process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN);
  if (!hasBlobAuth) throw new Error('Connect a private Vercel Blob store or set its read-write token before running this migration.');
  if (!fs.existsSync(env.storageDir)) throw new Error('The local storage directory does not exist.');

  const files = listFiles(env.storageDir);
  for (const file of files) {
    await put(file.pathname, fs.readFileSync(file.fullPath), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      multipart: fs.statSync(file.fullPath).size > 5 * 1024 * 1024,
    });
  }
  console.log(`Migrated ${files.length} files from local storage to the private Vercel Blob store.`);
}

if (require.main === module) {
  migrateFilesToBlob().catch(error => {
    console.error(`Blob migration failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { migrateFilesToBlob, listFiles };
