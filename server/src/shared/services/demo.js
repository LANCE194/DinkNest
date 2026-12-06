// Demo accounts for visitors (DEMO_ACCOUNTS=true): look around as a club owner, front desk, coach or player.
// - No password exists for them: a random one is stored and never shown, so they can only be opened from the demo page.
// - Every change is refused (see middleware/auth.js), so visitors cannot alter the club or each other's view.
// - The first time, sample courts, players, bookings, payments, events and a tournament are added so the screens look alive.
// Turning DEMO_ACCOUNTS off suspends the demo accounts and signs them out on the next start.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const env = require('../../config/env');
const { query } = require('../../config/db');
const { DEFAULT_CLUB_ID } = require('./tenant');
const { HttpError } = require('../utils');

const DOMAIN = '@demo.dinknest.app';
const SAMPLE_NOTE = 'Sample booking (demo)';
const ACCOUNTS = [
  { role: 'admin', label: 'Club owner (Admin)', email: `owner${DOMAIN}`, table: 'staff_profiles',
    profile: { first_name: 'Olivia', last_name: 'Santos', club_name: 'DinkNest Demo Club', position_title: 'Club owner' } },
  { role: 'staff', label: 'Front desk (Staff)', email: `staff${DOMAIN}`, table: 'staff_profiles',
    profile: { first_name: 'Sam', last_name: 'Dela Cruz', position_title: 'Front desk', employee_id: 'DEMO-01' } },
  { role: 'coach_referee', label: 'Coach / Referee', email: `coach${DOMAIN}`, table: 'referee_profiles',
    profile: { first_name: 'Rey', last_name: 'Bautista', role_type: 'both', certification_name: 'Club referee', level_min: 1, level_max: 6 } },
  { role: 'player', label: 'Player', email: `player${DOMAIN}`, table: 'players',
    profile: { first_name: 'Paolo', last_name: 'Reyes', rating: 3.2, skill_level: 'intermediate', status: 'active', waiver_accepted: true, privacy_consent: true } },
];
const SAMPLE_PLAYERS = [['Ana', 'Cruz', 3.0], ['Miguel', 'Garcia', 3.6], ['Bea', 'Lim', 2.8], ['Carlo', 'Mendoza', 4.1], ['Jasmine', 'Tan', 3.3], ['Leo', 'Ramos', 2.6]];

const isDemoEmail = email => typeof email === 'string' && email.toLowerCase().endsWith(DOMAIN);
const enabled = () => env.demoAccounts;

/** A Manila wall-clock time (UTC+8, no daylight saving) as a Date. */
function manila(dayOffset, hour) {
  const now = new Date(Date.now() + 8 * 3600000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + dayOffset, hour - 8));
}
const manilaDay = dayOffset => manila(dayOffset, 12).toISOString().slice(0, 10);

async function ensureAccount(spec, clubId) {
  const { rows } = await query('SELECT id, status FROM users WHERE club_id=$1 AND lower(email)=lower($2)', [clubId, spec.email]);
  if (rows[0]) {
    if (rows[0].status !== 'active') await query(`UPDATE users SET status='active', must_change_password=false, updated_at=now() WHERE id=$1`, [rows[0].id]);
    return rows[0].id;
  }
  const unusable = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10); // nobody knows it: demo accounts open only from the demo page
  const user = (await query(`INSERT INTO users (club_id, role, email, password_hash, status, must_change_password) VALUES ($1,$2,$3,$4,'active',false) RETURNING id`,
    [clubId, spec.role, spec.email, unusable])).rows[0];
  const fields = { club_id: clubId, ...spec.profile };
  const cols = Object.keys(fields);
  await query(`INSERT INTO ${spec.table} (user_id, ${cols.join(', ')}) VALUES ($1${cols.map((_, i) => `, $${i + 2}`).join('')})`, [user.id, ...Object.values(fields)]);
  return user.id;
}

