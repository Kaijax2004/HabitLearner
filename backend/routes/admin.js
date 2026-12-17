const express = require('express');
const router = express.Router();
const adminUserController = require('../controllers/adminUserController');
const authMiddleware = require('../middleware/auth');
const adminMiddleware = require('../middleware/admin');
const feedbackConfigController = require('../controllers/feedbackConfigController');
const { feedbackUpload } = require('../utils/upload');

router.use(authMiddleware);
router.use(adminMiddleware);

router.get('/users/overview', adminUserController.getUsersOverview);
router.get('/users/analytics', adminUserController.getUsersAnalytics);
router.get('/users', adminUserController.listUsers);
router.get('/users/:id', adminUserController.getUserDetail);
router.get('/feedback/config', feedbackConfigController.getAdminConfig);
router.put('/feedback/config', feedbackConfigController.updateAdminConfig);
router.post('/feedback/config/images/:key', feedbackUpload.single('file'), feedbackConfigController.uploadAdminImage);

module.exports = router;

