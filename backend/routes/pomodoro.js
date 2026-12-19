const express = require('express');
const router = express.Router();
const pomodoroController = require('../controllers/pomodoroController');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

router.get('/dashboard', pomodoroController.getDashboard);
router.get('/ambient-sync', pomodoroController.getAmbientSync);
router.put('/ambient-sync', pomodoroController.updateAmbientSync);
router.get('/preferences', pomodoroController.getPreferences);
router.put('/preferences', pomodoroController.updatePreferences);
router.get('/sessions', pomodoroController.listSessions);
router.post('/sessions', pomodoroController.createSession);
router.post('/sessions/:id/action', pomodoroController.sessionAction);
router.delete('/sessions/:id', pomodoroController.deleteSession);

module.exports = router;
