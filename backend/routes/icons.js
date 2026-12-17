const express = require('express');
const router = express.Router();
const iconController = require('../controllers/iconController');
const authMiddleware = require('../middleware/auth');
const { uploadRateLimit } = require('../middleware/security');
const { iconUpload } = require('../utils/upload');

router.use(authMiddleware);

router.get('/', iconController.getIcons);
router.post('/', iconController.createTextIcon);
router.post('/upload', uploadRateLimit, iconUpload.single('file'), iconController.uploadIcon);
router.delete('/clear', iconController.clearIcons);
router.delete('/:id', iconController.deleteIcon);

module.exports = router;

