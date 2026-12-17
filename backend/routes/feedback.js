const express = require('express');
const router = express.Router();
const feedbackConfigController = require('../controllers/feedbackConfigController');

router.get('/config', feedbackConfigController.getPublicConfig);

module.exports = router;
