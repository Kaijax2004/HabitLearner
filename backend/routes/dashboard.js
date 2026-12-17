const express = require('express');
const router = express.Router();
const workspaceController = require('../controllers/workspaceController');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

router.get('/summary', workspaceController.getDashboardSummary);

module.exports = router;
