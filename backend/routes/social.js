const express = require('express');
const router = express.Router();
const socialController = require('../controllers/socialController');
const authMiddleware = require('../middleware/auth');
const adminMiddleware = require('../middleware/admin');

router.use(authMiddleware);

router.get('/settings', socialController.getSettings);
router.put('/settings', socialController.putSettings);
router.get('/overview', socialController.getOverview);
router.get('/contact', socialController.getContact);

router.post('/invites', socialController.createInvite);

// G-P0 关注模型 + 成长主页
router.get('/search', socialController.searchUser);
router.post('/follows', socialController.createFollow);
router.get('/follows', socialController.listFollowing);
router.get('/followers', socialController.listFollowers);
router.delete('/follows/:userId', socialController.deleteFollow);
router.delete('/followers/:userId', socialController.removeFollower);
router.post('/follow-requests/:id/approve', socialController.approveFollowRequest);
router.post('/follow-requests/:id/reject', socialController.rejectFollowRequest);
router.get('/profile/me', socialController.getMyProfile);
router.get('/profile/:username', socialController.getUserProfile);

router.post('/friends/request', socialController.createFriendRequest);
router.post('/friends/requests/:id/accept', socialController.acceptFriendRequest);
router.post('/friends/requests/:id/reject', socialController.rejectFriendRequest);
router.get('/friends', socialController.listFriends);
router.get('/friends/:userId/today', socialController.getFriendToday);
router.delete('/friends/:userId', socialController.deleteFriend);

router.get('/habits/visibility', socialController.listHabitVisibility);
router.put('/habits/:habitId/visibility', socialController.putHabitVisibility);

router.post('/pokes', socialController.createPoke);

router.get('/blocks', socialController.listBlocks);
router.post('/blocks', socialController.createBlock);
router.delete('/blocks/:userId', socialController.deleteBlock);

router.post('/rooms', socialController.createRoom);
router.get('/rooms', socialController.listRooms);
router.post('/rooms/join', socialController.joinRoom);
router.get('/rooms/:id', socialController.getRoom);
router.post('/rooms/:id/leave', socialController.leaveRoom);
router.post('/rooms/:id/kick', socialController.kickMember);
router.post('/rooms/:id/dissolve', socialController.dissolveRoom);
router.put('/rooms/:id/presence-settings', socialController.putPresenceSettings);
router.post('/rooms/:id/presence', socialController.postPresence);

router.post('/shares', socialController.createShare);
router.get('/shares', socialController.listShares);
router.delete('/shares/:id', socialController.deleteShare);
router.get('/shares/:id/comments', socialController.listComments);
router.post('/shares/:id/comments', socialController.createComment);
router.post('/shares/:id/react', socialController.reactShare);
router.delete('/comments/:id', socialController.deleteComment);
router.post('/comments/:id/resolve', socialController.resolveComment);
router.post('/comments/:id/pin', socialController.pinComment);

router.post('/reports', socialController.createReport);
router.get('/admin/reports', adminMiddleware, socialController.adminListReports);
router.post('/admin/reports/:id/handle', adminMiddleware, socialController.adminHandleReport);

router.get('/notifications', socialController.listNotifications);
router.post('/notifications/read', socialController.readNotifications);

module.exports = router;
