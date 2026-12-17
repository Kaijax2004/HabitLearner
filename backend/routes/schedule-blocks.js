const express = require('express');
const router = express.Router();
const scheduleBlockController = require('../controllers/scheduleBlockController');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

router.get('/', scheduleBlockController.listScheduleBlocks);
router.post('/', scheduleBlockController.createScheduleBlock);
router.put('/:id', scheduleBlockController.updateScheduleBlock);
router.delete('/:id', scheduleBlockController.deleteScheduleBlock);

module.exports = router;
