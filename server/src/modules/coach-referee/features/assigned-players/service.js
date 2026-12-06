const { HttpError } = require('../../../../shared/utils');
const { query } = require('../../../../config/db');
const players = require('../../../../shared/services/players');
// View only: players inside the coach's assigned level range. Sensitive fields stay masked.
exports.list = async (user, { q = '' }) => { const { rows } = await query('SELECT level_min, level_max FROM referee_profiles WHERE user_id=$1', [user.id]); const r = rows[0] || {}; const all = await players.list({ q }); return all.filter(p => (r.level_min == null || Number(p.rating) >= Number(r.level_min)) && (r.level_max == null || Number(p.rating) <= Number(r.level_max))).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name}`, rating: p.rating, skill_level: p.skill_level, level_verified: p.level_verified, status: p.status })); };
exports.verify = async (id, user, note) => {
  const { rows } = await query('SELECT level_min, level_max FROM referee_profiles WHERE user_id=$1', [user.id]); const r = rows[0] || {};
  const { rows: target } = await query('SELECT rating FROM players WHERE id=$1 AND archived_at IS NULL', [id]);
  const rating = target[0] && Number(target[0].rating);
  if (!target[0] || (r.level_min != null && rating < Number(r.level_min)) || (r.level_max != null && rating > Number(r.level_max))) throw new HttpError(404, 'We could not find that player.'); // outside the assigned range looks like not found
  await players.verifyLevel(id, user, note); return { ok: true, message: 'Level confirmed.' }; };