async function seedSample(clubId, ids) {
  if ((await query('SELECT 1 FROM bookings WHERE notes=$1 LIMIT 1', [SAMPLE_NOTE])).rows.length) return; // already added once
  let courts = (await query('SELECT id, offpeak_rate, peak_rate FROM courts WHERE club_id=$1 AND archived_at IS NULL ORDER BY court_number', [clubId])).rows;
  if (!courts.length) {
    const list = [[1, 'Court 1 - Indoor', 'indoor', 300, 400], [2, 'Court 2 - Indoor', 'indoor', 300, 400], [3, 'Court 3 - Outdoor', 'outdoor', 250, 350]];
    for (const [n, name, type, off, peak] of list) {
      await query(`INSERT INTO courts (club_id, court_number, name, type, surface, hourly_rate, offpeak_rate, peak_rate) VALUES ($1,$2,$3,$4,'Acrylic',$5,$5,$6)`, [clubId, n, name, type, off, peak]);
    }
    courts = (await query('SELECT id, offpeak_rate, peak_rate FROM courts WHERE club_id=$1 AND archived_at IS NULL ORDER BY court_number', [clubId])).rows;
  }
  const playerIds = [];
  const demoPlayer = (await query('SELECT id FROM players WHERE user_id=$1', [ids.player])).rows[0];
  if (demoPlayer) playerIds.push(demoPlayer.id);
  for (const [first, last, rating] of SAMPLE_PLAYERS) {
    const row = (await query(`INSERT INTO players (club_id, first_name, last_name, rating, skill_level, status, waiver_accepted, privacy_consent, heard_about)
      VALUES ($1,$2,$3,$4,$5,'active',true,true,'Sample player (demo)') RETURNING id`, [clubId, first, last, rating, rating >= 3.5 ? 'advanced' : rating >= 3 ? 'intermediate' : 'beginner'])).rows[0];
    playerIds.push(row.id);
  }
  // Bookings from four days ago to four days ahead, with their payments.
  const slots = [[7, 1], [9, 2], [17, 1], [19, 2]];
  let n = 0;
  for (let day = -4; day <= 4; day += 1) {
    for (const [hour, hours] of slots) {
      const court = courts[n % courts.length]; const player = playerIds[n % playerIds.length]; n += 1;
      if ((day + hour) % 3 === 0) continue; // leave free slots so the schedule looks real
      const starts = manila(day, hour); const ends = new Date(starts.getTime() + hours * 3600000);
      const past = ends.getTime() < Date.now();
      const pending = !past && day >= 2 && hour === 9;
      const status = past ? 'completed' : pending ? 'pending' : 'confirmed';
      const price = (hour >= 17 ? Number(court.peak_rate) : Number(court.offpeak_rate)) * hours;
      try {
        const booking = (await query(`INSERT INTO bookings (club_id, court_id, player_id, booked_by, starts_at, ends_at, duration_hours, players_count, status, price, expires_at, notes)
          VALUES ($1,$2,$3,$4,$5,$6,$7,4,$8,$9,$10,$11) RETURNING id`, [clubId, court.id, player, ids.staff, starts, ends, hours, status, price, pending ? starts : null, SAMPLE_NOTE])).rows[0];
        await query(`INSERT INTO payments (club_id, booking_id, player_id, amount, reference_code, status, proof_reference_no, reviewed_by, reviewed_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [clubId, booking.id, player, price, `DEMO-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          pending ? 'pending_verification' : 'approved', pending ? `GC-${100000 + n}` : null, pending ? null : ids.staff, pending ? null : past ? starts : new Date()]);
        if (past) await query('UPDATE payments SET created_at=$2 WHERE booking_id=$1', [booking.id, starts]); // revenue charts show the last days
      } catch { /* that slot is already taken by a real booking: skip it */ }
    }
  }
  const events = [['Saturday open play', 'Drop in, rotate partners and meet new players. All levels welcome.', 5, 8], ['Beginner clinic', 'Learn the dink, the serve and scoring in one friendly hour with Coach Rey.', 3, 18]];
  for (const [title, body, day, hour] of events) {
    await query(`INSERT INTO announcements (club_id, title, body, pinned, visibility, event_starts_at, posted_by) VALUES ($1,$2,$3,false,'public',$4,$5)`, [clubId, title, body, manila(day, hour), ids.admin]);
  }
  await query(`INSERT INTO tournaments (club_id, name, starts_on, ends_on, format, category, level_min, level_max, entry_fee, max_slots, rules, prizes, registration_deadline, status, created_by)
    VALUES ($1,'Demo Club Cup',$2,$3,'round_robin','doubles',2.5,4.5,500,16,'Games to 11, win by 2.','Medals for the top 3 teams.',$4,'registration_open',$5)`,
  [clubId, manilaDay(14), manilaDay(15), manilaDay(10), ids.admin]);
  await query(`INSERT INTO membership_plans (name, price, duration_days, discount_percent, priority_booking, perks)
    SELECT 'Monthly Member', 1500, 30, 10, true, '10% off court time' WHERE NOT EXISTS (SELECT 1 FROM membership_plans)`);
}

