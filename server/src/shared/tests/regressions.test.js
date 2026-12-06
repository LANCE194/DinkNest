// Regression tests for bugs fixed during the 2026-12 review. Real SQLite (in memory), real services, no HTTP.
process.env.DATABASE_FILE = ':memory:'; process.env.NODE_ENV = 'test'; process.env.SUPER_ADMIN_SECOND_FACTOR = 'none'; process.env.SUPER_ADMIN_EMAIL = ''; process.env.SUPER_ADMIN_INITIAL_PASSWORD = ''; // tests never use the real .env login
const test = require('node:test'); const assert = require('node:assert');
const { migrate } = require('../../scripts/migrate'); migrate();
const { query } = require('../../config/db'); const tz = require('../../config/timezone');
const { seedDemo } = require('../../scripts/seed');
const S = n => require(`../services/${n}`);
const DEFAULT_CLUB_ID = '00000000-0000-0000-0000-000000000001';
const day = n => tz.manilaDate(new Date(Date.now() + n * 86400000));
const at = (d, h) => tz.manilaToUtc(d, String(h).padStart(2, '0') + ':00');
const fakeReq = u => ({ user: u, ip: '127.0.0.1', headers: {}, club: { id: DEFAULT_CLUB_ID }, clubId: DEFAULT_CLUB_ID });
const U = async email => { const r = (await query('SELECT id, role FROM users WHERE email=$1', [email])).rows[0]; return { id: r.id, role: r.role, sessionId: null }; };
const P = async email => (await query(`SELECT u.id AS uid, p.id AS pid FROM users u JOIN players p ON p.user_id=u.id WHERE u.email=$1`, [email])).rows[0];
let admin, p1, courts;

test('setup', async () => {
  await seedDemo(); admin = await U('admin@dinknest.test'); p1 = await P('player1@dinknest.test');
  courts = (await query('SELECT * FROM courts WHERE archived_at IS NULL ORDER BY court_number')).rows;
});

test('moving a booking validates the time, the court and its opening hours', async () => {
  const booking = S('booking');
  const { booking: b } = await booking.create({ courtId: courts[0].id, playerId: p1.pid, startsAt: at(day(2), 10), hours: 1, bookedBy: admin.id });
  await assert.rejects(booking.move(b.id, { courtId: courts[1].id, startsAt: new Date('nope') }), e => e.status === 422);
  await assert.rejects(booking.move(b.id, { courtId: courts[1].id, startsAt: at(day(2), 3) }), e => e.status === 422); // before opening
  await assert.rejects(booking.move(b.id, { courtId: courts[1].id, startsAt: new Date(Date.now() - 3600000) }), e => e.status === 422);
  await assert.rejects(booking.move(b.id, { courtId: '00000000-0000-4000-8000-000000000000', startsAt: at(day(2), 11) }), e => e.status === 404);
  const moved = await booking.move(b.id, { courtId: courts[1].id, startsAt: at(day(2), 11) });
  assert.equal(moved.court_id, courts[1].id);
});

test('payments for a cancelled booking cannot be sent or switched to pay at the court', async () => {
  const booking = S('booking'); const payment = S('payment');
  const { booking: b } = await booking.create({ courtId: courts[0].id, playerId: p1.pid, startsAt: at(day(3), 14), hours: 1, bookedBy: admin.id });
  const pay = await payment.createFor({ bookingId: b.id, playerId: p1.pid, amount: b.price });
  await booking.cancel(b.id, admin, 'Rain');
  await assert.rejects(payment.submitProof(pay.id, p1.uid, { path: 'proofs/x.png', refNo: 'R1' }), e => e.status === 409);
  await assert.rejects(payment.payAtCourt(pay.id), e => e.status === 409);
});

