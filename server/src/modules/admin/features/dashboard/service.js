const reports = require('../../../../shared/services/reports');
exports.get = req => reports.dashboard({ clubId: req.user.clubId || (req.club && req.club.id) || undefined }); // counters, revenue + utilization charts, pending items
