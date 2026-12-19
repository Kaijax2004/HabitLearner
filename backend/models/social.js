// 社交（S-P1a 好友互看 + S-P1b 共修房间）全部新表。
// 约束：sequelize.sync({force:false}) 无 alter，只能新增表，不能给存量表加列，
// 因此社交设置放新表 social_settings，不动 privacy_settings。
const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const id = () => ({ type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true });
const int = (allowNull = false, defaultValue) => ({
  type: DataTypes.INTEGER, allowNull, ...(defaultValue !== undefined ? { defaultValue } : {})
});
const bool = (defaultValue) => ({ type: DataTypes.BOOLEAN, allowNull: false, defaultValue });
const date = () => ({ type: DataTypes.DATE, allowNull: true });

// 社交与可见性设置（每用户一行，全部默认关/最严，戳默认开）
// G-P0：连续天数默认对互关好友可见（profileStreakAudience=mutual，老大拍板）；
// 本周成果默认不对外（profileWeeklyAudience=none），逐项授权后才下发。
const SocialSettings = sequelize.define('SocialSettings', {
  id: id(),
  user_id: { type: DataTypes.INTEGER, allowNull: false, unique: true },
  socialEnabled: bool(false),
  discoverable: bool(false),
  friendCheckinVisible: bool(false),
  showStreak: bool(false),
  pokeEnabled: bool(true),
  commentPolicy: { type: DataTypes.ENUM('audience', 'none'), allowNull: false, defaultValue: 'audience' },
  privateAccount: bool(false),
  followNotifyMuted: bool(false),
  profileStreakAudience: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'mutual' },
  profileWeeklyAudience: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none' },
  // G-P2：属性雷达/成就墙授权开关（默认不公开，逐项授权后才下发）
  profileRadarAudience: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none' },
  profileAchievementsAudience: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none' }
}, { tableName: 'social_settings' });

// G-P0 关注关系（有向，关系唯一事实源）：互关 = 好友。
// status=removed 保留行：cooldown_until 记「被移除关注者/私密拒绝」后的 7 天冷静期。
const Follow = sequelize.define('Follow', {
  id: id(),
  follower_id: int(),
  followee_id: int(),
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' },
  source: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'search' },
  cooldown_until: date()
}, {
  tableName: 'follows',
  indexes: [
    { unique: true, fields: ['follower_id', 'followee_id'] },
    { fields: ['followee_id', 'status'] },
    { fields: ['follower_id', 'status'] }
  ]
});

// 私密账号关注请求（批准后才生成 follows 行）
const FollowRequest = sequelize.define('FollowRequest', {
  id: id(),
  from_id: int(),
  to_id: int(),
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
  source: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'search' },
  expire_at: date()
}, {
  tableName: 'follow_requests',
  indexes: [
    { fields: ['to_id', 'status'] },
    { fields: ['from_id', 'status'] }
  ]
});

// 双向好友单行存储：user_low_id < user_high_id
const Friendship = sequelize.define('Friendship', {
  id: id(),
  user_low_id: int(),
  user_high_id: int(),
  status: { type: DataTypes.ENUM('active', 'removed'), allowNull: false, defaultValue: 'active' },
  migrated_at: date()
}, {
  tableName: 'friendships',
  indexes: [
    { unique: true, fields: ['user_low_id', 'user_high_id'] },
    { fields: ['user_high_id', 'status'] }
  ]
});

const FriendRequest = sequelize.define('FriendRequest', {
  id: id(),
  from_id: int(),
  to_id: int(),
  message: { type: DataTypes.STRING(200), allowNull: true },
  status: { type: DataTypes.ENUM('pending', 'accepted', 'rejected', 'expired'), allowNull: false, defaultValue: 'pending' },
  source: { type: DataTypes.ENUM('search', 'invite_code', 'invite_link'), allowNull: false, defaultValue: 'search' },
  expire_at: date(),
  migrated_at: date()
}, {
  tableName: 'friend_requests',
  indexes: [
    { fields: ['to_id', 'status'] },
    { fields: ['from_id', 'status'] },
    { fields: ['from_id', 'to_id', 'createdAt'] }
  ]
});

// 邀请码只存哈希
const SocialInvite = sequelize.define('SocialInvite', {
  id: id(),
  owner_id: int(),
  type: { type: DataTypes.ENUM('friend', 'room'), allowNull: false },
  room_id: int(true),
  code_hash: { type: DataTypes.STRING(128), allowNull: false, unique: true },
  max_uses: int(false, 1),
  used_count: int(false, 0),
  expire_at: date(),
  revoked_at: date()
}, {
  tableName: 'social_invites',
  indexes: [{ fields: ['owner_id', 'type'] }]
});

