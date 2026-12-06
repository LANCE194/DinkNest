const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const crypto = require('crypto');
const env = require('./config/env');
const { query } = require('./config/db');
const tz = require('./config/timezone');
const { auth, requireAuth } = require('./middleware/auth');
const { resolveRequestClub, DEFAULT_CLUB_ID } = require('./shared/services/tenant');
const rate = require('./middleware/rateLimit');
const demo = require('./shared/services/demo');
const { mountAll } = require('./modules/loader');
const authlogic = require('./shared/services/authlogic');
const sessions = require('./shared/services/session');
const feature = require('./shared/services/feature');
const siteSvc = require('./shared/services/site');
const { audit } = require('./shared/services/audit');
const notification = require('./shared/services/notification');
const { wrap, HttpError } = require('./shared/utils');
const { FRIENDLY } = require('./shared/constants');
const fileStorage = require('./shared/fileStorage');
const booking = require('./shared/services/booking');
const membership = require('./shared/services/membership');
const backups = require('./shared/services/backups');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use((req, res, next) => { res.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()'); next(); });
  app.use(cors({ origin: env.clientOrigin || false, credentials: false })); // same origin by default; tokens travel in the Authorization header, not cookies
  const errorAlerts = new Map();
  app.use('/api', (req, res, next) => {
    res.once('finish', () => {
      if (res.statusCode < 400) return;
      const now = Date.now();
      const status = res.statusCode;
      const method = req.method;
      const route = typeof req.route?.path === 'string' ? req.route.path : 'unmatched or middleware';
      const key = `${status}:${method}:${route}`;
      for (const [alertKey, alert] of errorAlerts) {
        if (now - alert.sentAt >= 10 * 60 * 1000) errorAlerts.delete(alertKey);
      }
      const previous = errorAlerts.get(key);
      if (previous && now - previous.sentAt < 60 * 1000) {
        previous.suppressed += 1;
        return;
      }
      const suppressed = previous?.suppressed || 0;
      errorAlerts.set(key, { sentAt: now, suppressed: 0 });
      const repeats = suppressed ? ` ${suppressed} similar errors were grouped.` : '';
      notification.notifyRoles(['super_admin'], 'API request error', `${method} ${route} returned HTTP ${status}.${repeats}`, 'error', { inAppOnly: true })
        .catch(error => console.error('Super Admin API error alert failed:', error.message));
    });
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', rate.general);
  app.use(resolveRequestClub);
  app.use(auth);

  if (env.isVercel) {
    app.post('/api/uploads/token', wrap(async (req, res) => {
      if (!req.user || req.user.role !== 'super_admin') throw new HttpError(403, 'Only the Super Admin can upload a full backup.', 'FORBIDDEN');
      if (!env.blobReadWriteToken) throw new HttpError(503, 'Set BLOB_READ_WRITE_TOKEN to enable private backup uploads.', 'BLOB_NOT_CONFIGURED');
      const { handleUpload } = require('@vercel/blob/client');
      const result = await handleUpload({
        request: req,
        body: req.body,
        token: env.blobReadWriteToken,
        onBeforeGenerateToken: async (pathname, clientPayload) => {
          if (clientPayload !== 'full-backup-import' ||
              !/^backups\/imports\/[0-9a-f-]{36}\.dnbackup\.gz$/i.test(pathname)) {
            throw new HttpError(422, 'Invalid backup upload request.', 'INVALID_BACKUP');
          }
          return {
            allowedContentTypes: ['application/gzip'],
            maximumSizeInBytes: 512 * 1024 * 1024,
            validUntil: Date.now() + 5 * 60 * 1000,
            addRandomSuffix: false,
            allowOverwrite: false,
          };
        },
      });
      res.json(result);
    }));
  }

  app.get('/api/_cron/jobs', wrap(async (req, res) => {
    const authorization = req.get('authorization') || '';
    const expected = env.cronSecret ? `Bearer ${env.cronSecret}` : '';
    const authorized = expected && Buffer.byteLength(authorization) === Buffer.byteLength(expected) &&
      crypto.timingSafeEqual(Buffer.from(authorization), Buffer.from(expected));
    if (!authorized) throw new HttpError(401, 'Unauthorized', 'UNAUTHORIZED');
    const expired = await booking.expirePending();
    const bookingReminders = await booking.sendReminders();
    const membershipEnabled = await feature.isEnabled('memberships');
    const membershipReminders = membershipEnabled ? await membership.sendReminders() : 0;
    const temporaryBackupUploadsRemoved = await backups.cleanupTemporaryUploads();
    res.json({ ok: true, expired, bookingReminders, membershipReminders, temporaryBackupUploadsRemoved });
  }));

  // ---- core: server clock, session info, logout, password change ----
  app.get('/api/time', (req, res) => res.json({ now: new Date().toISOString(), timezone: tz.TZ, date_label: tz.formatDate(new Date()), time_label: tz.formatTime(new Date()) }));
  app.get('/api/health', wrap(async (req, res) => { await query('SELECT 1'); res.json({ ok: true }); }));
  app.get('/api/auth/me', requireAuth, wrap(async (req, res) => res.json(await authlogic.meInfo(req.user))));
  app.post('/api/auth/logout', requireAuth, wrap(async (req, res) => { await sessions.revoke(req.user.sessionId); await audit(req, 'logout', 'session', req.user.sessionId); res.json({ ok: true }); })); // revokes ONLY this tab's session
  app.post('/api/auth/change-password', requireAuth, wrap(async (req, res) => { await authlogic.changePassword(req.user, req.body.currentPassword, req.body.newPassword, req); res.json({ ok: true }); }));
  app.get('/api/features', wrap(async (req, res) => res.json({ features: await feature.enabledMap(req.club && req.club.id) }))); // menus + public pages read this
  // Main website design: its own saved copy, never changed by deploying a club design. (A club on its own verified domain, in multi-club mode, gets its club design.)
  // On the club's own verified domain the home page is the club website (only the design the Super Admin deployed).
  app.get('/api/site/public', wrap(async (req, res) => res.json(req.club && req.club.siteDomain ? await siteSvc.domainSite(req.club.id)
    : req.club && req.club.id && req.club.id !== DEFAULT_CLUB_ID ? await siteSvc.publicConfig(req.club.id) : await siteSvc.mainSiteConfig())));
  // The club's deployed design, worn inside the app too (dashboards and every portal of that club). Super Admin keeps DinkNest.
  app.get('/api/site/app-theme', requireAuth, wrap(async (req, res) => res.json(req.user.role === 'super_admin' ? { active: false } : await siteSvc.appTheme(req.user.clubId))));
  // Visitor demo: which demo accounts exist, and opening one (read-only, no password).
  app.get('/api/demo', (req, res) => res.json(demo.status()));
  app.post('/api/auth/demo', rate.login, wrap(async (req, res) => res.json(await demo.login(String((req.body && req.body.role) || ''), req))));
  // A club website by its link (/club/<slug>): only the design the Super Admin deployed.
  app.get('/api/site/club/:slug', wrap(async (req, res) => res.json(await siteSvc.clubSite(req.params.slug))));
  // notifications bell (core feature, every signed-in role)
  app.get('/api/notifications', requireAuth, wrap(async (req, res) => {
    const { rows } = await query(`SELECT * FROM notifications WHERE user_id=$1 AND kind<>'otp' ORDER BY created_at DESC LIMIT 50`, [req.user.id]);
    const unread = rows.filter(r => !r.read_at).length; res.json({ unread, items: rows.map(r => ({ ...r, date_label: tz.formatDate(r.created_at), time_label: tz.formatTime(r.created_at) })) });
  }));
  app.post('/api/notifications/read', requireAuth, wrap(async (req, res) => { await query('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL', [req.user.id]); res.json({ ok: true }); }));

  // ---- authenticated file serving (private storage; nothing is served from a public folder) ----
  const FILE_KINDS = { proofs: ['player', 'staff', 'admin', 'super_admin'], qr: ['player', 'staff', 'admin', 'super_admin'], profiles: ['player', 'staff', 'admin', 'super_admin', 'coach_referee'] };
  const PUBLIC_KINDS = ['courts', 'media', 'events']; // court photos, site media and event images are public content
  app.get('/api/files/:kind/:name', wrap(async (req, res) => {
    const { kind, name } = req.params;
    if (!/^[0-9a-f-]{36}\.(jpg|png)$/.test(name) || !(kind in FILE_KINDS || PUBLIC_KINDS.includes(kind))) throw new HttpError(404, 'Not found');
    if (kind in FILE_KINDS) {
      if (!req.user || !FILE_KINDS[kind].includes(req.user.role)) throw new HttpError(403, 'Forbidden', 'FORBIDDEN');
      if (kind === 'proofs' && req.user.role === 'player') { // players only see their own proofs
        const { rows } = await query(`SELECT 1 FROM payments pay JOIN players p ON p.id=pay.player_id WHERE pay.proof_path=$1 AND p.user_id=$2`, [`proofs/${name}`, req.user.id]); if (!rows.length) throw new HttpError(404, 'Not found');
      }
      if (kind === 'profiles' && req.user.role === 'player') { const { rows } = await query(`SELECT 1 FROM players WHERE photo_path=$1 AND user_id=$2`, [`profiles/${name}`, req.user.id]); if (!rows.length) throw new HttpError(404, 'Not found'); }
    }
    if (kind === 'media') {
      const requestedClub = req.user && req.user.role === 'super_admin' && req.query.club_id
        ? req.query.club_id
        : req.club && req.club.id;
      const { rows } = await query('SELECT 1 FROM media_assets WHERE path=$1 AND club_id=$2', [`media/${name}`, requestedClub]);
      if (!rows.length) throw new HttpError(404, 'Not found');
    }
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    await fileStorage.send(res, `${kind}/${name}`, {
      cacheControl: PUBLIC_KINDS.includes(kind) ? 'public, max-age=86400' : 'private, no-store',
    });
  }));

  const modules = mountAll(app, { superAdminPath: env.superAdminPath });
  app.get('/api/_modules', (req, res) => (req.user && req.user.role === 'super_admin' ? res.json({ modules }) : res.status(404).end()));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' }));
  // ---- error handler: friendly wording, never raw errors or stack traces ----
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    const body = { error: status >= 500 ? FRIENDLY.SERVER : err.message, code: err.code || (status >= 500 ? 'SERVER' : undefined) };
    if (err.fields) body.fields = err.fields; if (err.alternatives) body.alternatives = err.alternatives; if (err.needs) body.needs = err.needs; if (err.dependents) body.dependents = err.dependents;
    res.status(status).json(body);
  });
  return app;
}
module.exports = { createApp };
