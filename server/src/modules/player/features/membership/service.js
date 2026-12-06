const { query } = require('../../../../config/db');
const m = require('../../../../shared/services/membership');
const tz = require('../../../../config/timezone');
const { HttpError } = require('../../../../shared/utils');
const pid = async uid => { const { rows } = await query('SELECT id FROM players WHERE user_id=$1', [uid]); if (!rows[0]) throw new HttpError(404, 'We could not find your profile.'); return rows[0].id; };
exports.mine = async user => {
  const playerId = await pid(user.id); const cur = await m.myMembership(playerId);
  const { rows: open } = await query(`SELECT pay.id, pay.status FROM payments pay JOIN memberships ms ON ms.id=pay.membership_id WHERE ms.player_id=$1 AND ms.archived_at IS NULL AND pay.status IN ('unpaid','rejected','pending_verification','pay_at_court_pending') ORDER BY pay.created_at DESC LIMIT 1`, [playerId]);
  return cur ? { ...cur, expires_label: tz.formatDate(cur.expires_on + 'T00:00:00+08:00'), pending_payment_id: open[0] ? open[0].id : null, pending_payment_status: open[0] ? open[0].status : null } : null;
};
exports.plans = async () => (await m.plans()).map(p => ({ ...p, price_label: tz.peso(p.price) }));
// Joining or renewing creates a pending payment that goes through the QR flow; the membership becomes active when staff approve it.
exports.join = async ({ plan_id }, user) => {
  const playerId = await pid(user.id);
  const { rows: open } = await query(`SELECT pay.id FROM payments pay JOIN memberships m ON m.id=pay.membership_id WHERE m.player_id=$1 AND m.archived_at IS NULL AND pay.status IN ('unpaid','pending_verification','pay_at_court_pending') LIMIT 1`, [playerId]);
  if (open[0]) throw Object.assign(new HttpError(409, 'You already have a membership payment waiting. Finish or wait for that one first.', 'PAYMENT_PENDING'), { payment_id: open[0].id });
  const r = await m.addMembership(playerId, plan_id, null, { pendingPayment: true }); return { payment_id: r.payment.id, message: `Send payment for ${r.plan.name} to start your membership.` }; };