const UserBlock = sequelize.define('UserBlock', {
  id: id(),
  blocker_id: int(),
  blocked_id: int()
}, {
  tableName: 'user_blocks',
  indexes: [
    { unique: true, fields: ['blocker_id', 'blocked_id'] },
    { fields: ['blocked_id'] }
  ]
});

// 逐习惯可见性授权：audience=friend 好友互看 / room 共修房间
const HabitVisibility = sequelize.define('HabitVisibility', {
  id: id(),
  user_id: int(),
  habit_id: int(),
  audience: { type: DataTypes.STRING(20), allowNull: false }, // friend|room|follower
  showStreak: bool(false),
  showEvidence: bool(false),
  evidenceTypes: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  showSelfNote: bool(true)
}, {
  tableName: 'habit_visibility',
  indexes: [
    { unique: true, fields: ['habit_id', 'audience'] },
    { fields: ['user_id', 'audience'] }
  ]
});

// 戳鼓励：唯一键即每日限额（每种每天 1 次），预设文案无自由文本
const Poke = sequelize.define('Poke', {
  id: id(),
  from_id: int(),
  to_id: int(),
  kind: { type: DataTypes.ENUM('remind', 'cheer'), allowNull: false },
  preset_code: { type: DataTypes.STRING(40), allowNull: false },
  poke_date: { type: DataTypes.DATEONLY, allowNull: false },
  read_at: date()
}, {
  tableName: 'pokes',
  indexes: [
    { unique: true, fields: ['from_id', 'to_id', 'kind', 'poke_date'] },
    { fields: ['to_id', 'poke_date'] }
  ]
});

const Room = sequelize.define('Room', {
  id: id(),
  owner_id: int(),
  name: { type: DataTypes.STRING(60), allowNull: false },
  habit_template: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  cycle_days: int(true),
  max_members: int(false, 12),
  join_approval: bool(false),
  status: { type: DataTypes.ENUM('active', 'dissolved'), allowNull: false, defaultValue: 'active' }
}, {
  tableName: 'rooms',
  indexes: [{ fields: ['owner_id', 'status'] }]
});

const RoomMember = sequelize.define('RoomMember', {
  id: id(),
  room_id: int(),
  user_id: int(),
  role: { type: DataTypes.ENUM('owner', 'member'), allowNull: false, defaultValue: 'member' },
  habit_id: int(true),
  show_streak: bool(false),
  show_presence: bool(false),
  status: { type: DataTypes.ENUM('active', 'left', 'kicked', 'pending'), allowNull: false, defaultValue: 'active' }
}, {
  tableName: 'room_members',
  indexes: [
    { unique: true, fields: ['room_id', 'user_id'] },
    { fields: ['user_id', 'status'] }
  ]
});

// 同修在场临时态：心跳续期，expires_at 过期即视为未显示，不建历史
const RoomPresence = sequelize.define('RoomPresence', {
  id: id(),
  room_id: int(),
  user_id: int(),
  started_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  last_heartbeat_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  visible: bool(true),
  expires_at: { type: DataTypes.DATE, allowNull: false }
}, {
  tableName: 'room_presence',
  indexes: [
    { unique: true, fields: ['room_id', 'user_id'] },
    { fields: ['room_id', 'expires_at'] }
  ]
});

// 分享快照（成就卡/周报/笔记片段）：冻结副本，作者可撤回
const Share = sequelize.define('Share', {
  id: id(),
  author_id: int(),
  type: { type: DataTypes.ENUM('achievement', 'weekly', 'note_snippet'), allowNull: false },
  title: { type: DataTypes.STRING(200), allowNull: false },
  body_snapshot: { type: DataTypes.TEXT, allowNull: false },
  source_ref: { type: DataTypes.STRING(200), allowNull: true },
  comment_enabled: bool(true),
  // G-P1 成果卡署名链：方案来自哪个模板/作者（再分享自动标注）
  source_template_id: int(true),
  source_author_id: int(true),
  expire_at: date(),
  revoked_at: date()
}, {
  tableName: 'shares',
  indexes: [{ fields: ['author_id', 'createdAt'] }]
});

const ShareAudience = sequelize.define('ShareAudience', {
  id: id(),
  share_id: int(),
  audience_type: { type: DataTypes.STRING(20), allowNull: false }, // friend_all|follower_all|room|user
  audience_id: int(true)
}, {
  tableName: 'share_audiences',
  indexes: [
    { fields: ['share_id'] },
    { fields: ['audience_type', 'audience_id'] }
  ]
});

const ShareComment = sequelize.define('ShareComment', {
  id: id(),
  share_id: int(),
  author_id: int(),
  kind: { type: DataTypes.ENUM('comment', 'question'), allowNull: false, defaultValue: 'comment' },
  body: { type: DataTypes.TEXT, allowNull: false },
  is_pinned: bool(false),
  resolved_at: date(),
  deleted_at: date()
}, {
  tableName: 'share_comments',
  indexes: [
    { fields: ['share_id', 'createdAt'] },
    { fields: ['author_id', 'createdAt'] }
  ]
});