let ready = null;
/** Creates (or re-enables) the demo accounts and, once, the sample data. Safe to call many times. */
function ensure(clubId = DEFAULT_CLUB_ID) {
  if (!ready) {
    ready = (async () => {
      const ids = {};
      for (const spec of ACCOUNTS) ids[spec.role === 'coach_referee' ? 'coach' : spec.role] = await ensureAccount(spec, clubId);
      await seedSample(clubId, ids);
    })().catch(error => { ready = null; throw error; });
  }
  return ready;
}

/** On start: prepare the demo when on, or suspend and sign out the demo accounts when off. */
async function sync() {
  if (enabled()) { ready = null; await ensure(); return 'on'; } // re-checks the accounts (re-enables them after a switch-off)
  ready = null;
  const { rows } = await query(`UPDATE users SET status='suspended', updated_at=now() WHERE lower(email) LIKE $1 AND status='active' RETURNING id`, [`%${DOMAIN}`]);
  if (rows.length) await query('UPDATE sessions SET revoked_at=now() WHERE revoked_at IS NULL AND user_id = ANY($1)', [rows.map(r => r.id)]);
  return 'off';
}

const status = () => ({ enabled: enabled(), accounts: enabled() ? ACCOUNTS.map(({ role, label }) => ({ role, label })) : [] });

/** Opens a session for one demo account (same result as a normal sign-in). */
async function login(role, req) {
  if (!enabled()) throw new HttpError(404, 'The demo is not available.', 'DEMO_OFF');
  const clubId = (req.club && req.club.id) || DEFAULT_CLUB_ID;
  if (clubId !== DEFAULT_CLUB_ID) throw new HttpError(404, 'The demo is not available on this address.', 'DEMO_OFF');
  const spec = ACCOUNTS.find(a => a.role === role);
  if (!spec) throw new HttpError(422, 'Choose admin, staff, coach_referee or player.', 'VALIDATION');
  await ensure(clubId);
  let user = (await query('SELECT * FROM users WHERE club_id=$1 AND lower(email)=lower($2)', [clubId, spec.email])).rows[0];
  if (!user || user.status !== 'active') { ready = null; await ensure(clubId); user = (await query('SELECT * FROM users WHERE club_id=$1 AND lower(email)=lower($2)', [clubId, spec.email])).rows[0]; }
  if (!user || user.status !== 'active') throw new HttpError(404, 'The demo is not available.', 'DEMO_OFF');
  return require('./authlogic').openSession(user, req);
}

module.exports = { isDemoEmail, enabled, ensure, sync, status, login, ACCOUNTS, DOMAIN };
