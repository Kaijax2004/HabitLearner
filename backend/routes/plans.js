const express = require('express');
const router = express.Router();
const planController = require('../controllers/planController');
const editorController = require('../controllers/editorController');
const planAiController = require('../controllers/planAiController');
const authMiddleware = require('../middleware/auth');
const { validateCreatePlan, validateUpdatePlan } = require('../middleware/validation');

router.use(authMiddleware);

router.get('/', planController.getPlans);
router.post('/', validateCreatePlan, planController.createPlan);
router.post('/ai/polish', planAiController.polish);
router.post('/ai/questions', planAiController.questions);
router.post('/ai/outline', planAiController.outline);
router.post('/ai/image', planAiController.image);
router.post('/ai/image/status', planAiController.imageStatus);
router.get('/ai/image/history', planAiController.imageHistory);
router.delete('/ai/image/history/:taskId', planAiController.deleteImageHistory);
router.post('/ai/video', planAiController.video);
router.post('/ai/video/status', planAiController.videoStatus);
router.get('/ai/video/history', planAiController.videoHistory);
router.delete('/ai/video/history/:taskId', planAiController.deleteVideoHistory);
router.get('/:id/editor-bootstrap', editorController.getPlanEditorBootstrap);
router.get('/:id', planController.getPlan);
router.get('/:id/blocks', planController.getBlocks);
router.post('/:id/archive', planController.archivePlan);
router.post('/:id/blocks/reorder', planController.reorderBlocks);
router.put('/:id', validateUpdatePlan, planController.updatePlan);
router.delete('/:id', planController.deletePlan);

module.exports = router;

