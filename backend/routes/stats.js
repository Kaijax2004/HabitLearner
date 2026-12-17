const express = require('express');
const router = express.Router();
const statsController = require('../controllers/statsController');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

router.get('/overview', statsController.getOverview);
router.get('/history/:habitId', statsController.getHabitHistory);
router.get('/monthly', statsController.getMonthlyReport);

module.exports = router;

