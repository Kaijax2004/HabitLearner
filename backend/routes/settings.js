const express = require('express');
const router = express.Router();
const settingsController = require('../controllers/settingsController');
const authMiddleware = require('../middleware/auth');
const adminMiddleware = require('../middleware/admin');
const { validateAdminBroadcastEmail } = require('../middleware/validation');

router.use(authMiddleware);

router.get('/notifications', settingsController.getNotificationSettings);
router.put('/notifications', settingsController.updateNotificationSettings);
router.get('/privacy', settingsController.getPrivacySettings);
router.put('/privacy', settingsController.updatePrivacySettings);
router.post('/export', settingsController.exportData);
router.get('/admin/email-audience', adminMiddleware, settingsController.getAdminEmailAudience);
router.post('/admin/broadcast-email', adminMiddleware, validateAdminBroadcastEmail, settingsController.sendAdminBroadcastEmail);

module.exports = router;

