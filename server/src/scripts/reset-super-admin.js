// Sets the Super Admin's login email and password from the environment (SUPER_ADMIN_EMAIL, SUPER_ADMIN_INITIAL_PASSWORD).
// Updates the existing Super Admin (there can only be one) or creates it when none exists. Works against the local SQLite
// file and against Turso (set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN, for example in .env.local, to update the deployed database).
//   npm run reset-super-admin                 keep the authenticator (TOTP) enrolment as it is
//   npm run reset-super-admin -- --reset-totp  also clear the authenticator, so it is set up again at the next login
// All existing Super Admin sessions are signed out. The password is stored only as a hash.
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { query, driver } = require('../config/db');
const { isEmail, passwordProblem } = require('../shared/utils');
const { DEFAULT_CLUB_ID } = require('../shared/services/tenant');
const APPLIED_KEY = '_super_admin_env_applied'; // bcrypt hash of the env email+password last applied (hidden from settings screens)

async function resetSuperAdmin({ resetTotp = false } = {}) {
  const email = String(env.superAdminEmail || '').trim().toLowerCase();
  const password = env.superAdminInitialPassword;
  if (!isEmail(email)) throw new Error('Set SUPER_ADMIN_EMAIL to a valid email address.');
  const problem = passwordProblem(password); if (problem) throw new Error(`SUPER_ADMIN_INITIAL_PASSWORD: ${problem}`);
  const hash = await bcrypt.hash(password, 12);
  const { rows } = await query(`SELECT id FROM users WHERE role='super_admin'`);
  if (rows[0]) {
    await query(`UPDATE users SET email=$2, password_hash=$3, status='active', archived_at=NULL, must_change_password=false, temp_password_expires_at=NULL,
      failed_logins=0, locked_until=NULL${resetTotp ? ', totp_secret=NULL, totp_enrolled=false' : ''}, updated_at=now() WHERE id=$1`, [rows[0].id, email, hash]);
    await query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [rows[0].id]);
    await query(`INSERT INTO audit_logs (user_id, action, entity, entity_id, role, details) VALUES ($1,'bootstrap.super_admin_reset','user',$1,'super_admin',$2)`, [rows[0].id, JSON.stringify({ reset_totp: resetTotp })]);
    return { action: 'updated', email };
  }
  await query(`INSERT INTO users (role, email, password_hash, status, must_change_password) VALUES ('super_admin',$1,$2,'active',false)`, [email, hash]);
  await query(`INSERT INTO audit_logs (action, entity, role, details) VALUES ('bootstrap.super_admin_created','user','super_admin',$1)`, [JSON.stringify({ generated_password: false })]);
  return { action: 'created', email };
}
// Applies SUPER_ADMIN_EMAIL / SUPER_ADMIN_INITIAL_PASSWORD once per change. Runs at server start and before a Super Admin login
// (the Vercel API never runs server.js), so setting or changing those variables in the deployment is enough. A password the
// Super Admin later changes in the app is kept until the variables change again.
async function syncSuperAdminFromEnv() {
  const email = String(env.superAdminEmail || '').trim().toLowerCase(); const password = env.superAdminInitialPassword;
  if (!isEmail(email) || passwordProblem(password)) return { action: 'skipped' };
  const marker = `${email}|${password}`;
  const { rows: sa } = await query(`SELECT id FROM users WHERE role='super_admin'`);
  const { rows } = await query('SELECT value FROM settings WHERE club_id=$1 AND key=$2', [DEFAULT_CLUB_ID, APPLIED_KEY]);
  const stored = rows[0] ? String(rows[0].value).replace(/^"|"$/g, '') : '';
  if (sa[0] && stored && await bcrypt.compare(marker, stored)) return { action: 'unchanged' };
  const r = await resetSuperAdmin(); await recordApplied(email, password); return r;
}
async function recordApplied(email, password) {
  await query(`INSERT INTO settings (club_id, key, value) VALUES ($1,$2,$3) ON CONFLICT (club_id, key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,
    [DEFAULT_CLUB_ID, APPLIED_KEY, JSON.stringify(await bcrypt.hash(`${email}|${password}`, 10))]);
}
let pending = null; // once per process; retried after a failure
const ensureSyncedOnce = () => { if (!pending) pending = syncSuperAdminFromEnv().catch(e => { pending = null; throw e; }); return pending; };
module.exports = { resetSuperAdmin, syncSuperAdminFromEnv, ensureSyncedOnce, APPLIED_KEY };

if (require.main === module) {
  (async () => {
    if (driver !== 'turso') require('./migrate').migrate(); // the local schema runner needs a local file; Turso is migrated with npm run migrate:turso
    const r = await resetSuperAdmin({ resetTotp: process.argv.includes('--reset-totp') });
    await recordApplied(r.email, env.superAdminInitialPassword); // so the app does not apply the same values again
    console.log(`Super Admin ${r.action} on the ${driver === 'turso' ? 'Turso (deployed)' : 'local'} database: ${r.email}`);
    console.log('Sign in through the private Super Admin entrance with the password from SUPER_ADMIN_INITIAL_PASSWORD.');
    process.exit(0);
  })().catch(e => { console.error(e.message); process.exit(1); });
}
