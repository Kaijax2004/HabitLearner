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
router.get('/profile/me/preview', socialController.previewMyProfile);
router.post('/profile/me/life-list', socialController.createLifeListItem);
router.put('/profile/me/life-list/:id', socialController.updateLifeListItem);
router.delete('/profile/me/life-list/:id', socialController.deleteLifeListItem);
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
router.post('/shares/:id/favorite', socialController.favoriteShare);
router.delete('/shares/:id/favorite', socialController.unfavoriteShare);
router.get('/shares/:id/comments', socialController.listComments);
router.post('/shares/:id/comments', socialController.createComment);
router.post('/shares/:id/react', socialController.reactShare);
router.delete('/comments/:id', socialController.deleteComment);
router.post('/comments/:id/resolve', socialController.resolveComment);
router.post('/comments/:id/pin', socialController.pinComment);

router.post('/reports', socialController.createReport);
router.get('/admin/reports', adminMiddleware, socialController.adminListReports);
router.post('/admin/reports/:id/handle', adminMiddleware, socialController.adminHandleReport);

// G-P1 模板分享闭环
router.post('/templates/preview', socialController.previewTemplate);
router.post('/templates', socialController.createTemplate);
router.get('/templates/mine', socialController.listMyTemplates);
router.get('/templates/mine/stats', socialController.myTemplateStats);
router.get('/templates/mine/uses', socialController.listMyTemplateUses);
router.get('/templates/favorites', socialController.listFavoriteTemplates);
router.get('/templates/by-user/:userId', socialController.listUserTemplates);
router.get('/templates/:id', socialController.getTemplate);
router.post('/templates/:id/delist', socialController.delistTemplate);
router.post('/templates/:id/favorite', socialController.favoriteTemplate);
router.delete('/templates/:id/favorite', socialController.unfavoriteTemplate);
router.post('/templates/:id/adapt-preview', socialController.adaptPreviewTemplate);
router.post('/templates/:id/import', socialController.importTemplate);
router.post('/templates/:id/thank', socialController.thankTemplate);

// G-P1 消息模块（通知聚合 + 会话 + 私聊仅互关，轮询）
router.get('/messages/conversations', socialController.listConversations);
router.post('/messages/conversations', socialController.openConversation);
router.get('/messages/unread', socialController.messagesUnread);
router.post('/messages/share-to', socialController.shareToFriend);
router.get('/messages/conversations/:id/messages', socialController.listMessages);
router.post('/messages/conversations/:id/messages', socialController.sendMessage);
router.post('/messages/conversations/:id/read', socialController.readConversation);
router.put('/messages/conversations/:id/pin', socialController.pinConversation);
router.put('/messages/conversations/:id/mute', socialController.muteConversation);
router.delete('/messages/conversations/:id', socialController.deleteConversation);
router.post('/messages/:id/recall', socialController.recallMessage);
// v1.8.5 私聊语音：鉴权播放代理 + BYOK 转文字（缓存）
router.get('/messages/:id/audio', socialController.getMessageAudio);
router.post('/messages/:id/transcribe', socialController.transcribeMessage);

router.get('/notifications', socialController.listNotifications);
router.post('/notifications/read', socialController.readNotifications);

module.exports = router;