// 「有收获」单一反应
const ShareReaction = sequelize.define('ShareReaction', {
  id: id(),
  share_id: int(),
  user_id: int(),
  kind: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'learned' }
}, {
  tableName: 'share_reactions',
  indexes: [{ unique: true, fields: ['share_id', 'user_id'] }]
});

const Report = sequelize.define('Report', {
  id: id(),
  reporter_id: int(),
  target_type: { type: DataTypes.ENUM('share', 'comment', 'room', 'user', 'template', 'message'), allowNull: false },
  target_id: int(),
  category: { type: DataTypes.STRING(40), allowNull: false },
  detail: { type: DataTypes.TEXT, allowNull: true },
  evidence_snapshot: { type: DataTypes.JSON, allowNull: true },
  status: { type: DataTypes.ENUM('pending', 'handled', 'dismissed'), allowNull: false, defaultValue: 'pending' },
  handled_by: int(true),
  handled_at: date(),
  result: { type: DataTypes.STRING(40), allowNull: true }
}, {
  tableName: 'reports',
  indexes: [
    { fields: ['status', 'createdAt'] },
    { fields: ['reporter_id', 'target_type', 'target_id'] }
  ]
});

const SocialSanction = sequelize.define('SocialSanction', {
  id: id(),
  user_id: int(),
  type: { type: DataTypes.ENUM('mute_social', 'ban_social'), allowNull: false },
  until_at: date(),
  reason: { type: DataTypes.STRING(200), allowNull: true },
  operator_id: int(true)
}, {
  tableName: 'social_sanctions',
  indexes: [{ fields: ['user_id', 'type'] }]
});

const SocialNotification = sequelize.define('SocialNotification', {
  id: id(),
  user_id: int(),
  type: { type: DataTypes.STRING(40), allowNull: false },
  payload: { type: DataTypes.JSON, allowNull: true },
  read_at: date()
}, {
  tableName: 'social_notifications',
  indexes: [{ fields: ['user_id', 'read_at', 'createdAt'] }]
});

// 审计日志留存（合规：处置记录/日志留存）
const SocialAuditLog = sequelize.define('SocialAuditLog', {
  id: id(),
  actor_id: int(true),
  action: { type: DataTypes.STRING(60), allowNull: false },
  target_type: { type: DataTypes.STRING(40), allowNull: true },
  target_id: int(true),
  detail: { type: DataTypes.JSON, allowNull: true }
}, {
  tableName: 'social_audit_logs',
  indexes: [
    { fields: ['actor_id', 'createdAt'] },
    { fields: ['target_type', 'target_id'] }
  ]
});

// ================= G-P1 模板分享闭环 =================
// 活模板：structure_json 只存脱敏后的相对结构（相对时段+偏移、习惯定义、计划块结构），
// 不存具体日期/个人笔记正文/收集箱内容。audience: mutual|follower|users|room
const Template = sequelize.define('Template', {
  id: id(),
  author_id: int(),
  title: { type: DataTypes.STRING(100), allowNull: false },
  description: { type: DataTypes.STRING(500), allowNull: true },
  structure_json: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  version: int(false, 1),
  audience: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'mutual' },
  audience_ids: { type: DataTypes.JSON, allowNull: true },
  room_id: int(true),
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' } // active|delisted
}, {
  tableName: 'templates',
  indexes: [{ fields: ['author_id', 'status'] }]
});

// 导入记录 = 回流聚合源；唯一键防重复导入刷量，自导入不计回流（聚合时排除作者）
const TemplateUse = sequelize.define('TemplateUse', {
  id: id(),
  template_id: int(),
  user_id: int(),
  adapted_json: { type: DataTypes.JSON, allowNull: true },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active' }, // active|paused|abandoned
  started_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  last_active_at: date(),
  thanked_at: date() // 点「感谢作者」才实名，默认只进匿名聚合
}, {
  tableName: 'template_uses',
  indexes: [
    { unique: true, fields: ['template_id', 'user_id'] },
    { fields: ['user_id', 'status'] }
  ]
});

const TemplateFavorite = sequelize.define('TemplateFavorite', {
  id: id(),
  user_id: int(),
  template_id: int()
}, {
  tableName: 'template_favorites',
  indexes: [
    { unique: true, fields: ['user_id', 'template_id'] },
    { fields: ['template_id'] }
  ]
});