test('club settings refuse booking lengths the system cannot store and inverted time windows', async () => {
  const cs = S('clubsettings');
  await assert.rejects(cs.save({ max_booking_hours: 4 }, cs.ADMIN_KEYS, admin.id), e => e.status === 422);
  await assert.rejects(cs.save({ min_booking_hours: 3, max_booking_hours: 2 }, cs.ADMIN_KEYS, admin.id), e => e.status === 422);
  await assert.rejects(cs.save({ opening_time: '22:00', closing_time: '06:00' }, cs.ADMIN_KEYS, admin.id), e => e.status === 422);
  const ok = await cs.save({ booking_hold_minutes: 20 }, cs.ADMIN_KEYS, admin.id); assert.equal(ok.booking_hold_minutes, 20);
});

test('court times must be HH:MM and an unknown court photo is a 404', async () => {
  const c = S('courts');
  await assert.rejects(c.create({ name: 'Court 7', court_number: 7, opens_at: '7am' }), e => e.status === 422 && !!e.fields.opens_at);
  const made = await c.create({ name: 'Court 7', court_number: 7, opens_at: '07:00', closes_at: '21:00' }); assert.ok(made.id);
  await assert.rejects(c.setPhoto('00000000-0000-4000-8000-000000000000', 'courts/x.png'), e => e.status === 404);
});

test('an unpaid renewal does not hide the membership that is running', async () => {
  const m = S('membership'); const payment = S('payment');
  const plan = await m.savePlan({ name: 'Silver', price: 500, duration_days: 30 });
  const first = await m.addMembership(p1.pid, plan.id, null, { pendingPayment: true });
  await payment.payAtCourt(first.payment.id); await payment.approve(first.payment.id, admin);
  await m.addMembership(p1.pid, plan.id, null, { pendingPayment: true }); // renewal waiting for payment
  assert.equal((await m.myMembership(p1.pid)).status, 'active');
  await assert.rejects(m.addMembership('00000000-0000-4000-8000-000000000000', plan.id, null, { pendingPayment: true }), e => e.status === 404);
});

test('tournaments: blank levels use the full range; rejecting a waitlisted entry does not promote anyone; cancelling frees courts', async () => {
  const t = S('tournaments');
  const tour = await t.save({ name: 'Open', starts_on: day(4), ends_on: day(4), format: 'single_elimination', category: 'singles', level_min: '', level_max: '', entry_fee: '', max_slots: 2, registration_deadline_date: day(4) }, admin);
  assert.equal(Number(tour.level_min), 1); assert.equal(Number(tour.level_max), 6.5); assert.equal(Number(tour.entry_fee), 0);
  await assert.rejects(t.save({ name: 'Late', starts_on: day(4), ends_on: day(4), format: 'round_robin', category: 'singles', max_slots: 2, registration_deadline_date: day(9) }, admin), e => e.status === 422);
  await t.setStatus(tour.id, 'registration_open', admin);
  const p2 = await P('player2@dinknest.test');
  await t.register(tour.id, p1.uid); await t.register(tour.id, p2.uid);
  const extra = await S('accounts').createAccount(admin, 'player', { first_name: 'Zed', last_name: 'Late', email: 'zed@x.test', password: 'Zed12345' }, fakeReq(admin));
  const r3 = await t.register(tour.id, extra.id); assert.equal(r3.waitlisted, true);
  await t.decideEntry(r3.entry.id, 'rejected');
  const statuses = (await t.entries(tour.id)).map(e => e.status).sort();
  assert.deepEqual(statuses, ['pending', 'pending', 'rejected']);
  for (const e of (await t.entries(tour.id)).filter(x => x.status === 'pending')) await t.decideEntry(e.id, 'approved');
  await t.setStatus(tour.id, 'registration_closed', admin);
  await S('bracket').generate(tour.id, admin.id);
  const { rows: ms } = await query('SELECT starts_at FROM matches WHERE tournament_id=$1 AND starts_at IS NOT NULL', [tour.id]);
  assert.ok(ms.length && ms.every(x => new Date(x.starts_at) > new Date()), 'matches are never scheduled in the past');
  await t.setStatus(tour.id, 'cancelled', admin);
  const { rows: held } = await query(`SELECT count(*)::int AS n FROM bookings WHERE status IN ('pending','confirmed') AND tournament_match_id IN (SELECT id FROM matches WHERE tournament_id=$1)`, [tour.id]);
  assert.equal(held[0].n, 0);
});

