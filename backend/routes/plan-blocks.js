const express = require('express');
const router = express.Router();
const planController = require('../controllers/planController');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

router.post('/', planController.createBlock);
router.patch('/:id', planController.updateBlock);
router.delete('/:id', planController.deleteBlock);

module.exports = router;