// ================= G-P1 消息模块（私聊仅互关，轮询一期） =================
// direct 会话两人唯一：user_low_id < user_high_id
const Conversation = sequelize.define('Conversation', {
  id: id(),
  type: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'direct' },
  user_low_id: int(),
  user_high_id: int(),
  room_id: int(true),
  last_message_id: int(true),
  last_message_at: date()
}, {
  tableName: 'conversations',
  indexes: [
    { unique: true, fields: ['user_low_id', 'user_high_id'] },
    { fields: ['user_high_id', 'last_message_at'] }
  ]
});

// 置顶/免打扰/未读/删会话都是成员级状态
const ConversationMember = sequelize.define('ConversationMember', {
  id: id(),
  conversation_id: int(),
  user_id: int(),
  pinned_at: date(),
  muted: bool(false),
  last_read_message_id: int(true),
  cleared_at: date(),
  hidden: bool(false)
}, {
  tableName: 'conversation_members',
  indexes: [
    { unique: true, fields: ['conversation_id', 'user_id'] },
    { fields: ['user_id'] }
  ]
});

// kind: text|card|poke|system|voice；card 引用 shares 快照或 templates（撤回/下架后显已失效）
// 明文存服务端（非端到端加密，协议明示）；client_msg_id 幂等防重试重复
// voice（v1.8.5）：音频存 R2 私有桶/本地私有目录，只存相对 key，播放走鉴权代理；
// transcript 为 BYOK 转写缓存，transcript_status: none|done|blocked|failed
// （blocked=转写命中内容过滤，不存原文、不展示，只标记+审计）
const Message = sequelize.define('Message', {
  id: id(),
  conversation_id: int(),
  sender_id: int(),
  kind: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'text' },
  body: { type: DataTypes.TEXT, allowNull: true },
  share_id: int(true),
  template_id: int(true),
  preset_code: { type: DataTypes.STRING(40), allowNull: true },
  client_msg_id: { type: DataTypes.STRING(64), allowNull: true },
  audio_storage: { type: DataTypes.STRING(20), allowNull: true },
  audio_key: { type: DataTypes.STRING(500), allowNull: true },
  audio_mime: { type: DataTypes.STRING(80), allowNull: true },
  audio_size: int(true),
  duration_sec: int(true),
  transcript: { type: DataTypes.TEXT, allowNull: true },
  transcript_status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none' },
  transcript_at: date(),
  recalled_at: date()
}, {
  tableName: 'messages',
  indexes: [
    { fields: ['conversation_id', 'id'] },
    { unique: true, fields: ['sender_id', 'client_msg_id'] },
    { fields: ['sender_id', 'createdAt'] }
  ]
});

// ================= G-P2 画像（雷达不建表实时聚合；成就解锁/人生清单/成果卡收藏建表） =================
// 系统成就定义在服务端目录（socialController ACHIEVEMENTS，版本化），这里只存解锁记录
const UserAchievement = sequelize.define('UserAchievement', {
  id: id(),
  user_id: int(),
  code: { type: DataTypes.STRING(60), allowNull: false },
  unlocked_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  metric_value: int(true) // 解锁时指标快照（证据行）
}, {
  tableName: 'user_achievements',
  indexes: [
    { unique: true, fields: ['user_id', 'code'] },
    { fields: ['user_id', 'unlocked_at'] }
  ]
});

// 自定义人生清单：用户自写目标，勾选完成；对外只在成就墙授权后显已完成标题+进度
const LifeListItem = sequelize.define('LifeListItem', {
  id: id(),
  user_id: int(),
  title: { type: DataTypes.STRING(80), allowNull: false },
  note: { type: DataTypes.STRING(200), allowNull: true },
  target_date: { type: DataTypes.DATEONLY, allowNull: true },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'todo' }, // todo|done
  done_at: date(),
  sort_order: int(false, 0)
}, {
  tableName: 'life_list_items',
  indexes: [{ fields: ['user_id', 'status', 'sort_order'] }]
});

// 成果卡收藏（收藏页签 = 模板收藏 + 成果卡收藏，仅自己可见）
const ShareFavorite = sequelize.define('ShareFavorite', {
  id: id(),
  user_id: int(),
  share_id: int()
}, {
  tableName: 'share_favorites',
  indexes: [
    { unique: true, fields: ['user_id', 'share_id'] },
    { fields: ['share_id'] }
  ]
});

module.exports = {
  SocialSettings,
  Follow,
  FollowRequest,
  Friendship,
  FriendRequest,
  SocialInvite,
  UserBlock,
  HabitVisibility,
  Poke,
  Room,
  RoomMember,
  RoomPresence,
  Share,
  ShareAudience,
  ShareComment,
  ShareReaction,
  Report,
  SocialSanction,
  SocialNotification,
  SocialAuditLog,
  Template,
  TemplateUse,
  TemplateFavorite,
  Conversation,
  ConversationMember,
  Message,
  UserAchievement,
  LifeListItem,
  ShareFavorite
};