test('tournament match bookings are not blocked by the club minimum booking length', async () => {
  await S('settings').set('min_booking_hours', 2, admin.id);
  try {
    await assert.rejects(S('booking').create({ courtId: courts[2].id, startsAt: at(day(5), 9), hours: 1, bookedBy: admin.id, walkIn: true, status: 'confirmed' }), e => e.status === 422);
    const tour = await S('tournaments').save({ name: 'Min', starts_on: day(5), ends_on: day(5), format: 'round_robin', category: 'singles', max_slots: 2, registration_deadline_date: day(5) }, admin);
    const { rows: m } = await query(`INSERT INTO matches (tournament_id, round, position, bracket) VALUES ($1,1,1,'RR') RETURNING id`, [tour.id]);
    const { booking: b } = await S('booking').create({ courtId: courts[2].id, startsAt: at(day(5), 10), hours: 1, bookedBy: admin.id, walkIn: true, status: 'confirmed', tournamentMatchId: m[0].id });
    assert.equal(b.status, 'confirmed');
  } finally { await S('settings').set('min_booking_hours', 1, admin.id); }
});

test('account status must be a known value', async () => {
  const staff = await U('staff@dinknest.test');
  await assert.rejects(S('accounts').setStatus(admin, staff.id, 'banana', fakeReq(admin)), e => e.status === 422);
});

test('Super Admin setup tokens are stored server-side and cannot be reused after the password is set', async () => {
  const bcrypt = require('bcryptjs');
  await query(`INSERT INTO users (role, email, password_hash, status, must_change_password) VALUES ('super_admin', 'root@x.test', $1, 'active', true)`, [await bcrypt.hash('Temporary1', 4)]);
  const svc = require('../../modules/auth/features/super-admin-login/service');
  const req = { ip: '127.0.0.1', headers: {} };
  const setup = await svc.login({ email: 'root@x.test', password: 'Temporary1' }, req);
  const { rows } = await query(`SELECT code_hash FROM otp_codes WHERE purpose='super_admin_setup' AND used_at IS NULL`);
  assert.equal(rows.length, 1); assert.notEqual(rows[0].code_hash, setup.setupToken); // stored hashed
  await svc.setupPassword({ setupToken: setup.setupToken, newPassword: 'NewPassword1' }, req);
  await assert.rejects(svc.setupPassword({ setupToken: setup.setupToken, newPassword: 'Another123' }, req), e => e.status === 401);
});

test('Super Admin credentials from the environment are applied once per change (works on Vercel, no server.js)', async () => {
  const bcrypt = require('bcryptjs'); const env = require('../../config/env'); const sync = require('../../scripts/reset-super-admin');
  const before = { e: env.superAdminEmail, p: env.superAdminInitialPassword };
  try {
    await query(`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role='super_admin')`);
    await query(`DELETE FROM otp_codes WHERE user_id IN (SELECT id FROM users WHERE role='super_admin')`);
    await query(`DELETE FROM audit_logs WHERE user_id IN (SELECT id FROM users WHERE role='super_admin')`);
    await query(`DELETE FROM users WHERE role='super_admin'`);
    env.superAdminEmail = 'Boss@Club.test'; env.superAdminInitialPassword = 'FirstPass123';
    assert.equal((await sync.syncSuperAdminFromEnv()).action, 'created');
    const svc = require('../../modules/auth/features/super-admin-login/service'); const req = { ip: '127.0.0.1', headers: {} };
    assert.ok((await svc.login({ email: 'boss@club.test', password: 'FirstPass123' }, req)).token, 'logs straight in, no setup step');
    assert.equal((await sync.syncSuperAdminFromEnv()).action, 'unchanged');
    // a password changed inside the app survives restarts while the variables stay the same
    await query(`UPDATE users SET password_hash=$1 WHERE role='super_admin'`, [await bcrypt.hash('ChangedInApp1', 4)]);
    assert.equal((await sync.syncSuperAdminFromEnv()).action, 'unchanged');
    // new variables in the deployment replace the login
    env.superAdminEmail = 'new@club.test'; env.superAdminInitialPassword = 'SecondPass456';
    assert.equal((await sync.syncSuperAdminFromEnv()).action, 'updated');
    assert.ok((await svc.login({ email: 'new@club.test', password: 'SecondPass456' }, req)).token);
    assert.equal((await query(`SELECT count(*)::int AS n FROM users WHERE role='super_admin'`)).rows[0].n, 1);
    assert.equal((await S('settings').getAll())[sync.APPLIED_KEY], undefined, 'internal marker is never shown in settings');
    env.superAdminInitialPassword = 'short'; assert.equal((await sync.syncSuperAdminFromEnv()).action, 'skipped');
  } finally { env.superAdminEmail = before.e; env.superAdminInitialPassword = before.p; }
});

