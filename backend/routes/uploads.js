const express = require('express');
const router = express.Router();
const uploadController = require('../controllers/uploadController');
const authMiddleware = require('../middleware/auth');
const { imageUpload, videoUpload, audioUpload, fileUpload } = require('../utils/upload');

router.use(authMiddleware);

router.post('/image', imageUpload.single('file'), uploadController.uploadImage);
router.post('/video', videoUpload.single('file'), uploadController.uploadVideo);
router.post('/audio', audioUpload.single('file'), uploadController.uploadAudio);
router.post('/file', fileUpload.single('file'), uploadController.uploadFile);

module.exports = router;

