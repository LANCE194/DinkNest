const r = require('express').Router();
const c = require('./controller');
r.get('/queue', c.queue);
r.get('/clubs', c.clubs);            // each club's website link and live version
r.put('/clubs/:id/link', c.setLink); // change the link name (/club/<slug>)
r.get('/history', c.history);
r.get('/:id/preview', c.preview);
r.post('/:id/approve', c.approve);
r.post('/:id/changes', c.changes);
r.post('/:id/reject', c.reject);
r.post('/:id/deploy', c.deploy);
r.post('/:id/rollback', c.rollback);
module.exports = r;
