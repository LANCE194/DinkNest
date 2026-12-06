const s = require('./service');
const { wrap, HttpError } = require('../../../../shared/utils');
const backupTransfer = require('../../../../shared/services/backupTransfer');
const env = require('../../../../config/env');
const fileStorage = require('../../../../shared/fileStorage');
exports.list = wrap(async (req, res) => res.json(await s.list()));
exports.create = wrap(async (req, res) => res.status(201).json(await s.create(req)));
exports.download = wrap(async (req, res) => s.download(res, req.params.name));
exports.importFull = wrap(async (req, res) => {
  if (req.body && typeof req.body.blobPath === 'string') {
    if (!env.isVercel || !/^backups\/imports\/[0-9a-f-]{36}\.dnbackup\.gz$/i.test(req.body.blobPath)) {
      throw new HttpError(422, 'Choose a DinkNest full backup to restore.', 'BACKUP_REQUIRED');
    }
    let buffer;
    try {
      buffer = await fileStorage.readBuffer(req.body.blobPath);
      res.json(await s.importFull(req, buffer));
    } finally {
      try { await fileStorage.remove(req.body.blobPath); }
      catch (error) { console.error('Temporary backup upload cleanup failed:', error.message); }
    }
    return;
  }
  if (!req.file) throw new HttpError(422, 'Choose a DinkNest full backup to restore.', 'BACKUP_REQUIRED');
  res.json(await s.importFull(req, req.file.buffer));
});
exports.importClub = wrap(async (req, res) => {
  const buffer = await backupTransfer.clubBackupAttachment(req.user, req.params.attachmentId);
  res.json(await s.importClub(req, buffer));
});
