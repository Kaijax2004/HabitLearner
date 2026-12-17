const express = require('express');
const editorController = require('../controllers/editorController');
const authMiddleware = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

router.get('/pages/tree', editorController.getPageTree);
router.get('/pages', editorController.listPages);
router.post('/pages', editorController.createPage);
router.get('/plans/:planId/editor-bootstrap', editorController.getPlanEditorBootstrap);
router.get('/plans/:planId/document', editorController.getPlanDocument);
router.get('/pages/:id/blocks', editorController.listBlocks);
router.post('/pages/:id/blocks', editorController.createBlock);
router.post('/pages/:id/reorder', editorController.reorderPages);
router.put('/pages/:id/properties', editorController.updateProperties);
router.get('/pages/:id/database-views', editorController.listDatabaseViews);
router.get('/pages/:id', editorController.getPage);
router.put('/pages/:id', editorController.updatePage);
router.delete('/pages/:id', editorController.deletePage);
router.post('/blocks/:id/reorder', editorController.reorderBlocks);
router.put('/blocks/:id', editorController.updateBlock);
router.delete('/blocks/:id', editorController.deleteBlock);
router.post('/database-views', editorController.createDatabaseView);
router.put('/database-views/:id', editorController.updateDatabaseView);

module.exports = router;