test('deploying a club design never changes the main website; it shows only at the club link', async () => {
  const site = S('site'); const su = await query(`SELECT id FROM users WHERE role='super_admin' LIMIT 1`);
  const superAdmin = { id: su.rows[0].id, role: 'super_admin' };
  const mainBefore = (await site.mainSiteConfig()).config;
  // before any deploy the club link says "not published yet"
  const before = await site.clubSite((await query('SELECT slug FROM clubs WHERE id=$1', [DEFAULT_CLUB_ID])).rows[0].slug);
  assert.equal(before.published, false);
  // the club owner designs: own palette, layout and pages
  const cfg = JSON.parse(JSON.stringify(site.DEFAULT_CONFIG));
  cfg.brand = { name: 'Sunrise Pickleball', meaning: 'Early games, good friends.' };
  cfg.template = 'sporty'; cfg.theme = { ...cfg.theme, primary: '#1D4E89', accent: '#F2A541', background: '#FFFFFF', text: '#14213D' };
  cfg.pages = { ...cfg.pages, tournaments: false };
  await site.saveDraft(cfg, admin); const id = await site.submit(admin, 'our look');
  await site.review(id, superAdmin, 'approve'); await site.deploy(id, superAdmin);
  // main website: unchanged
  const mainAfter = (await site.mainSiteConfig()).config;
  assert.deepEqual(mainAfter.theme, mainBefore.theme); assert.equal(mainAfter.template, mainBefore.template);
  // club website: at its own readable link, with everything the owner chose
  const link = (await site.clubLinks(DEFAULT_CLUB_ID))[0];
  assert.equal(link.link_path, '/club/sunrise-pickleball'); assert.equal(link.published, true);
  const club = await site.clubSite('sunrise-pickleball');
  assert.equal(club.published, true); assert.equal(club.config.template, 'sporty');
  assert.equal(club.config.theme.background, '#FFFFFF'); assert.equal(club.config.pages.tournaments, false);
  await assert.rejects(site.clubSite('no-such-club'), e => e.status === 404);
  // the Super Admin can rename the link; bad or taken names are refused
  assert.equal((await site.setClubSlug(DEFAULT_CLUB_ID, 'sunrise')).link_path, '/club/sunrise');
  await assert.rejects(site.setClubSlug(DEFAULT_CLUB_ID, 'Bad Name!'), e => e.status === 422);
  // public pages pick the design from the link
  assert.equal((await site.siteFor({ query: { site: 'sunrise' } })).config.template, 'sporty');
  assert.deepEqual((await site.siteFor({ query: {} })).config.theme, mainBefore.theme);
});

