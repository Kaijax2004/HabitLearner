const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const authMiddleware = require('../middleware/auth');
const { loginRateLimit, registerRateLimit, sendCodeRateLimit, verifyCodeRateLimit } = require('../middleware/security');
const {
  validateRegister,
  validateLogin,
  validateLoginWithCode,
  validateResetPassword,
  validateChangePassword
} = require('../middleware/validation');
const { decryptMiddleware } = require('../middleware/encryption');
const { iconUpload } = require('../utils/upload');

router.post('/register', registerRateLimit, decryptMiddleware, validateRegister, authController.register);
router.post('/login', loginRateLimit, decryptMiddleware, validateLogin, authController.login);
router.post('/login/code', verifyCodeRateLimit, validateLoginWithCode, authController.loginWithCode);
router.post('/send-code', sendCodeRateLimit, authController.sendVerifyCode);
router.post('/verify-code', verifyCodeRateLimit, authController.verifyCode);
router.post('/reset-password', verifyCodeRateLimit, decryptMiddleware, validateResetPassword, authController.resetPassword);
router.get('/username/check', authMiddleware.optional, authController.checkUsername);
router.get('/social/:type/start', loginRateLimit, authController.startSocialLogin);
router.post('/social/:type/link', authMiddleware, authController.startSocialLinkLogin);
router.post('/social/:type/unlink', authMiddleware, authController.startSocialUnlinkLogin);
router.get('/social/juhe/callback', authController.handleJuheCallback);
router.get('/social/juhe/callback/:state', authController.handleJuheCallback);
router.get('/social/native/config', authController.getNativeSocialConfig);
router.post('/social/native/:type', loginRateLimit, authMiddleware.optional, authController.nativeSocialLogin);
router.post('/social/native/:type/bind', loginRateLimit, authMiddleware, authController.nativeSocialBind);
router.post('/social/exchange', loginRateLimit, authController.exchangeSocialTicket);
router.post('/social/complete', authMiddleware.optional, authController.completeSocialProfile);
router.post('/email/bind/send-code', authMiddleware, sendCodeRateLimit, authController.sendEmailBindCode);
router.put('/email', authMiddleware, authController.bindEmail);
router.post('/email/unbind/send-code', authMiddleware, sendCodeRateLimit, authController.sendEmailUnbindCode);
router.delete('/email', authMiddleware, authController.unbindEmail);
router.post('/account/deletion/request', authMiddleware, decryptMiddleware, authController.requestAccountDeletion);
router.post('/account/deletion/cancel', authMiddleware, authController.cancelAccountDeletion);

router.get('/profile', authMiddleware, authController.getProfile);
router.put('/profile', authMiddleware, iconUpload.single('avatar'), authController.updateProfile);
router.put('/change-password', authMiddleware, decryptMiddleware, validateChangePassword, authController.changePassword);
router.post('/logout', authMiddleware, authController.logout);

module.exports = router;
