// Visitor demo accounts, the club design worn inside the app, and a club's own domain opening its website.
// Real SQLite (in memory) and the real Express app over HTTP.
process.env.DATABASE_FILE = ':memory:'; process.env.NODE_ENV = 'test'; process.env.SUPER_ADMIN_SECOND_FACTOR = 'none';
process.env.SUPER_ADMIN_EMAIL = ''; process.env.SUPER_ADMIN_INITIAL_PASSWORD = ''; process.env.DEMO_ACCOUNTS = 'true';
const test = require('node:test'); const assert = require('node:assert'); const http = require('http');
const { migrate } = require('../../scripts/migrate'); migrate();
const { query } = require('../../config/db'); const env = require('../../config/env');
const { createApp } = require('../../app'); const site = require('../services/site'); const demo = require('../services/demo');
const DEFAULT_CLUB_ID = '00000000-0000-0000-0000-000000000001';
let server; let base;
const call = async (method, path, { token, body, host } = {}) => {
  const headers = { 'content-type': 'application/json' }; if (token) headers.authorization = `Bearer ${token}`; if (host) headers['x-test-host'] = host;
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch { /* empty */ } return { status: res.status, data };
};
const demoToken = async role => (await call('POST', '/api/auth/demo', { body: { role } })).data.token;

test('setup', async () => {
  const app = createApp();
  server = http.createServer((req, res) => { if (req.headers['x-test-host']) req.headers.host = req.headers['x-test-host']; app(req, res); });
  await new Promise(r => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});

test('demo: visitors open read-only demo accounts for each role, filled with sample data', async () => {
  const status = await call('GET', '/api/demo');
  assert.equal(status.data.enabled, true);
  assert.deepEqual(status.data.accounts.map(a => a.role), ['admin', 'staff', 'coach_referee', 'player']);
  for (const role of ['admin', 'staff', 'coach_referee', 'player']) {
    const token = await demoToken(role); assert.ok(token, `${role} demo opens`);
    const me = await call('GET', '/api/auth/me', { token });
    assert.equal(me.data.role, role); assert.equal(me.data.demo, true);
    const write = await call('POST', '/api/auth/change-password', { token, body: { currentPassword: 'x', newPassword: 'Court-7-Sunrise' } });
    assert.equal(write.status, 403); assert.equal(write.data.code, 'DEMO_READ_ONLY');
  }
  const admin = await demoToken('admin');
  assert.equal((await call('GET', '/api/admin/backups', { token: admin })).status, 403, 'demo accounts never see backups');
  assert.equal((await call('POST', '/api/auth/logout', { token: admin })).status, 200, 'signing out still works');
  assert.ok((await query(`SELECT count(*) AS n FROM bookings WHERE notes='Sample booking (demo)'`)).rows[0].n > 5, 'sample bookings were added');
  assert.equal((await call('POST', '/api/auth/demo', { body: { role: 'super_admin' } })).status, 422, 'no Super Admin demo');
  const login = await call('POST', '/api/auth/team-access/login', { body: { email: 'owner@demo.dinknest.app', password: 'Demo1234' } });
  assert.notEqual(login.status, 200, 'demo accounts have no known password');
});

test('demo: switching it off closes the demo and its open sessions', async () => {
  const token = await demoToken('staff');
  env.demoAccounts = false;
  try {
    assert.equal((await call('GET', '/api/auth/me', { token })).status, 401);
    assert.equal((await call('POST', '/api/auth/demo', { body: { role: 'staff' } })).status, 404);
    assert.equal(await demo.sync(), 'off');
    assert.equal((await query(`SELECT count(*) AS n FROM users WHERE email LIKE '%@demo.dinknest.app' AND status='active'`)).rows[0].n, 0);
  } finally { env.demoAccounts = true; }
  assert.equal(await demo.sync(), 'on'); assert.ok(await demoToken('staff'), 'turning it back on re-opens the demo');
});

test('site designer: the dashboard look is validated, and the deployed design is worn inside the app', async () => {
  const owner = (await query(`SELECT id FROM users WHERE email='owner@demo.dinknest.app'`)).rows[0];
  const config = site.validate({ ...site.DEFAULT_CONFIG, theme: { primary: '#1D4E89', accent: '#F2A541', background: '#FFFFFF', text: '#14213D', headingFont: 'Montserrat', bodyFont: 'Inter' },
    brand: { name: 'Sunrise Pickleball', meaning: 'Early games and good friends.' }, app: { applyToApp: true, menu: 'light', corners: 'soft', density: 'nope' } });
  assert.deepEqual(config.app, { applyToApp: true, menu: 'light', corners: 'soft', density: 'comfortable' }, 'unknown choices fall back to the default');
  const token = await demoToken('player');
  assert.equal((await call('GET', '/api/site/app-theme', { token })).data.active, false, 'nothing deployed yet: DinkNest look');
  await query(`INSERT INTO site_versions (club_id, version_no, status, config_json, created_by, deployed_at) VALUES ($1, 1, 'live', $2, $3, now())`, [DEFAULT_CLUB_ID, JSON.stringify(config), owner.id]);
  const look = (await call('GET', '/api/site/app-theme', { token })).data;
  assert.equal(look.active, true); assert.equal(look.theme.primary, '#1D4E89'); assert.equal(look.app.menu, 'light'); assert.equal(look.brand.name, 'Sunrise Pickleball');
  await query(`UPDATE site_versions SET config_json=$1 WHERE club_id=$2 AND status='live'`, [JSON.stringify({ ...config, app: { ...config.app, applyToApp: false } }), DEFAULT_CLUB_ID]);
  assert.equal((await call('GET', '/api/site/app-theme', { token })).data.active, false, 'the owner can keep the app in the DinkNest look');
  await query(`UPDATE site_versions SET config_json=$1 WHERE club_id=$2 AND status='live'`, [JSON.stringify(config), DEFAULT_CLUB_ID]);
});

test('domains: a verified club domain opens the club website; other addresses keep the main website', async () => {
  await query(`UPDATE clubs SET slug='sunrise-pickleball' WHERE id=$1`, [DEFAULT_CLUB_ID]);
  await query(`INSERT INTO club_domains (club_id, host, verification_status, https_ready, verified_at) VALUES ($1, 'www.sunrise.test', 'verified', 1, now())`, [DEFAULT_CLUB_ID]);
  await query(`INSERT INTO club_domains (club_id, host, verification_status, https_ready) VALUES ($1, 'pending.sunrise.test', 'pending', 0)`, [DEFAULT_CLUB_ID]);
  const onDomain = (await call('GET', '/api/site/public', { host: 'www.sunrise.test' })).data;
  assert.equal(onDomain.club_domain, true); assert.equal(onDomain.published, true); assert.equal(onDomain.config.brand.name, 'Sunrise Pickleball');
  const pending = (await call('GET', '/api/site/public', { host: 'pending.sunrise.test' })).data;
  assert.equal(pending.main, true, 'not verified yet: main website');
  const platform = (await call('GET', '/api/site/public', { host: 'dinknest.onrender.com' })).data;
  assert.equal(platform.main, true); assert.equal(platform.club_domain, undefined);
  const owner = await demoToken('admin');
  const website = (await call('GET', '/api/admin/site-designer/website', { token: owner })).data;
  assert.deepEqual(website.domains.map(d => [d.host, d.status]), [['www.sunrise.test', 'connected'], ['pending.sunrise.test', 'pending']]);
});

test('teardown', async () => { await new Promise(r => server.close(r)); });
