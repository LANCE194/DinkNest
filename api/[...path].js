if (process.env.VERCEL === '1' &&
    (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN)) {
  module.exports = (req, res) => res.status(503).json({
    error: 'The API database is not configured. Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in the deployment environment.',
    code: 'DATABASE_NOT_CONFIGURED',
  });
} else {
  const { createApp } = require('../server/src/app');
  module.exports = createApp();
}
