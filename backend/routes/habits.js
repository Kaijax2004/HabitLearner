const express = require('express');
const router = express.Router();
const habitController = require('../controllers/habitController');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

router.get('/', habitController.getHabits);
router.post('/', habitController.createHabit);
router.get('/:id', habitController.getHabit);
router.put('/:id', habitController.updateHabit);
router.delete('/:id', habitController.deleteHabit);
router.post('/bulk-delete', habitController.batchDeleteHabits);
router.post('/:id/check-in', habitController.checkIn);
router.delete('/:id/check-in', habitController.cancelCheckIn);
router.post('/:id/comments', habitController.addComment);
router.get('/:id/stats', habitController.getHabitStats);

module.exports = router;