test('the main DinkNest website always uses the brand palette, even if an old pink design is stored for it', async () => {
  const site = S('site');
  const stored = JSON.parse(JSON.stringify(site.DEFAULT_CONFIG));
  stored.theme = { ...stored.theme, primary: '#C2185B', accent: '#F8BBD0', background: '#FFF0F5', text: '#4A1030' };
  await query(`INSERT INTO settings (club_id, key, value) VALUES ($1,'_main_site_config',$2) ON CONFLICT (club_id, key) DO UPDATE SET value=excluded.value`, [DEFAULT_CLUB_ID, JSON.stringify(stored)]);
  assert.deepEqual((await site.mainSiteConfig()).config.theme, site.DEFAULT_CONFIG.theme);
  assert.deepEqual((await site.siteFor({ query: {} })).config.theme, site.DEFAULT_CONFIG.theme);
});

test('security: coaches can only confirm players inside their assigned level range', async () => {
  const coach = await U('coach@dinknest.test'); const svc = require('../../modules/coach-referee/features/assigned-players/service');
  await query('UPDATE referee_profiles SET level_min=1.0, level_max=2.5 WHERE user_id=$1', [coach.id]);
  await assert.rejects(svc.verify(p1.pid, coach, 'try'), e => e.status === 404); // player1 is rated 3.2: outside the range
  assert.equal((await query('SELECT level_verified FROM players WHERE id=$1', [p1.pid])).rows[0].level_verified ? 'changed' : 'unchanged', 'unchanged');
  await query('UPDATE referee_profiles SET level_min=3.0, level_max=4.0 WHERE user_id=$1', [coach.id]);
  assert.equal((await svc.verify(p1.pid, coach, 'ok')).ok, true);
});

test('security: tokens only work from the Authorization header, and sessions expire after 24 hours', async () => {
  const { auth } = require('../../middleware/auth'); const sessions = S('session');
  const u = (await query('SELECT * FROM users WHERE email=$1', ['player1@dinknest.test'])).rows[0];
  const s = await sessions.create(u, { headers: {}, club: { id: DEFAULT_CLUB_ID } });
  const run = extra => new Promise(res => { const req = { headers: {}, query: {}, originalUrl: '/api/auth/me', club: { id: DEFAULT_CLUB_ID }, ...extra }; auth(req, {}, () => { extra.user = req.user; res(); }); });
  const asHeader = { headers: { authorization: `Bearer ${s.token}` } }; await run(asHeader); assert.ok(asHeader.user, 'header token signs in');
  const inUrl = { query: { token: s.token } }; await run(inUrl); assert.equal(inUrl.user, undefined, 'URL token is ignored');
  await query(`UPDATE sessions SET created_at=$2 WHERE id=$1`, [s.sessionId, new Date(Date.now() - 25 * 3600000)]);
  const old = { headers: { authorization: `Bearer ${s.token}` } }; await run(old); assert.equal(old.user, undefined, 'a 25-hour-old session is refused');
});

test('security: common and over-long passwords are refused', () => {
  const { passwordProblem } = require('../utils');
  assert.match(passwordProblem('Password123'), /too common/); assert.match(passwordProblem('pickleball1'), /too common/);
  assert.match(passwordProblem('a1' + 'x'.repeat(80)), /72 characters/);
  assert.equal(passwordProblem('Court-7-Sunrise'), null);
});

test('security: a bad WebSocket frame closes that connection without crashing the server', async () => {
  const http = require('http'); const WS = require('ws'); const gateway = require('../../realtime/gateway');
  const server = http.createServer(); gateway.attach(server); await new Promise(r => server.listen(0, r));
  const url = `ws://localhost:${server.address().port}/ws`;
  const big = new WS(url); await new Promise(r => big.on('open', r)); big.send('x'.repeat(40000));
  assert.equal(await new Promise(r => big.on('close', r)), 1009);
  const after = new WS(url); const hello = await new Promise((r, j) => { after.on('message', m => r(JSON.parse(m))); after.on('error', j); });
  assert.equal(hello.event, 'hello'); after.close(); await new Promise(r => server.close(r));
});
