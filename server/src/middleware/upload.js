const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const { HttpError } = require('../shared/utils');
const fileStorage = require('../shared/fileStorage');
const MAX = env.isVercel ? 4 * 1024 * 1024 : 5 * 1024 * 1024;
const mem = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX, files: 1 } });
function sniff(buf) { // check real file signature, not just the extension
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: 'png', mime: 'image/png' };
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  return null;
}
/** imageUpload('proofs') -> req.savedFile = { name, path, kind, mime, bytes }. Files live outside any public folder. */
module.exports = (kind, field = 'file', { required = true } = {}) => [
  (req, res, next) => mem.single(field)(req, res, err => {
    const limit = env.isVercel ? '4 MB' : '5 MB';
    if (err) return next(new HttpError(422, err.code === 'LIMIT_FILE_SIZE' ? `That picture is too big. Please use a JPG or PNG under ${limit}.` : 'We could not read that file. Please try again.', 'UPLOAD'));
    next();
  }),
  async (req, res, next) => {
    if (!req.file) return required ? next(new HttpError(422, 'Please choose a JPG or PNG picture.', 'UPLOAD')) : next();
    const t = sniff(req.file.buffer);
    if (!t) return next(new HttpError(422, 'Only JPG or PNG pictures are allowed.', 'UPLOAD'));
    const name = crypto.randomUUID() + '.' + t.ext;
    const relative = `${kind}/${name}`;
    try {
      await fileStorage.put(relative, req.file.buffer, t.mime);
      req.savedFile = { name, kind, path: relative, mime: t.mime, bytes: req.file.size };
      next();
    } catch (error) {
      next(error);
    }
  },
];
module.exports.absolute = rel => path.join(env.storageDir, rel);
