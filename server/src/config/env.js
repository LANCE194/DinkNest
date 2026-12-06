const path = require('path');
const root = path.join(__dirname, '../../..');
require('dotenv').config({ path: path.join(root, '.env.local') });
require('dotenv').config({ path: path.join(root, '.env') });
require('dotenv').config();
const e = process.env;
const fs = require('fs');
// Use the configured folder if it can be written; otherwise fall back to the project's data folder with a loud warning,
// so the server still starts (e.g. Render without a disk at /var/data). Data in the fallback folder is lost on redeploy there.
function writableDir(dir, fallback, label, quiet = false) {
  if (e.VERCEL === '1') return dir; // Vercel uses Turso and Blob; its file system is read-only
  try { fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK); return dir; } catch (err) {
    if (!quiet) console.warn(`WARNING: cannot write ${label} folder ${dir} (${err.code || err.message}). Using ${fallback} instead.`
      + ' On Render, attach a disk at that path (paid plan) or this data is lost on every deploy and restart.');
    fs.mkdirSync(fallback, { recursive: true }); return fallback;
  }
}
const configuredDb = e.DATABASE_FILE === ':memory:' ? ':memory:' : path.resolve(root, e.DATABASE_FILE || 'data/dinknest.db');
const databaseFile = configuredDb === ':memory:' || e.TURSO_DATABASE_URL ? configuredDb
  : path.join(writableDir(path.dirname(configuredDb), path.join(root, 'data'), 'database'), path.basename(configuredDb));
// With Turso (outside Vercel) uploaded files are kept in the database, so this folder holds nothing that must last: no warning.
const filesInDatabase = Boolean(e.TURSO_DATABASE_URL) && e.FILE_STORAGE !== 'disk';
const storageDir = writableDir(path.resolve(root, e.STORAGE_DIR || 'data/storage'), path.join(root, 'data/storage'), 'storage', filesInDatabase);
module.exports = {
  root,
  isProd: e.NODE_ENV === 'production',
  dev: process.argv.includes('--dev') || e.DEV === 'true',
  port: Number(e.PORT || 4000),
  databaseFile, // SQLite file, created automatically. Use :memory: for tests.
  tursoDatabaseUrl: e.TURSO_DATABASE_URL || '',
  tursoAuthToken: e.TURSO_AUTH_TOKEN || '',
  isVercel: e.VERCEL === '1',
  // The database is remote (Turso), so backups work on database rows instead of a local SQLite file.
  remoteData: e.VERCEL === '1' || Boolean(e.TURSO_DATABASE_URL),
  // Uploaded files: Vercel Blob on Vercel; inside the Turso database when Turso is used elsewhere (e.g. Render, no disk needed); else the disk.
  fileStorage: e.VERCEL === '1' ? 'blob' : e.TURSO_DATABASE_URL && e.FILE_STORAGE !== 'disk' ? 'database' : 'disk',
  cronSecret: e.CRON_SECRET || '',
  blobReadWriteToken: e.BLOB_READ_WRITE_TOKEN || '',
  defaultClubHosts: (e.DEFAULT_CLUB_HOSTS || '').split(',').map(host => host.trim()).filter(Boolean),
  multiClubEnabled: e.MULTICLUB_ENABLED === 'true',
  clubSubdomainBaseDomain: e.CLUB_SUBDOMAIN_BASE_DOMAIN || '',
  clubSubdomainWildcardReady: e.CLUB_SUBDOMAIN_WILDCARD_READY === 'true',
  clientOrigin: e.CLIENT_ORIGIN || '',
  storageDir,
  superAdminPath: e.SUPER_ADMIN_PATH || '',
  superAdminEmail: e.SUPER_ADMIN_EMAIL || '',
  superAdminInitialPassword: e.SUPER_ADMIN_INITIAL_PASSWORD || '',
  superAdminSecondFactor: e.SUPER_ADMIN_SECOND_FACTOR === 'none' ? 'none' : 'totp',
  superAdminIpAllowlist: (e.SUPER_ADMIN_IP_ALLOWLIST || '').split(',').map(s => s.trim()).filter(Boolean),
  totpIssuer: e.TOTP_ISSUER || 'DinkNest',
  seedDemo: e.SEED_DEMO_DATA === 'true',
  // Visitor demo accounts (club owner, front desk, coach, player). They can look around but cannot change anything.
  demoAccounts: e.DEMO_ACCOUNTS === 'true',
  skipBuild: e.SKIP_BUILD === 'true',
  smtp: { host: e.SMTP_HOST, port: Number(e.SMTP_PORT || 587), user: e.SMTP_USER, pass: e.SMTP_PASS, from: e.MAIL_FROM || 'DinkNest <no-reply@dinknest.local>' },
  sms: {
    provider: e.SMS_PROVIDER || '',
    accountSid: e.TWILIO_ACCOUNT_SID || '',
    authToken: e.TWILIO_AUTH_TOKEN || '',
    fromNumber: e.TWILIO_FROM_NUMBER || '',
    messagingServiceSid: e.TWILIO_MESSAGING_SERVICE_SID || '',
  },
};
