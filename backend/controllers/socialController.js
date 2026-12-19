// 社交后端 S-P1a（好友互看+成果卡+戳）+ S-P1b（共修房间+同修在场）+ 评论请教合规。
// 可见性服务端裁决四层：拉黑 → 关系 → 授权（总开关/互看/逐习惯/逐证据类型）→ 受众。
// 未授权证据响应体不含证据字段；证据服务端聚合当日行为数据生成，客户端不可提交。
const crypto = require('crypto');
const { Op } = require('sequelize');
const {
  User, Habit, HabitCheckIn, PomodoroSession, ReviewCard, ScheduleBlock, QuickCapture, WorkspacePage
} = require('../models');
const {
  SocialSettings, Follow, FollowRequest, Friendship, FriendRequest, SocialInvite, UserBlock,
  HabitVisibility, Poke, Room, RoomMember, RoomPresence,
  Share, ShareAudience, ShareComment, ShareReaction,
  Report, SocialSanction, SocialNotification, SocialAuditLog,
  Template, TemplateUse, TemplateFavorite,
  Conversation, ConversationMember, Message,
  UserAchievement, LifeListItem, ShareFavorite
} = require('../models/social');
const { success, badRequest, forbidden, notFound, conflict } = require('../utils/response');
const { checkContent } = require('../utils/contentFilter');
const {
  MAX_VOICE_BYTES, MAX_VOICE_SECONDS, VOICE_MIMES,
  saveVoiceAudio, readVoiceAudio, deleteVoiceAudio
} = require('../utils/voiceMessageStorage');
const { transcribeAudio } = require('../utils/voiceTranscribe');
const { todayKey, weekRange, addDays, dayStartUtc, dayEndUtc, dayKey, tzHour } = require('../utils/time');
const Logger = require('../utils/logger');

const CONTACT = 'support@habitlearner.cn';
const EVIDENCE_TYPES = ['focus', 'review', 'note', 'plan'];
const POKE_PRESETS = {
  rush: '冲', steady: '今天稳了', rescue: '捞你一把', cheer: '加油', great: '太强了'
};
const REPORT_CATEGORIES = {
  harassment: 'harassment', spam: 'spam', illegal: 'illegal', impersonation: 'impersonation', other: 'other',
  '骚扰': 'harassment', '广告引流': 'spam', '违规内容': 'illegal', '冒充': 'impersonation', '其他': 'other'
};

const h = (fn) => async (req, res, next) => {
  try { return await fn(req, res, next); } catch (e) { return next(e); }
};
const clampInt = (v, min, max, dflt) => {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return dflt;
  return Math.min(max, Math.max(min, n));
};
const asBool = (v, dflt = false) => (v === undefined || v === null ? dflt : Boolean(v));

// 自由文本过敏感词过滤；命中直接回 400 并返回 false
const passFilter = (res, ...texts) => {
  for (const t of texts) {
    if (t === undefined || t === null || t === '') continue;
    const r = checkContent(t);
    if (!r.ok) { badRequest(res, r.reason); return false; }
  }
  return true;
};

const getSettings = async (userId) => {
  const [row] = await SocialSettings.findOrCreate({ where: { user_id: userId }, defaults: { user_id: userId } });
  return row;
};
const PROFILE_AUDIENCES = ['none', 'mutual', 'follower'];
const settingsPayload = (s) => ({
  socialEnabled: Boolean(s.socialEnabled),
  discoverable: Boolean(s.discoverable),
  friendCheckinVisible: Boolean(s.friendCheckinVisible),
  showStreak: Boolean(s.showStreak),
  pokeEnabled: Boolean(s.pokeEnabled),
  commentPolicy: s.commentPolicy || 'audience',
  privateAccount: Boolean(s.privateAccount),
  followNotifyMuted: Boolean(s.followNotifyMuted),
  // 连续天数默认对互关好友可见（老大拍板）；本周成果默认不对外
  profileStreakAudience: PROFILE_AUDIENCES.includes(s.profileStreakAudience) ? s.profileStreakAudience : 'mutual',
  profileWeeklyAudience: PROFILE_AUDIENCES.includes(s.profileWeeklyAudience) ? s.profileWeeklyAudience : 'none',
  profileRadarAudience: PROFILE_AUDIENCES.includes(s.profileRadarAudience) ? s.profileRadarAudience : 'none',
  profileAchievementsAudience: PROFILE_AUDIENCES.includes(s.profileAchievementsAudience) ? s.profileAchievementsAudience : 'none'
});

const notify = (userId, type, payload) =>
  SocialNotification.create({ user_id: userId, type, payload }).catch((e) => Logger.warn('social notify failed', { error: e.message }));
const audit = (actorId, action, targetType, targetId, detail) =>
  SocialAuditLog.create({ actor_id: actorId, action, target_type: targetType, target_id: targetId, detail }).catch((e) => Logger.warn('social audit failed', { error: e.message }));

// 展示以昵称为主 + @username；昵称可重名，username 唯一
const publicUser = (u) => (u ? {
  userId: u.id, nickname: u.nickname || u.username || '', avatar: u.avatar || null,
  username: u.username || null, signature: u.signature || null
} : null);
const usersByIds = async (ids) => {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return new Map();
  const rows = await User.findAll({ where: { id: { [Op.in]: uniq } }, attributes: ['id', 'nickname', 'avatar', 'username', 'signature'] });
  return new Map(rows.map((u) => [u.id, u]));
};

// ---- 处罚（禁言/封社交） ----
const activeSanctions = async (userId) => {
  const rows = await SocialSanction.findAll({ where: { user_id: userId } });
  const now = Date.now();
  return rows.filter((r) => !r.until_at || new Date(r.until_at).getTime() > now);
};
const isBanned = async (userId) => (await activeSanctions(userId)).some((r) => r.type === 'ban_social');
// 写操作闸门：封社交全拦，禁言拦发言类。返回 true 表示已拦截（响应已发出）
const guardWrite = async (req, res, { speech = false } = {}) => {
  const sanctions = await activeSanctions(req.userId);
  if (sanctions.some((r) => r.type === 'ban_social')) {
    forbidden(res, `社交功能已被封禁，如需申诉请联系 ${CONTACT}`);
    return true;
  }
  if (speech && sanctions.some((r) => r.type === 'mute_social')) {
    forbidden(res, `你已被禁言，暂时不能发言，如需申诉请联系 ${CONTACT}`);
    return true;
  }
  return false;
};
const guardSocialOn = async (req, res) => {
  const s = await getSettings(req.userId);
  if (!s.socialEnabled) { forbidden(res, '请先开启社交'); return true; }
  return false;
};
const isNewAccount = (user) => user && user.createdAt && (Date.now() - new Date(user.createdAt).getTime() < 24 * 3600 * 1000);

// ---- 关系（G-P0 关注模型：follows 为唯一事实源，互关 = 好友） ----
const pairOf = (a, b) => (a < b ? [a, b] : [b, a]);
const followRow = (followerId, followeeId) =>
  Follow.findOne({ where: { follower_id: followerId, followee_id: followeeId } });
const isFollowing = async (followerId, followeeId) => {
  const row = await followRow(followerId, followeeId);
  return Boolean(row && row.status === 'active');
};
const areFriends = async (a, b) => {
  if (a === b) return false;
  const [ab, ba] = await Promise.all([isFollowing(a, b), isFollowing(b, a)]);
  return ab && ba;
};
const followingIds = async (userId) => {
  const rows = await Follow.findAll({ where: { follower_id: userId, status: 'active' }, attributes: ['followee_id'] });
  return rows.map((r) => r.followee_id);
};
const followerIds = async (userId) => {
  const rows = await Follow.findAll({ where: { followee_id: userId, status: 'active' }, attributes: ['follower_id'] });
  return rows.map((r) => r.follower_id);
};
const friendIds = async (userId) => {
  const [following, followers] = await Promise.all([followingIds(userId), followerIds(userId)]);
  const followerSet = new Set(followers);
  return following.filter((id) => followerSet.has(id));
};
const relationCounts = async (userId) => {
  const [following, followers] = await Promise.all([followingIds(userId), followerIds(userId)]);
  const followerSet = new Set(followers);
  return {
    following: following.length,
    followers: followers.length,
    friends: following.filter((id) => followerSet.has(id)).length
  };
};
// viewer 相对 target 的关系层级
const relationOf = async (viewerId, targetId) => {
  if (viewerId === targetId) return 'self';
  const [iFollow, followsMe] = await Promise.all([
    isFollowing(viewerId, targetId), isFollowing(targetId, viewerId)
  ]);
  if (iFollow && followsMe) return 'mutual';
  if (iFollow) return 'following';
  if (followsMe) return 'follower';
  return 'stranger';
};
const blockedPair = async (a, b) => {
  const row = await UserBlock.findOne({
    where: { [Op.or]: [{ blocker_id: a, blocked_id: b }, { blocker_id: b, blocked_id: a }] }
  });
  return Boolean(row);
};
const ensureFollow = async (followerId, followeeId, source = 'search') => {
  const [row] = await Follow.findOrCreate({
    where: { follower_id: followerId, followee_id: followeeId },
    defaults: { follower_id: followerId, followee_id: followeeId, status: 'active', source }
  });
  if (row.status !== 'active') {
    row.status = 'active'; row.source = source; row.cooldown_until = null;
    await row.save();
  }
  return row;
};
const removeFollowRow = async (followerId, followeeId, { cooldownDays = 0 } = {}) => {
  const row = await followRow(followerId, followeeId);
  if (!row || row.status !== 'active') return false;
  row.status = 'removed';
  row.cooldown_until = cooldownDays ? new Date(Date.now() + cooldownDays * 86400000) : null;
  await row.save();
  return true;
};
// 旧 makeFriends 语义保留给邀请码宽限/旧接口：双向关注
const makeFriends = async (a, b) => {
  await ensureFollow(a, b, 'invite_grace');
  await ensureFollow(b, a, 'invite_grace');
};

// ---- 证据生成（服务端聚合当日数据，整包下发，不可客户端提交） ----
const buildEvidence = async (userId, authorizedTypes) => {
  const types = EVIDENCE_TYPES.filter((t) => authorizedTypes.includes(t));
  if (!types.length) return [];
  const today = todayKey();
  const out = [];
  if (types.includes('focus')) {
    const sessions = await PomodoroSession.findAll({
      where: {
        user_id: userId, status: 'completed',
        started_at: { [Op.between]: [dayStartUtc(today), dayEndUtc(today)] }
      },
      attributes: ['focus_duration_minutes', 'completed_pomodoros']
    });
    let minutes = 0; let rounds = 0;
    for (const s of sessions) {
      minutes += (Number(s.focus_duration_minutes) || 0) * (Number(s.completed_pomodoros) || 0);
      rounds += Number(s.completed_pomodoros) || 0;
    }
    minutes = Math.min(minutes, 720); // 单日计入上限 12 小时
    if (minutes >= 10) out.push({ type: 'focus', label: `专注 ${minutes} 分钟 · ${rounds} 轮`, value: minutes });
  }
  if (types.includes('review')) {
    const cards = await ReviewCard.findAll({
      where: { user_id: userId, last_review_date: today },
      attributes: ['review_count', 'correct_count', 'review_history']
    });
    let total = 0; let correct = 0; let approx = false;
    for (const c of cards) {
      const hist = Array.isArray(c.review_history) ? c.review_history : [];
      const todays = hist.filter((e) => e && String(e.date || '').slice(0, 10) === today);
      for (const e of todays) {
        total += 1;
        if (e.correct === true || (e.grade && e.grade !== 'again')) correct += 1;
      }
    }
    if (total === 0 && cards.length) {
      // 无今日作答历史：用累计计数近似，label 明示近似口径
      approx = true;
      for (const c of cards) { total += Number(c.review_count) || 0; correct += Number(c.correct_count) || 0; }
    }
    if (total > 0) {
      const pct = total >= 5 ? `（${Math.round((correct / total) * 100)}%）` : '';
      out.push({
        type: 'review',
        label: `复习 ${total} 题 · 答对 ${correct}${pct}${approx ? '（累计近似）' : ''}`,
        value: total
      });
    }
  }
  if (types.includes('plan')) {
    const n = await ScheduleBlock.count({
      where: { user_id: userId, scheduled_date: today, status: 'completed' }
    });
    if (n > 0) out.push({ type: 'plan', label: `完成计划块 ${n} 个`, value: n });
  }
  // note（笔记字数）暂无修订级数据源，不生成证据，不假装有数据
  return out;
};

// 某用户对某受众（friend/room）可见的今日成果卡。调用前需已过拉黑+关系层。
const cardsForUser = async (ownerId, audience) => {
  const settings = await getSettings(ownerId);
  if (!settings.socialEnabled) return [];
  if (audience === 'friend' && !settings.friendCheckinVisible) return [];
  // follower 受众：逐习惯授权本身即 opt-in，不再叠加好友互看总闸
  if (await isBanned(ownerId)) return [];
  const visRows = await HabitVisibility.findAll({ where: { user_id: ownerId, audience } });
  if (!visRows.length) return [];
  const habits = await Habit.findAll({
    where: { id: { [Op.in]: visRows.map((v) => v.habit_id) }, user_id: ownerId }
  });
  const habitById = new Map(habits.map((hb) => [hb.id, hb]));
  const today = todayKey();
  const { startDate } = weekRange(today);
  const last7Start = addDays(today, -6);
  const rangeStart = startDate < last7Start ? startDate : last7Start;
  const checkins = await HabitCheckIn.findAll({
    where: {
      habit_id: { [Op.in]: habits.map((hb) => hb.id) },
      date: { [Op.between]: [rangeStart, today] }
    },
    attributes: ['habit_id', 'date', 'comment_title', 'comment_content']
  });
  const byHabit = new Map();
  for (const c of checkins) {
    const d = String(c.date).slice(0, 10);
    if (!byHabit.has(c.habit_id)) byHabit.set(c.habit_id, new Map());
    byHabit.get(c.habit_id).set(d, c);
  }
  // 证据按授权类型并集算一次，再逐习惯按其授权过滤（整包：授权哪类下发哪类）
  const unionTypes = [...new Set(visRows.filter((v) => v.showEvidence)
    .flatMap((v) => (Array.isArray(v.evidenceTypes) ? v.evidenceTypes : [])))];
  const allEvidence = unionTypes.length ? await buildEvidence(ownerId, unionTypes) : [];

  const cards = [];
  for (const v of visRows) {
    const habit = habitById.get(v.habit_id);
    if (!habit) continue;
    const days = byHabit.get(habit.id) || new Map();
    const todayCheckin = days.get(today);
    const authorized = v.showEvidence && Array.isArray(v.evidenceTypes) ? v.evidenceTypes : [];
    const evidence = allEvidence.filter((e) => authorized.includes(e.type));
    const card = {
      habitId: habit.id,
      habitName: habit.name,
      icon: habit.icon || null,
      checkedToday: Boolean(todayCheckin),
      tier: evidence.length ? 'evidence' : 'self',
      weekDone: [...days.keys()].filter((d) => d >= startDate && d <= today).length,
      weekTarget: habit.frequency === 'weekly' ? (Number(habit.target) || 1) : 7,
      last7: Array.from({ length: 7 }, (_, i) => days.has(addDays(last7Start, i)))
    };
    if (evidence.length) card.evidence = evidence;
    if (v.showSelfNote && todayCheckin) {
      const note = String(todayCheckin.comment_content || todayCheckin.comment_title || '').trim();
      if (note && checkContent(note).ok) card.selfNote = note;
    }
    const streakAllowed = v.showStreak && (audience !== 'friend' || settings.showStreak);
    if (streakAllowed) card.streak = Number(habit.streak) || 0;
    cards.push(card);
  }
  return cards;
};

const friendSummary = async (viewerId, fid, userMap) => {
  const cards = await cardsForUser(fid, 'friend');
  return {
    ...publicUser(userMap.get(fid)),
    todayDone: cards.filter((c) => c.checkedToday).length,
    todayTotal: cards.length,
    hasEvidence: cards.some((c) => c.tier === 'evidence')
  };
};

const requestPayload = (r, userMap, otherKey) => ({
  id: r.id,
  user: publicUser(userMap.get(r[otherKey])),
  message: r.message || null,
  source: r.source,
  createdAt: r.createdAt,
  expireAt: r.expire_at
});

// ================= 设置 / 总览 =================
exports.getSettings = h(async (req, res) => {
  const s = await getSettings(req.userId);
  return success(res, settingsPayload(s));
});

exports.putSettings = h(async (req, res) => {
  const s = await getSettings(req.userId);
  const body = req.body || {};
  for (const key of ['socialEnabled', 'discoverable', 'friendCheckinVisible', 'showStreak', 'pokeEnabled', 'privateAccount', 'followNotifyMuted']) {
    if (body[key] !== undefined) s[key] = Boolean(body[key]);
  }
  for (const key of ['profileStreakAudience', 'profileWeeklyAudience', 'profileRadarAudience', 'profileAchievementsAudience']) {
    if (body[key] !== undefined) {
      if (!PROFILE_AUDIENCES.includes(body[key])) return badRequest(res, `${key} 不合法`);
      s[key] = body[key];
    }
  }
  if (body.commentPolicy !== undefined) {
    if (!['audience', 'none'].includes(body.commentPolicy)) return badRequest(res, 'commentPolicy 不合法');
    s.commentPolicy = body.commentPolicy;
  }
  await s.save();
  if (!s.socialEnabled) {
    // 关总开关：对外可见立即失效，同修在场立即消失
    await RoomPresence.destroy({ where: { user_id: req.userId } });
  }
  return success(res, settingsPayload(s));
});

exports.getOverview = h(async (req, res) => {
  const me = req.userId;
  const settings = await getSettings(me);
  const [fids, following, followers, counts] = await Promise.all([
    friendIds(me), followingIds(me), followerIds(me), relationCounts(me)
  ]);
  const now = new Date();
  const [incoming, outgoing, myRooms, unread] = await Promise.all([
    FollowRequest.findAll({
      where: { to_id: me, status: 'pending', [Op.or]: [{ expire_at: null }, { expire_at: { [Op.gt]: now } }] },
      order: [['createdAt', 'DESC']]
    }),
    FollowRequest.findAll({
      where: { from_id: me, status: 'pending', [Op.or]: [{ expire_at: null }, { expire_at: { [Op.gt]: now } }] },
      order: [['createdAt', 'DESC']]
    }),
    RoomMember.findAll({ where: { user_id: me, status: 'active' } }),
    SocialNotification.count({ where: { user_id: me, read_at: null } })
  ]);
  const userMap = await usersByIds([
    ...fids, ...following, ...followers,
    ...incoming.map((r) => r.from_id), ...outgoing.map((r) => r.to_id)
  ]);
  const friendSet = new Set(fids);
  const followingSet = new Set(following);
  const followerSet = new Set(followers);
  const person = (uid) => ({
    ...publicUser(userMap.get(uid)),
    isMutual: friendSet.has(uid),
    iFollow: followingSet.has(uid),
    followsMe: followerSet.has(uid)
  });
  // 性能：好友摘要/房间人数/未读并行，避免串行 N+1 拖慢总览（关注回关后都要拉它）
  const [friends, rooms, msgUnread] = await Promise.all([
    Promise.all(fids.map(async (fid) => ({ ...(await friendSummary(me, fid, userMap)), isMutual: true, iFollow: true, followsMe: true }))),
    (async () => {
      if (!myRooms.length) return [];
      const roomRows = await Room.findAll({
        where: { id: { [Op.in]: myRooms.map((m) => m.room_id) }, status: 'active' }
      });
      return Promise.all(roomRows.map(async (room) => {
        const memberCount = await RoomMember.count({ where: { room_id: room.id, status: 'active' } });
        const mine = myRooms.find((m) => m.room_id === room.id);
        return { id: room.id, name: room.name, memberCount, role: mine ? mine.role : 'member' };
      }));
    })(),
    messagesUnreadTotal(me)
  ]);
  const followRequestPayload = (r, otherKey) => ({
    id: r.id, user: publicUser(userMap.get(r[otherKey])), source: r.source,
    createdAt: r.createdAt, expireAt: r.expire_at
  });
  return success(res, {
    settings: settingsPayload(settings),
    counts,
    friends,
    following: following.map(person),
    followers: followers.map(person),
    followRequests: {
      incoming: incoming.map((r) => followRequestPayload(r, 'from_id')),
      outgoing: outgoing.map((r) => followRequestPayload(r, 'to_id'))
    },
    // 旧客户端兼容：私密账号待批准请求沿用 incoming/outgoing 形状
    incomingRequests: incoming.map((r) => followRequestPayload(r, 'from_id')),
    outgoingRequests: outgoing.map((r) => followRequestPayload(r, 'to_id')),
    rooms,
    notificationsUnread: unread,
    messagesUnread: msgUnread,
    contact: CONTACT
  });
});

exports.getContact = h(async (req, res) => success(res, { contact: CONTACT, note: '举报/申诉联系方式' }));

// ================= 邀请码 =================
const hashCode = (code) => crypto.createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex');
const genCode = () => {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(8)).map((b) => alphabet[b % alphabet.length]).join('');
};

exports.createInvite = h(async (req, res) => {
  if (await guardWrite(req, res)) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const { type, roomId, maxUses, expireDays } = req.body || {};
  if (!['friend', 'room'].includes(type)) return badRequest(res, 'type 必须是 friend 或 room');
  // G-P0：好友邀请码退役，加好友只走用户名搜索关注；存量码宽限兑换转关注（见 createFriendRequest）
  if (type === 'friend') return badRequest(res, '好友邀请码已退役，请把你的用户名发给朋友，对方搜索关注后你回关即可');
  let room = null;
  if (type === 'room') {
    room = await Room.findOne({ where: { id: roomId, status: 'active' } });
    if (!room) return notFound(res, '房间不存在');
    if (room.owner_id !== req.userId) return forbidden(res, '只有房主可以生成房间邀请码');
  }
  const expireAt = new Date(Date.now() + clampInt(expireDays, 1, 30, 7) * 86400000);
  const uses = clampInt(maxUses, 1, 100, type === 'room' ? 20 : 1);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = genCode();
    try {
      const invite = await SocialInvite.create({
        owner_id: req.userId, type, room_id: room ? room.id : null,
        code_hash: hashCode(code), max_uses: uses, used_count: 0, expire_at: expireAt
      });
      await audit(req.userId, 'invite_create', 'invite', invite.id, { type, roomId: room ? room.id : null });
      return success(res, { code, type, roomId: room ? room.id : null, maxUses: uses, expireAt });
    } catch (e) {
      if (e.name !== 'SequelizeUniqueConstraintError') throw e;
    }
  }
  return conflict(res, '邀请码生成失败，请重试');
});

const findValidInvite = async (code) => {
  if (!code || typeof code !== 'string') return null;
  const invite = await SocialInvite.findOne({ where: { code_hash: hashCode(code) } });
  if (!invite || invite.revoked_at) return null;
  if (invite.expire_at && new Date(invite.expire_at) <= new Date()) return null;
  if (invite.used_count >= invite.max_uses) return null;
  return invite;
};

// ================= 关注（G-P0：用户名精确搜索关注，回关 = 互关好友） =================
// 搜索限流（防枚举）：每账号每分钟 10 次，内存计数，重启清零可接受
const searchHits = new Map();
const searchRateLimited = (userId) => {
  const now = Date.now();
  const hits = (searchHits.get(userId) || []).filter((t) => now - t < 60000);
  hits.push(now);
  searchHits.set(userId, hits);
  return hits.length > 10;
};

// 找可关注目标：不存在/关社交/不可被搜索/拉黑/被封 一律同口径 404，不泄漏存在性。
// 例外：对方已关注我（回关）时不要求 discoverable——关系已存在，无新增泄漏。
const resolveFollowTarget = async (req, { username, userId }) => {
  let target = null;
  if (username) {
    target = await User.findOne({
      where: { username: String(username).trim() },
      attributes: ['id', 'nickname', 'avatar', 'username', 'signature', 'status', 'createdAt']
    });
  } else if (userId) {
    target = await User.findByPk(userId, {
      attributes: ['id', 'nickname', 'avatar', 'username', 'signature', 'status', 'createdAt']
    });
  }
  if (!target || target.status === 'deleted') return { error: 'not_found' };
  if (target.id === req.userId) return { error: 'self', target };
  if (await blockedPair(req.userId, target.id)) return { error: 'not_found' };
  const targetSettings = await getSettings(target.id);
  const followsMe = await isFollowing(target.id, req.userId);
  if (!targetSettings.socialEnabled || await isBanned(target.id)) return { error: 'not_found' };
  if (!targetSettings.discoverable && !followsMe) return { error: 'not_found' };
  return { target, targetSettings, followsMe };
};

exports.searchUser = h(async (req, res) => {
  if (searchRateLimited(req.userId)) return forbidden(res, '搜索太频繁，请稍后再试');
  const username = String(req.query.username || '').trim();
  if (!username) return badRequest(res, '请提供 username');
  const { target, error } = await resolveFollowTarget(req, { username });
  if (error === 'self') {
    return success(res, { user: publicUser(target), relation: 'self', counts: await relationCounts(req.userId) });
  }
  if (error || !target) return notFound(res, '未找到可添加的用户');
  const relation = await relationOf(req.userId, target.id);
  return success(res, {
    user: publicUser(target),
    relation,
    counts: await relationCounts(target.id)
  });
});

// 关注核心（搜索关注/邀请码宽限/旧申请接口共用）。返回 {status, payload} 或 {error:{code,message}}
const performFollow = async (req, target, targetSettings, source = 'search') => {
  const me = req.userId;
  if (await isFollowing(me, target.id)) {
    return { payload: { kind: 'follow', already: true, relation: await relationOf(me, target.id), user: publicUser(target) } };
  }
  const existing = await followRow(me, target.id);
  if (existing && existing.cooldown_until && new Date(existing.cooldown_until) > new Date()) {
    return { error: { code: 403, message: '暂时不能关注该用户，7 天后再试' } };
  }
  const rejected = await FollowRequest.findOne({
    where: {
      from_id: me, to_id: target.id, status: 'rejected',
      updatedAt: { [Op.gt]: new Date(Date.now() - 7 * 86400000) }
    }
  });
  if (rejected) return { error: { code: 403, message: '暂时不能关注该用户，7 天后再试' } };
  const dayAgo = new Date(Date.now() - 86400000);
  const recentFollows = await Follow.count({
    where: { follower_id: me, status: 'active', createdAt: { [Op.gt]: dayAgo } }
  });
  const cap = isNewAccount(req.user) ? 20 : 100;
  if (recentFollows >= cap) return { error: { code: 403, message: '今天关注的人够多啦，明天再来' } };

  if (targetSettings.privateAccount) {
    const [request] = await FollowRequest.findOrCreate({
      where: { from_id: me, to_id: target.id, status: 'pending' },
      defaults: {
        from_id: me, to_id: target.id, status: 'pending', source,
        expire_at: new Date(Date.now() + 7 * 86400000)
      }
    });
    if (!targetSettings.followNotifyMuted) {
      await notify(target.id, 'follow_request', { requestId: request.id, from: publicUser(req.user) });
    }
    return { payload: { kind: 'follow_request', requestId: request.id, relation: await relationOf(me, target.id), user: publicUser(target) } };
  }

  await ensureFollow(me, target.id, source);
  const relation = await relationOf(me, target.id);
  if (!targetSettings.followNotifyMuted) {
    await notify(target.id, relation === 'mutual' ? 'follow_back' : 'follow', { from: publicUser(req.user), via: source });
  }
  await audit(me, relation === 'mutual' ? 'follow_back' : 'follow', 'user', target.id, { source });
  return { payload: { kind: 'follow', relation, user: publicUser(target) } };
};

exports.createFollow = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const body = req.body || {};
  const username = body.username ? String(body.username).trim() : null;
  const userId = body.userId ? parseInt(body.userId, 10) : null;
  if (!username && !userId) return badRequest(res, '请提供 username');
  const { target, targetSettings, error } = await resolveFollowTarget(req, { username, userId });
  if (error === 'self') return badRequest(res, '不能关注自己');
  if (error || !target) return notFound(res, '未找到可添加的用户');
  const result = await performFollow(req, target, targetSettings, 'search');
  if (result.error) {
    return result.error.code === 403 ? forbidden(res, result.error.message) : badRequest(res, result.error.message);
  }
  return success(res, result.payload);
});

exports.deleteFollow = h(async (req, res) => {
  const targetId = parseInt(req.params.userId, 10);
  const removed = await removeFollowRow(req.userId, targetId);
  // 取消待批准的关注请求（私密账号）
  await FollowRequest.update(
    { status: 'expired' },
    { where: { from_id: req.userId, to_id: targetId, status: 'pending' } }
  );
  return success(res, { removed, relation: await relationOf(req.userId, targetId) });
});

// 移除关注者：对方不再关注我，不通知对方，7 天内不可再关注我
exports.removeFollower = h(async (req, res) => {
  const followerId = parseInt(req.params.userId, 10);
  const removed = await removeFollowRow(followerId, req.userId, { cooldownDays: 7 });
  return success(res, { removed, relation: await relationOf(req.userId, followerId) });
});

exports.approveFollowRequest = h(async (req, res) => {
  if (await guardWrite(req, res)) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const request = await FollowRequest.findOne({ where: { id: req.params.id, to_id: req.userId, status: 'pending' } });
  if (!request) return notFound(res, '请求不存在或已处理');
  if (request.expire_at && new Date(request.expire_at) <= new Date()) {
    request.status = 'expired'; await request.save();
    return badRequest(res, '请求已过期');
  }
  if (await blockedPair(req.userId, request.from_id)) return forbidden(res, '无法关注该用户');
  request.status = 'approved'; await request.save();
  await ensureFollow(request.from_id, req.userId, request.source || 'search');
  const other = await User.findByPk(request.from_id, { attributes: ['id', 'nickname', 'avatar', 'username', 'signature'] });
  await notify(request.from_id, 'follow_approved', { from: publicUser(req.user) });
  return success(res, { approved: true, relation: await relationOf(req.userId, request.from_id), user: publicUser(other) });
});

exports.rejectFollowRequest = h(async (req, res) => {
  const request = await FollowRequest.findOne({ where: { id: req.params.id, to_id: req.userId, status: 'pending' } });
  if (!request) return notFound(res, '请求不存在或已处理');
  request.status = 'rejected'; await request.save();
  return success(res, { rejected: true });
});

const relationList = async (req, ids) => {
  const userMap = await usersByIds(ids);
  const [following, followers] = await Promise.all([followingIds(req.userId), followerIds(req.userId)]);
  const followingSet = new Set(following);
  const followerSet = new Set(followers);
  return ids.map((uid) => ({
    ...publicUser(userMap.get(uid)),
    isMutual: followingSet.has(uid) && followerSet.has(uid),
    iFollow: followingSet.has(uid),
    followsMe: followerSet.has(uid)
  }));
};
exports.listFollowing = h(async (req, res) => success(res, await relationList(req, await followingIds(req.userId))));
exports.listFollowers = h(async (req, res) => success(res, await relationList(req, await followerIds(req.userId))));

// ---- 旧好友接口垫片（旧版手机热更新未跟上时不报错，语义映射到关注模型） ----
exports.createFriendRequest = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const { username, code, message } = req.body || {};
  const msg = message ? String(message).trim().slice(0, 50) : null;
  if (msg && !passFilter(res, msg)) return undefined;

  if (code) {
    const invite = await findValidInvite(code);
    if (!invite) return badRequest(res, '邀请码无效或已过期');
    if (invite.owner_id === req.userId) return badRequest(res, '不能使用自己的邀请码');
    if (await blockedPair(req.userId, invite.owner_id)) return badRequest(res, '邀请码无效或已过期');
    const ownerSettings = await getSettings(invite.owner_id);
    if (!ownerSettings.socialEnabled || await isBanned(invite.owner_id)) return badRequest(res, '邀请码无效或已过期');
    if (invite.type === 'room') {
      const joined = await joinRoomByInvite(req, res, invite);
      if (!joined) return undefined;
      if (!joined.alreadyMember) { invite.used_count += 1; await invite.save(); }
      return success(res, joined);
    }
    // 存量好友码宽限：兑换 = 关注码主 + 通知码主回关，不再直达好友
    const owner = await User.findByPk(invite.owner_id, {
      attributes: ['id', 'nickname', 'avatar', 'username', 'signature', 'status']
    });
    if (!owner || owner.status === 'deleted') return badRequest(res, '邀请码无效或已过期');
    const result = await performFollow(req, owner, ownerSettings, 'invite_grace');
    if (result.error) return forbidden(res, result.error.message);
    invite.used_count += 1; await invite.save();
    await audit(req.userId, 'follow_by_invite_grace', 'user', invite.owner_id, {});
    return success(res, result.payload);
  }

  if (!username || typeof username !== 'string') return badRequest(res, '请提供 username 或邀请码');
  const { target, targetSettings, error } = await resolveFollowTarget(req, { username });
  if (error === 'self') return badRequest(res, '不能添加自己');
  if (error || !target) return notFound(res, '未找到可添加的用户');
  const result = await performFollow(req, target, targetSettings, 'search');
  if (result.error) return forbidden(res, result.error.message);
  return success(res, result.payload);
});

// 旧「同意申请」= 回关；旧「拒绝」= 移除对方关注 + 冷静期
exports.acceptFriendRequest = h(async (req, res) => {
  if (await guardWrite(req, res)) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const followReq = await FollowRequest.findOne({ where: { id: req.params.id, to_id: req.userId, status: 'pending' } });
  if (followReq) {
    req.params.id = followReq.id;
    return exports.approveFollowRequest(req, res);
  }
  const request = await FriendRequest.findOne({ where: { id: req.params.id, to_id: req.userId, status: 'pending' } });
  if (!request) return notFound(res, '申请不存在或已处理');
  if (await blockedPair(req.userId, request.from_id)) return forbidden(res, '无法添加该用户');
  await ensureFollow(request.from_id, req.userId, 'migrated_request');
  await ensureFollow(req.userId, request.from_id, 'search');
  request.status = 'accepted'; request.migrated_at = new Date(); await request.save();
  const other = await User.findByPk(request.from_id, { attributes: ['id', 'nickname', 'avatar', 'username', 'signature'] });
  await notify(request.from_id, 'follow_back', { from: publicUser(req.user) });
  return success(res, { friend: publicUser(other), relation: 'mutual' });
});

exports.rejectFriendRequest = h(async (req, res) => {
  const followReq = await FollowRequest.findOne({ where: { id: req.params.id, to_id: req.userId, status: 'pending' } });
  if (followReq) {
    followReq.status = 'rejected'; await followReq.save();
    return success(res, { rejected: true });
  }
  const request = await FriendRequest.findOne({ where: { id: req.params.id, to_id: req.userId, status: 'pending' } });
  if (!request) return notFound(res, '申请不存在或已处理');
  request.status = 'rejected'; request.migrated_at = new Date(); await request.save();
  await removeFollowRow(request.from_id, req.userId, { cooldownDays: 7 });
  return success(res, { rejected: true });
});

// 旧「删好友」= 取关（单方面即时生效，不通知对方；互关随之解除）
exports.deleteFriend = h(async (req, res) => {
  const otherId = parseInt(req.params.userId, 10);
  const removed = await removeFollowRow(req.userId, otherId);
  if (!removed) return notFound(res, '关注关系不存在');
  return success(res, { removed: true, relation: await relationOf(req.userId, otherId) });
});

exports.listFriends = h(async (req, res) => {
  const fids = await friendIds(req.userId);
  const userMap = await usersByIds(fids);
  const friends = [];
  for (const fid of fids) {
    friends.push({ ...(await friendSummary(req.userId, fid, userMap)), isMutual: true, iFollow: true, followsMe: true });
  }
  return success(res, friends);
});

exports.getFriendToday = h(async (req, res) => {
  const otherId = parseInt(req.params.userId, 10);
  if (otherId !== req.userId) {
    if (await blockedPair(req.userId, otherId)) return notFound(res, '用户不存在');
    if (!(await areFriends(req.userId, otherId))) return forbidden(res, '你们还不是互关好友');
  }
  const other = await User.findByPk(otherId, { attributes: ['id', 'nickname', 'avatar', 'username', 'signature'] });
  if (!other) return notFound(res, '用户不存在');
  const cards = await cardsForUser(otherId, 'friend');
  return success(res, { user: publicUser(other), cards });
});

// ================= 成长主页（G-P0 骨架：头部/计数/身份卡/本周成果，服务端授权裁决） =================
// 连续天数：任意习惯打卡日集合的连续段（今天未打则从昨天起算，不清零展示）
const streakStats = async (userId) => {
  const habits = await Habit.findAll({ where: { user_id: userId }, attributes: ['id'] });
  if (!habits.length) {
    const today0 = todayKey();
    const heatStart0 = addDays(weekRange(today0).startDate, -77);
    return {
      currentStreak: 0, longestStreak: 0, habitCount: 0, activeDays: 0, totalCheckins: 0, heatStart: heatStart0,
      heatmap: Array.from({ length: 84 }, (_, i) => {
        const date = addDays(heatStart0, i);
        return { date, count: 0, level: 0, ...(date > today0 ? { future: true } : {}) };
      })
    };
  }
  const today = todayKey();
  const from = addDays(today, -370);
  const checkins = await HabitCheckIn.findAll({
    where: { habit_id: { [Op.in]: habits.map((x) => x.id) }, date: { [Op.between]: [from, today] } },
    attributes: ['date']
  });
  const days = new Set(checkins.map((c) => String(c.date).slice(0, 10)));
  const countByDay = new Map();
  for (const c of checkins) {
    const d = String(c.date).slice(0, 10);
    countByDay.set(d, (countByDay.get(d) || 0) + 1);
  }
  let cursor = days.has(today) ? today : addDays(today, -1);
  let currentStreak = 0;
  while (days.has(cursor)) { currentStreak += 1; cursor = addDays(cursor, -1); }
  let longestStreak = 0; let run = 0; let prev = null;
  for (const d of [...days].sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    prev = d;
  }
  // G-P2 热力图：12 列周 × 7 行，周一对齐（未来日标 future 不计），level 按当日打卡/习惯总数比例
  const heatStart = addDays(weekRange(today).startDate, -77);
  const habitCount = habits.length;
  let activeDays = 0; let totalCheckins = 0;
  const heatmap = Array.from({ length: 84 }, (_, i) => {
    const date = addDays(heatStart, i);
    const future = date > today;
    const count = future ? 0 : (countByDay.get(date) || 0);
    if (!future && count > 0) activeDays += 1;
    if (!future) totalCheckins += count;
    const ratio = habitCount ? count / habitCount : 0;
    const level = count === 0 ? 0 : ratio >= 1 ? 4 : ratio >= 0.67 ? 3 : ratio >= 0.34 ? 2 : 1;
    return { date, count, level, ...(future ? { future: true } : {}) };
  });
  return {
    currentStreak, longestStreak: Math.max(longestStreak, currentStreak), heatmap,
    heatStart, habitCount, activeDays, totalCheckins
  };
};

// 本周真实成果（L2 系统聚合，不可改）：专注/复习/习惯/计划块
const weeklyStats = async (userId) => {
  const today = todayKey();
  const { startDate, endDate } = weekRange(today);
  // G-P2 周报曲线：近 8 周逐周聚合 + 本周逐日（同一批查询分桶，不另打卡）
  const curveStart = addDays(startDate, -49);
  const [sessions, cards, habits, planRows] = await Promise.all([
    PomodoroSession.findAll({
      where: {
        user_id: userId, status: 'completed',
        started_at: { [Op.between]: [dayStartUtc(curveStart), dayEndUtc(endDate)] }
      },
      attributes: ['focus_duration_minutes', 'completed_pomodoros', 'started_at']
    }),
    ReviewCard.findAll({ where: { user_id: userId }, attributes: ['review_history'] }),
    Habit.findAll({ where: { user_id: userId }, attributes: ['id', 'frequency', 'target'] }),
    ScheduleBlock.findAll({
      where: { user_id: userId, scheduled_date: { [Op.between]: [curveStart, endDate] }, status: 'completed' },
      attributes: ['scheduled_date']
    })
  ]);
  const checkinRows = habits.length ? await HabitCheckIn.findAll({
    where: { habit_id: { [Op.in]: habits.map((x) => x.id) }, date: { [Op.between]: [curveStart, endDate] } },
    attributes: ['date']
  }) : [];
  const blank = () => ({ focusMinutes: 0, reviewTotal: 0, reviewCorrect: 0, habitCheckins: 0, planBlocksDone: 0 });
  const byWeek = new Map(); const byDay = new Map();
  const weekOf = (d) => weekRange(d).startDate;
  const bucket = (map, key) => { if (!map.has(key)) map.set(key, blank()); return map.get(key); };
  for (const sess of sessions) {
    const d = dayKey(sess.started_at);
    const mins = (Number(sess.focus_duration_minutes) || 0) * (Number(sess.completed_pomodoros) || 0);
    bucket(byWeek, weekOf(d)).focusMinutes += mins;
    if (d >= startDate && d <= endDate) bucket(byDay, d).focusMinutes += mins;
  }
  for (const c of cards) {
    const hist = Array.isArray(c.review_history) ? c.review_history : [];
    for (const e of hist) {
      const d = String(e?.date || '').slice(0, 10);
      if (d < curveStart || d > endDate) continue;
      const ok = e.correct === true || (e.grade && e.grade !== 'again');
      const w = bucket(byWeek, weekOf(d)); w.reviewTotal += 1; if (ok) w.reviewCorrect += 1;
      if (d >= startDate && d <= endDate) { const dd = bucket(byDay, d); dd.reviewTotal += 1; if (ok) dd.reviewCorrect += 1; }
    }
  }
  for (const row of checkinRows) {
    const d = String(row.date).slice(0, 10);
    bucket(byWeek, weekOf(d)).habitCheckins += 1;
    if (d >= startDate && d <= endDate) bucket(byDay, d).habitCheckins += 1;
  }
  for (const row of planRows) {
    const d = String(row.scheduled_date).slice(0, 10);
    bucket(byWeek, weekOf(d)).planBlocksDone += 1;
    if (d >= startDate && d <= endDate) bucket(byDay, d).planBlocksDone += 1;
  }
  const habitTarget = habits.reduce(
    (sum, x) => sum + (x.frequency === 'weekly' ? (Number(x.target) || 1) : 7), 0
  );
  const curve = Array.from({ length: 8 }, (_, i) => {
    const ws = addDays(curveStart, i * 7);
    const b = byWeek.get(ws) || blank();
    return {
      weekStart: ws, weekEnd: addDays(ws, 6),
      focusMinutes: Math.min(b.focusMinutes, 720 * 7),
      reviewTotal: b.reviewTotal, reviewCorrect: b.reviewCorrect,
      reviewAccuracy: b.reviewTotal ? Math.round((b.reviewCorrect / b.reviewTotal) * 100) : null,
      habitCheckins: b.habitCheckins, habitTarget, planBlocksDone: b.planBlocksDone
    };
  });
  const daily = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(startDate, i);
    const b = byDay.get(d) || blank();
    return { date: d, future: d > today, ...b, focusMinutes: Math.min(b.focusMinutes, 720) };
  });
  const cur = curve[7];
  return {
    weekStart: startDate, weekEnd: endDate,
    focusMinutes: cur.focusMinutes, reviewTotal: cur.reviewTotal, reviewCorrect: cur.reviewCorrect,
    reviewAccuracy: cur.reviewAccuracy,
    habitCheckins: cur.habitCheckins, habitTarget, planBlocksDone: cur.planBlocksDone,
    curve, daily
  };
};

// ================= G-P2 画像：属性雷达 / 成就墙+人生清单 / 收藏 =================
// 雷达不建表：服务端按近 28 天现有行为聚合（专注/复习/习惯分类/活动时刻/收集与笔记/连续），
// 不新增打卡负担；运动/作息/学习维靠习惯名与分类关键词映射，无对应习惯如实为低分并在 basis 说明。
const RADAR_WINDOW_DAYS = 28;
const SPORT_RE = /运动|跑步|跑|健身|瑜伽|游泳|骑行|力量|俯卧撑|深蹲|跳绳|篮球|足球|羽毛球|爬山|徒步|拉伸|晨练|锻炼/;
const SLEEP_RE = /早睡|早起|睡眠|作息|起床|睡觉|熬夜|午休/;
const LEARN_RE = /学习|阅读|读书|英语|单词|课程|复习|写作|编程|练字|听力|数学/;
const habitKind = (habit) => {
  const text = `${habit.name || ''} ${habit.category || ''}`;
  if (SPORT_RE.test(text)) return 'sport';
  if (SLEEP_RE.test(text)) return 'sleep';
  if (LEARN_RE.test(text)) return 'learn';
  return 'other';
};
const sqrtScore = (value, cap) => Math.round(100 * Math.sqrt(Math.min(Math.max(value, 0), cap) / cap));

const activityMetrics = async (userId) => {
  const today = todayKey();
  const from28 = addDays(today, -(RADAR_WINDOW_DAYS - 1));
  const habits = await Habit.findAll({
    where: { user_id: userId }, attributes: ['id', 'name', 'category', 'frequency', 'target']
  });
  const habitIds = habits.map((x) => x.id);
  const kindById = new Map(habits.map((x) => [x.id, habitKind(x)]));
  const [checkins28, totalCheckins, sessions, cards, planDoneTotal, captures28, capturesTotal,
    notePages28, notePagesTotal, templatesPublished, sharesTotal, lifeDone, streak] = await Promise.all([
    habitIds.length ? HabitCheckIn.findAll({
      where: { habit_id: { [Op.in]: habitIds }, date: { [Op.between]: [from28, today] } },
      attributes: ['habit_id', 'date', 'time', 'comment_title', 'comment_content', 'createdAt']
    }) : [],
    habitIds.length ? HabitCheckIn.count({ where: { habit_id: { [Op.in]: habitIds } } }) : 0,
    PomodoroSession.findAll({
      where: { user_id: userId, status: 'completed' },
      attributes: ['focus_duration_minutes', 'completed_pomodoros', 'started_at']
    }),
    ReviewCard.findAll({ where: { user_id: userId }, attributes: ['review_history', 'review_count', 'correct_count'] }),
    ScheduleBlock.count({ where: { user_id: userId, status: 'completed' } }),
    QuickCapture.count({
      where: { user_id: userId, createdAt: { [Op.between]: [dayStartUtc(from28), dayEndUtc(today)] } }
    }),
    QuickCapture.count({ where: { user_id: userId } }),
    WorkspacePage.count({
      where: {
        user_id: userId, page_type: { [Op.in]: ['note', 'memo'] }, status: 'active',
        createdAt: { [Op.between]: [dayStartUtc(from28), dayEndUtc(today)] }
      }
    }),
    WorkspacePage.count({ where: { user_id: userId, page_type: { [Op.in]: ['note', 'memo'] }, status: 'active' } }),
    Template.count({ where: { author_id: userId } }),
    Share.count({ where: { author_id: userId, revoked_at: null } }),
    LifeListItem.count({ where: { user_id: userId, status: 'done' } }),
    streakStats(userId)
  ]);
  let focusMinutes28 = 0; let focusMinutesTotal = 0;
  const firstActivityHour = new Map();
  const noteActivity = (dateKey, hour) => {
    if (!firstActivityHour.has(dateKey) || hour < firstActivityHour.get(dateKey)) {
      firstActivityHour.set(dateKey, hour);
    }
  };
  for (const sess of sessions) {
    const mins = (Number(sess.focus_duration_minutes) || 0) * (Number(sess.completed_pomodoros) || 0);
    focusMinutesTotal += mins;
    const d = dayKey(sess.started_at);
    if (d >= from28 && d <= today) {
      focusMinutes28 += mins;
      noteActivity(d, tzHour(sess.started_at));
    }
  }
  let reviewTotal28 = 0; let reviewCorrect28 = 0; let reviewCorrectTotal = 0;
  for (const c of cards) {
    reviewCorrectTotal += Number(c.correct_count) || 0;
    const hist = Array.isArray(c.review_history) ? c.review_history : [];
    for (const e of hist) {
      const d = String(e?.date || '').slice(0, 10);
      if (d >= from28 && d <= today) {
        reviewTotal28 += 1;
        if (e.correct === true || (e.grade && e.grade !== 'again')) reviewCorrect28 += 1;
      }
    }
  }
  const kindCheckins = { sport: 0, sleep: 0, learn: 0, other: 0 };
  const kindTarget28 = { sport: 0, sleep: 0, learn: 0 };
  for (const habit of habits) {
    const kind = kindById.get(habit.id);
    if (kindTarget28[kind] !== undefined) {
      kindTarget28[kind] += habit.frequency === 'weekly'
        ? (Number(habit.target) || 1) * 4 : RADAR_WINDOW_DAYS;
    }
  }
  const activeDaySet = new Set();
  let checkinComments28 = 0;
  for (const row of checkins28) {
    const d = String(row.date).slice(0, 10);
    activeDaySet.add(d);
    kindCheckins[kindById.get(row.habit_id) || 'other'] += 1;
    if (String(row.comment_content || row.comment_title || '').trim()) checkinComments28 += 1;
    const hour = row.time ? parseInt(String(row.time).slice(0, 2), 10)
      : (row.createdAt ? tzHour(row.createdAt) : null);
    if (hour !== null && !Number.isNaN(hour)) noteActivity(d, hour);
  }
  const myTemplateIds = templatesPublished
    ? (await Template.findAll({ where: { author_id: userId }, attributes: ['id'] })).map((t) => t.id) : [];
  const templateUseCount = myTemplateIds.length ? await TemplateUse.count({
    where: { template_id: { [Op.in]: myTemplateIds }, status: 'active', user_id: { [Op.ne]: userId } }
  }) : 0;
  const friends = (await friendIds(userId)).length;
  return {
    today, from28, habits, kindCheckins, kindTarget28,
    focusMinutes28: Math.min(focusMinutes28, 720 * RADAR_WINDOW_DAYS),
    focusMinutesTotal, reviewTotal28, reviewCorrect28, reviewCorrectTotal,
    totalCheckins, planDoneTotal, captures28, capturesTotal,
    notePages28, notePagesTotal, checkinComments28,
    activeDays28: activeDaySet.size, firstActivityHour,
    currentStreak: streak.currentStreak, longestStreak: streak.longestStreak,
    templatesPublished, templateUseCount, sharesTotal, friends, lifeDone
  };
};

const radarPayload = (m, { withBasis = false } = {}) => {
  const ratioScore = (done, target) => (target > 0 ? Math.round(Math.min(100, (done / target) * 100)) : 0);
  // 作息：作息类习惯完成率 + 首次活动时刻规律性（标准差越小越规律，样本<5 天按比例折减）
  const hours = [...m.firstActivityHour.values()];
  let regularity = 0;
  if (hours.length >= 2) {
    const mean = hours.reduce((a, b) => a + b, 0) / hours.length;
    const std = Math.sqrt(hours.reduce((a, b) => a + (b - mean) ** 2, 0) / hours.length);
    regularity = Math.max(0, Math.min(100, 100 - std * 25)) * Math.min(1, hours.length / 5);
  }
  const sleepScore = ratioScore(m.kindCheckins.sleep, m.kindTarget28.sleep);
  const routineScore = m.kindTarget28.sleep > 0
    ? Math.round(sleepScore * 0.5 + regularity * 0.5) : Math.round(regularity);
  const learnValue = m.reviewTotal28 + m.kindCheckins.learn * 5;
  const recordValue = m.captures28 + m.notePages28 * 3 + m.checkinComments28;
  const dims = [
    { key: 'focus', label: '专注', score: sqrtScore(m.focusMinutes28, 1500),
      basis: `近28天专注 ${m.focusMinutes28} 分钟` },
    { key: 'learn', label: '学习', score: sqrtScore(learnValue, 300),
      basis: `近28天复习 ${m.reviewTotal28} 题（答对 ${m.reviewCorrect28}）· 学习类打卡 ${m.kindCheckins.learn} 次` },
    { key: 'sport', label: '运动', score: ratioScore(m.kindCheckins.sport, m.kindTarget28.sport),
      basis: m.kindTarget28.sport > 0
        ? `近28天运动类打卡 ${m.kindCheckins.sport}/${m.kindTarget28.sport}`
        : '暂无运动类习惯（按习惯名/分类识别），建一个运动习惯后开始计' },
    { key: 'routine', label: '作息', score: routineScore,
      basis: m.kindTarget28.sleep > 0
        ? `作息类打卡 ${m.kindCheckins.sleep}/${m.kindTarget28.sleep} · 活动时刻规律性 ${Math.round(regularity)}`
        : `按首次活动时刻规律性估算（${hours.length} 天样本），建早睡/早起习惯更准` },
    { key: 'record', label: '记录', score: sqrtScore(recordValue, 60),
      basis: `近28天收集 ${m.captures28} 条 · 笔记/备忘 ${m.notePages28} 篇 · 打卡自述 ${m.checkinComments28} 次` },
    { key: 'persist', label: '坚持',
      score: Math.round((m.activeDays28 / RADAR_WINDOW_DAYS) * 70 + (Math.min(m.currentStreak, 30) / 30) * 30),
      basis: `近28天活跃 ${m.activeDays28} 天 · 当前连续 ${m.currentStreak} 天` }
  ];
  return {
    windowDays: RADAR_WINDOW_DAYS, from: m.from28, to: m.today, version: 1,
    dimensions: dims.map((d) => (withBasis ? d : { key: d.key, label: d.label, score: d.score }))
  };
};

// 系统成就目录（服务端定义、自动解锁，不可客户端提交）；metric 对应 activityMetrics 字段
const ACHIEVEMENTS = [
  { code: 'streak_3', title: '三日不断', desc: '连续坚持 3 天', icon: '🌱', metric: 'longestStreak', threshold: 3, unit: '天' },
  { code: 'streak_7', title: '一周之约', desc: '连续坚持 7 天', icon: '🔥', metric: 'longestStreak', threshold: 7, unit: '天' },
  { code: 'streak_21', title: '习惯成形', desc: '连续坚持 21 天', icon: '🌿', metric: 'longestStreak', threshold: 21, unit: '天' },
  { code: 'streak_30', title: '月度坚持者', desc: '连续坚持 30 天', icon: '🏅', metric: 'longestStreak', threshold: 30, unit: '天' },
  { code: 'streak_100', title: '百日筑基', desc: '连续坚持 100 天', icon: '👑', metric: 'longestStreak', threshold: 100, unit: '天' },
  { code: 'checkins_10', title: '初试身手', desc: '累计打卡 10 次', icon: '✦', metric: 'totalCheckins', threshold: 10, unit: '次' },
  { code: 'checkins_100', title: '百次打卡', desc: '累计打卡 100 次', icon: '💯', metric: 'totalCheckins', threshold: 100, unit: '次' },
  { code: 'checkins_500', title: '五百次的重量', desc: '累计打卡 500 次', icon: '🗿', metric: 'totalCheckins', threshold: 500, unit: '次' },
  { code: 'focus_300', title: '专注入门', desc: '累计专注 5 小时', icon: '🎯', metric: 'focusMinutesTotal', threshold: 300, unit: '分钟' },
  { code: 'focus_1500', title: '深度专注', desc: '累计专注 25 小时', icon: '🧠', metric: 'focusMinutesTotal', threshold: 1500, unit: '分钟' },
  { code: 'focus_6000', title: '心流常客', desc: '累计专注 100 小时', icon: '🌊', metric: 'focusMinutesTotal', threshold: 6000, unit: '分钟' },
  { code: 'review_50', title: '温故知新', desc: '复习答对累计 50 题', icon: '📚', metric: 'reviewCorrectTotal', threshold: 50, unit: '题' },
  { code: 'review_300', title: '过目不忘', desc: '复习答对累计 300 题', icon: '🦉', metric: 'reviewCorrectTotal', threshold: 300, unit: '题' },
  { code: 'plan_20', title: '计划执行者', desc: '完成计划块 20 个', icon: '🗓', metric: 'planDoneTotal', threshold: 20, unit: '个' },
  { code: 'plan_100', title: '言出必行', desc: '完成计划块 100 个', icon: '⚓', metric: 'planDoneTotal', threshold: 100, unit: '个' },
  { code: 'record_50', title: '记录者', desc: '收集与笔记/备忘累计 50 条', icon: '✍️', metric: 'recordTotal', threshold: 50, unit: '条' },
  { code: 'template_1', title: '方法分享者', desc: '发布第一个方案模板', icon: '🧩', metric: 'templatesPublished', threshold: 1, unit: '个' },
  { code: 'template_used_3', title: '被同行采用', desc: '方案被 3 人在用', icon: '🤝', metric: 'templateUseCount', threshold: 3, unit: '人' },
  { code: 'share_1', title: '晒出成果', desc: '发布第一张成果卡', icon: '📣', metric: 'sharesTotal', threshold: 1, unit: '张' },
  { code: 'friend_1', title: '同行者', desc: '拥有第一位互关好友', icon: '👥', metric: 'friends', threshold: 1, unit: '位' },
  { code: 'friend_5', title: '小小同修圈', desc: '互关好友达到 5 位', icon: '⛺', metric: 'friends', threshold: 5, unit: '位' },
  { code: 'life_1', title: '人生清单第一勾', desc: '完成 1 项自定义人生清单', icon: '✅', metric: 'lifeDone', threshold: 1, unit: '项' },
  { code: 'life_5', title: '愿望清单推进中', desc: '完成 5 项自定义人生清单', icon: '🌠', metric: 'lifeDone', threshold: 5, unit: '项' }
];
const metricValue = (m, key) => (key === 'recordTotal'
  ? m.capturesTotal + m.notePagesTotal : (Number(m[key]) || 0));

// 评估并落库解锁；首次批量补解锁（存量用户）静默不刷通知，之后新解锁进通知聚合
const evaluateAchievements = async (userId, m) => {
  const existing = await UserAchievement.findAll({ where: { user_id: userId } });
  const have = new Map(existing.map((r) => [r.code, r]));
  const newly = [];
  for (const def of ACHIEVEMENTS) {
    const value = metricValue(m, def.metric);
    if (value >= def.threshold && !have.has(def.code)) {
      const [row, created] = await UserAchievement.findOrCreate({
        where: { user_id: userId, code: def.code },
        defaults: { user_id: userId, code: def.code, unlocked_at: new Date(), metric_value: value }
      });
      have.set(def.code, row);
      if (created) newly.push(def);
    }
  }
  if (newly.length && existing.length > 0) {
    for (const def of newly) {
      notify(userId, 'achievement_unlocked', { code: def.code, title: def.title, icon: def.icon });
    }
  }
  return { have, newly };
};

const lifeListPayload = async (userId, { self = false } = {}) => {
  const rows = await LifeListItem.findAll({
    where: { user_id: userId }, order: [['sort_order', 'ASC'], ['id', 'ASC']], limit: 200
  });
  const done = rows.filter((r) => r.status === 'done');
  const item = (r) => ({
    id: r.id, title: r.title, note: self ? (r.note || null) : null,
    targetDate: r.target_date, status: r.status, doneAt: r.done_at
  });
  return {
    total: rows.length, doneCount: done.length,
    // 对外只显已完成标题与进度，未完成清单内容不下发
    items: self ? rows.map(item) : done.map(item)
  };
};

const achievementsPayload = async (userId, m, { self = false } = {}) => {
  const { have, newly } = await evaluateAchievements(userId, m);
  const list = ACHIEVEMENTS.map((def) => {
    const row = have.get(def.code);
    const base = {
      code: def.code, title: def.title, desc: def.desc, icon: def.icon,
      unlocked: Boolean(row), unlockedAt: row ? row.unlocked_at : null
    };
    if (self) {
      base.current = Math.min(metricValue(m, def.metric), def.threshold);
      base.threshold = def.threshold;
      base.unit = def.unit;
    }
    return base;
  });
  return {
    unlockedCount: list.filter((x) => x.unlocked).length,
    total: list.length,
    // 自己看全目录（含未解锁进度）；他人只看已解锁徽章
    achievements: self ? list : list.filter((x) => x.unlocked),
    ...(self ? { newlyUnlocked: newly.map((d) => d.code) } : {}),
    lifeList: await lifeListPayload(userId, { self })
  };
};

// 收藏页签（仅自己）：模板收藏 + 成果卡收藏，失效/撤回/无权看的不下发
const favoritesPayload = async (userId) => {
  const [tplFavs, shareFavs] = await Promise.all([
    TemplateFavorite.findAll({ where: { user_id: userId }, order: [['createdAt', 'DESC']], limit: 100 }),
    ShareFavorite.findAll({ where: { user_id: userId }, order: [['createdAt', 'DESC']], limit: 100 })
  ]);
  const tplRows = tplFavs.length
    ? await Template.findAll({ where: { id: { [Op.in]: tplFavs.map((f) => f.template_id) } } }) : [];
  const tplById = new Map(tplRows.map((t) => [t.id, t]));
  const tplUserMap = await usersByIds(tplRows.map((t) => t.author_id));
  const templates = [];
  for (const fav of tplFavs) {
    const tpl = tplById.get(fav.template_id);
    if (tpl && await canViewTemplate(tpl, userId)) {
      templates.push(await templatePayload(tpl, userId, tplUserMap));
    }
  }
  const shareRows = shareFavs.length
    ? await Share.findAll({ where: { id: { [Op.in]: shareFavs.map((f) => f.share_id) }, revoked_at: null } }) : [];
  const shareById = new Map(shareRows.map((x) => [x.id, x]));
  const shareUserMap = await usersByIds(shareRows.map((x) => x.author_id));
  const shares = [];
  for (const fav of shareFavs) {
    const share = shareById.get(fav.share_id);
    if (share && await canViewShare(share, userId)) {
      shares.push(await sharePayload(share, userId, shareUserMap, await shareAudienceOf(share.id)));
    }
  }
  return { templates, shares };
};

// audience 授权判定：none 谁都不给 / mutual 只互关 / follower 关注者（含互关）
const audienceAllows = (audience, relation) => {
  if (relation === 'self') return true;
  if (audience === 'mutual') return relation === 'mutual';
  if (audience === 'follower') return relation === 'mutual' || relation === 'following';
  return false;
};

const buildProfile = async (viewerId, target, { previewAs = null } = {}) => {
  // G-P2 好友视角预览：服务端按模拟关系裁决（mutual/following/stranger），
  // 指定好友/房间受众在预览中不下发并明示，避免误以为对方看不到。
  const relation = previewAs || await relationOf(viewerId, target.id);
  const isSelf = !previewAs && relation === 'self';
  const settings = await getSettings(target.id);
  const payload = settingsPayload(settings);
  const base = {
    user: publicUser(target),
    relation,
    isSelf,
    socialEnabled: payload.socialEnabled,
    privateAccount: payload.privateAccount,
    ...(previewAs ? {
      previewAs,
      previewNote: '预览按模拟关系裁决；指定好友/共修房间受众的内容不在预览内下发'
    } : {})
  };
  if (isSelf) {
    base.settings = payload;
    base.notificationsUnread = await SocialNotification.count({ where: { user_id: viewerId, read_at: null } });
    base.messagesUnread = await messagesUnreadTotal(viewerId);
    base.unreadTotal = base.notificationsUnread + base.messagesUnread;
  }
  // 社交未开启：他人只见头部+关系（无计数/数据）；自己全量
  if (!isSelf && !payload.socialEnabled) {
    if (previewAs) { base.shares = []; base.templates = []; }
    return base;
  }
  // 关系计数公开显数字（老大拍板）
  base.counts = await relationCounts(target.id);
  if (!isSelf && !previewAs) {
    base.followRequestPending = Boolean(await FollowRequest.findOne({
      where: { from_id: viewerId, to_id: target.id, status: 'pending' }
    }));
  }
  // 未授权字段整块不下发
  if (audienceAllows(payload.profileStreakAudience, relation)) {
    base.identity = await streakStats(target.id);
  }
  if (audienceAllows(payload.profileWeeklyAudience, relation)) {
    base.weekly = await weeklyStats(target.id);
  }
  // G-P2 雷达/成就墙：授权开关裁决；指标只算一次共用
  const wantRadar = audienceAllows(payload.profileRadarAudience, relation);
  const wantAchievements = audienceAllows(payload.profileAchievementsAudience, relation);
  if (wantRadar || wantAchievements) {
    const metrics = await activityMetrics(target.id);
    if (wantRadar) base.radar = radarPayload(metrics, { withBasis: isSelf });
    if (wantAchievements) base.achievements = await achievementsPayload(target.id, metrics, { self: isSelf });
  }
  if (relation === 'mutual' || isSelf) {
    base.habitCards = await cardsForUser(target.id, 'friend');
  } else if (relation === 'following') {
    // 单向关注只看对方授权给关注者的卡
    base.habitCards = await cardsForUser(target.id, 'follower');
  }
  const shareRows = await Share.findAll({
    where: { author_id: target.id, revoked_at: null },
    order: [['createdAt', 'DESC']], limit: 50
  });
  const audiencesAll = shareRows.length
    ? await ShareAudience.findAll({ where: { share_id: { [Op.in]: shareRows.map((x) => x.id) } } }) : [];
  const audienceByShare = new Map(audiencesAll.map((a) => [a.share_id, a]));
  const visibleShares = [];
  for (const share of shareRows) {
    if (previewAs) {
      const aud = audienceByShare.get(share.id);
      const expired = share.expire_at && new Date(share.expire_at) <= new Date();
      if (!expired && aud && (
        (aud.audience_type === 'friend_all' && relation === 'mutual')
        || (aud.audience_type === 'follower_all' && (relation === 'mutual' || relation === 'following'))
      )) visibleShares.push(share);
    } else if (await canViewShare(share, viewerId)) visibleShares.push(share);
  }
  base.shares = [];
  if (visibleShares.length) {
    const userMap = await usersByIds([target.id]);
    for (const share of visibleShares) {
      base.shares.push(await sharePayload(share, viewerId, userMap, audienceByShare.get(share.id)));
    }
  }
  // G-P1 模板墙：按受众裁决，未授权不下发
  const templateRows = await Template.findAll({
    where: { author_id: target.id, ...(isSelf ? {} : { status: 'active' }) },
    order: [['createdAt', 'DESC']], limit: 20
  });
  base.templates = [];
  const templateUserMap = await usersByIds([target.id]);
  for (const tpl of templateRows) {
    const visible = previewAs
      ? ((tpl.audience === 'mutual' && relation === 'mutual')
        || (tpl.audience === 'follower' && (relation === 'mutual' || relation === 'following')))
      : await canViewTemplate(tpl, viewerId);
    if (visible) base.templates.push(await templatePayload(tpl, viewerId, templateUserMap));
  }
  // G-P2 收藏页签仅自己
  if (isSelf) base.favorites = await favoritesPayload(viewerId);
  return base;
};

exports.getMyProfile = h(async (req, res) => {
  const me = await User.findByPk(req.userId, {
    attributes: ['id', 'nickname', 'avatar', 'username', 'signature', 'status']
  });
  if (!me) return notFound(res, '用户不存在');
  return success(res, await buildProfile(req.userId, me));
});

exports.getUserProfile = h(async (req, res) => {
  const username = String(req.params.username || '').trim();
  const target = await User.findOne({
    where: { username },
    attributes: ['id', 'nickname', 'avatar', 'username', 'signature', 'status']
  });
  if (!target || target.status === 'deleted') return notFound(res, '未找到可添加的用户');
  if (target.id === req.userId) return success(res, await buildProfile(req.userId, target));
  if (await blockedPair(req.userId, target.id)) return notFound(res, '未找到可添加的用户');
  const relation = await relationOf(req.userId, target.id);
  const settings = await getSettings(target.id);
  // 无关系且不可被搜索/关社交/被封：与不存在同口径
  if (relation === 'stranger' && (!settings.socialEnabled || !settings.discoverable || await isBanned(target.id))) {
    return notFound(res, '未找到可添加的用户');
  }
  return success(res, await buildProfile(req.userId, target));
});

// G-P2 好友视角预览（服务端模拟关系裁决，as=mutual|following|stranger）
exports.previewMyProfile = h(async (req, res) => {
  const as = String(req.query.as || 'mutual');
  if (!['mutual', 'following', 'stranger'].includes(as)) return badRequest(res, 'as 不合法');
  const me = await User.findByPk(req.userId, {
    attributes: ['id', 'nickname', 'avatar', 'username', 'signature', 'status']
  });
  if (!me) return notFound(res, '用户不存在');
  return success(res, await buildProfile(req.userId, me, { previewAs: as }));
});

// G-P2 自定义人生清单 CRUD（仅自己；对外经成就墙授权只显已完成）
const lifeItemPayload = (r) => ({
  id: r.id, title: r.title, note: r.note || null, targetDate: r.target_date,
  status: r.status, doneAt: r.done_at, sortOrder: r.sort_order
});
exports.createLifeListItem = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  const title = String(req.body?.title || '').trim().slice(0, 80);
  const note = String(req.body?.note || '').trim().slice(0, 200) || null;
  if (!title) return badRequest(res, '清单标题不能为空');
  if (!passFilter(res, title, note)) return undefined;
  const count = await LifeListItem.count({ where: { user_id: req.userId } });
  if (count >= 200) return badRequest(res, '人生清单最多 200 项，先完成或删掉一些');
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.targetDate || ''))
    ? String(req.body.targetDate) : null;
  const row = await LifeListItem.create({
    user_id: req.userId, title, note, target_date: targetDate, sort_order: count
  });
  return success(res, lifeItemPayload(row));
});
exports.updateLifeListItem = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  const row = await LifeListItem.findOne({ where: { id: req.params.id, user_id: req.userId } });
  if (!row) return notFound(res, '清单项不存在');
  const body = req.body || {};
  if (body.title !== undefined) {
    const title = String(body.title || '').trim().slice(0, 80);
    if (!title) return badRequest(res, '清单标题不能为空');
    if (!passFilter(res, title)) return undefined;
    row.title = title;
  }
  if (body.note !== undefined) {
    const note = String(body.note || '').trim().slice(0, 200) || null;
    if (!passFilter(res, note)) return undefined;
    row.note = note;
  }
  if (body.targetDate !== undefined) {
    row.target_date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.targetDate || '')) ? String(body.targetDate) : null;
  }
  if (body.status !== undefined) {
    if (!['todo', 'done'].includes(body.status)) return badRequest(res, 'status 不合法');
    row.status = body.status;
    row.done_at = body.status === 'done' ? (row.done_at || new Date()) : null;
  }
  if (body.sortOrder !== undefined) row.sort_order = clampInt(body.sortOrder, 0, 10000, row.sort_order);
  await row.save();
  return success(res, lifeItemPayload(row));
});
exports.deleteLifeListItem = h(async (req, res) => {
  const row = await LifeListItem.findOne({ where: { id: req.params.id, user_id: req.userId } });
  if (!row) return notFound(res, '清单项不存在');
  await row.destroy();
  return success(res, { deleted: true });
});

// G-P2 成果卡收藏（收藏页签；只能收藏自己有权看的卡）
exports.favoriteShare = h(async (req, res) => {
  if (await guardWrite(req, res)) return undefined;
  const share = await Share.findByPk(req.params.id);
  if (!share || !(await canViewShare(share, req.userId))) return notFound(res, '成果卡不存在');
  await ShareFavorite.findOrCreate({
    where: { user_id: req.userId, share_id: share.id },
    defaults: { user_id: req.userId, share_id: share.id }
  });
  return success(res, { favorited: true });
});
exports.unfavoriteShare = h(async (req, res) => {
  await ShareFavorite.destroy({ where: { user_id: req.userId, share_id: req.params.id } });
  return success(res, { favorited: false });
});

// ================= 习惯可见性 =================
const visibilityPayload = (v) => (v ? {
  audience: v.audience,
  showStreak: Boolean(v.showStreak),
  showEvidence: Boolean(v.showEvidence),
  evidenceTypes: Array.isArray(v.evidenceTypes) ? v.evidenceTypes : [],
  showSelfNote: Boolean(v.showSelfNote)
} : null);

exports.listHabitVisibility = h(async (req, res) => {
  const habits = await Habit.findAll({ where: { user_id: req.userId }, order: [['id', 'ASC']] });
  const rows = await HabitVisibility.findAll({ where: { user_id: req.userId } });
  const byKey = new Map(rows.map((r) => [`${r.habit_id}:${r.audience}`, r]));
  return success(res, habits.map((habit) => ({
    habitId: habit.id,
    habitName: habit.name,
    icon: habit.icon || null,
    frequency: habit.frequency,
    target: habit.target,
    visibility: {
      friend: visibilityPayload(byKey.get(`${habit.id}:friend`)),
      follower: visibilityPayload(byKey.get(`${habit.id}:follower`)),
      room: visibilityPayload(byKey.get(`${habit.id}:room`))
    }
  })));
});

exports.putHabitVisibility = h(async (req, res) => {
  const habitId = parseInt(req.params.habitId, 10);
  const habit = await Habit.findOne({ where: { id: habitId, user_id: req.userId } });
  if (!habit) return notFound(res, '习惯不存在');
  const body = req.body || {};
  const audience = body.audience;
  if (!['friend', 'follower', 'room'].includes(audience)) return badRequest(res, 'audience 必须是 friend、follower 或 room');
  if (body.enabled === false) {
    await HabitVisibility.destroy({ where: { habit_id: habitId, audience } });
    return success(res, { habitId, audience, enabled: false });
  }
  const evidenceTypes = Array.isArray(body.evidenceTypes)
    ? [...new Set(body.evidenceTypes.filter((t) => EVIDENCE_TYPES.includes(t)))]
    : [];
  const [row] = await HabitVisibility.findOrCreate({
    where: { habit_id: habitId, audience },
    defaults: { user_id: req.userId, habit_id: habitId, audience }
  });
  row.user_id = req.userId;
  row.showStreak = asBool(body.showStreak, Boolean(row.showStreak));
  row.showEvidence = asBool(body.showEvidence, Boolean(row.showEvidence));
  row.evidenceTypes = evidenceTypes;
  row.showSelfNote = asBool(body.showSelfNote, true);
  await row.save();
  return success(res, { habitId, ...visibilityPayload(row) });
});

// ================= 戳 =================
exports.createPoke = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const { toId, kind, preset } = req.body || {};
  const targetId = parseInt(toId, 10);
  if (!targetId || targetId === req.userId) return badRequest(res, '戳的对象不合法');
  if (!['remind', 'cheer'].includes(kind)) return badRequest(res, 'kind 必须是 remind 或 cheer');
  let presetCode = preset;
  if (!POKE_PRESETS[presetCode]) {
    presetCode = Object.keys(POKE_PRESETS).find((k) => POKE_PRESETS[k] === preset);
  }
  if (!presetCode) return badRequest(res, `preset 必须是预设文案之一：${Object.values(POKE_PRESETS).join(' / ')}`);
  if (await blockedPair(req.userId, targetId)) return forbidden(res, '无法戳该用户');
  if (!(await areFriends(req.userId, targetId))) return forbidden(res, '只能戳好友');
  const targetSettings = await getSettings(targetId);
  if (!targetSettings.socialEnabled || !targetSettings.pokeEnabled) return forbidden(res, '对方未开启接收戳鼓励');
  const today = todayKey();
  const sentToday = await Poke.count({ where: { from_id: req.userId, poke_date: today } });
  if (sentToday >= 50) return forbidden(res, '今天戳得够多啦，明天再来');
  try {
    const poke = await Poke.create({
      from_id: req.userId, to_id: targetId, kind, preset_code: presetCode, poke_date: today
    });
    await notify(targetId, 'poke', { from: publicUser(req.user), kind, preset: presetCode, presetText: POKE_PRESETS[presetCode] });
    return success(res, { id: poke.id, toId: targetId, kind, preset: presetCode, presetText: POKE_PRESETS[presetCode] });
  } catch (e) {
    if (e.name === 'SequelizeUniqueConstraintError') return conflict(res, '今天已经戳过啦');
    throw e;
  }
});

// ================= 拉黑 =================
exports.listBlocks = h(async (req, res) => {
  const rows = await UserBlock.findAll({ where: { blocker_id: req.userId }, order: [['createdAt', 'DESC']] });
  const userMap = await usersByIds(rows.map((r) => r.blocked_id));
  return success(res, rows.map((r) => ({ ...publicUser(userMap.get(r.blocked_id)), createdAt: r.createdAt })));
});

exports.createBlock = h(async (req, res) => {
  const targetId = parseInt((req.body || {}).userId, 10);
  if (!targetId || targetId === req.userId) return badRequest(res, '拉黑对象不合法');
  const target = await User.findByPk(targetId, { attributes: ['id'] });
  if (!target) return notFound(res, '用户不存在');
  await UserBlock.findOrCreate({
    where: { blocker_id: req.userId, blocked_id: targetId },
    defaults: { blocker_id: req.userId, blocked_id: targetId }
  });
  // 拉黑自动解除双向关注、取消待处理请求（双向不可见，不通知对方）
  const [low, high] = pairOf(req.userId, targetId);
  await Friendship.update({ status: 'removed' }, { where: { user_low_id: low, user_high_id: high } });
  await Follow.update(
    { status: 'removed', cooldown_until: null },
    { where: { [Op.or]: [
      { follower_id: req.userId, followee_id: targetId },
      { follower_id: targetId, followee_id: req.userId }
    ] } }
  );
  await FollowRequest.update(
    { status: 'rejected' },
    { where: { status: 'pending', [Op.or]: [{ from_id: req.userId, to_id: targetId }, { from_id: targetId, to_id: req.userId }] } }
  );
  await FriendRequest.update(
    { status: 'rejected' },
    { where: { status: 'pending', [Op.or]: [{ from_id: req.userId, to_id: targetId }, { from_id: targetId, to_id: req.userId }] } }
  );
  // 拉黑即断：会话从双方列表消失（历史保留但不可达，解除拉黑不自动恢复关注）
  const conv = await conversationOf(req.userId, targetId);
  if (conv) {
    await ConversationMember.update({ hidden: true }, { where: { conversation_id: conv.id } });
  }
  await audit(req.userId, 'block', 'user', targetId, {});
  return success(res, { blocked: true, userId: targetId });
});

exports.deleteBlock = h(async (req, res) => {
  const targetId = parseInt(req.params.userId, 10);
  await UserBlock.destroy({ where: { blocker_id: req.userId, blocked_id: targetId } });
  return success(res, { blocked: false, userId: targetId });
});

// ================= 共修房间 =================
// 加入即克隆共同习惯到自己账号；退出/解散不删习惯与历史
const cloneRoomHabit = async (userId, template) => {
  const habit = await Habit.create({
    user_id: userId,
    name: template.habitName,
    icon: template.icon || null,
    frequency: template.frequency === 'weekly' ? 'weekly' : 'daily',
    target: clampInt(template.target, 1, 100, 1)
  });
  await HabitVisibility.findOrCreate({
    where: { habit_id: habit.id, audience: 'room' },
    defaults: {
      user_id: userId, habit_id: habit.id, audience: 'room',
      showStreak: false, showEvidence: false, evidenceTypes: [], showSelfNote: true
    }
  });
  return habit;
};

const roomPayload = (room, extra = {}) => ({
  id: room.id,
  name: room.name,
  ownerId: room.owner_id,
  habitTemplate: room.habit_template || {},
  cycleDays: room.cycle_days,
  maxMembers: room.max_members,
  joinApproval: Boolean(room.join_approval),
  status: room.status,
  createdAt: room.createdAt,
  ...extra
});

// 邀请码入房（持有邀请码即视为通过审批）。成功返回 payload，失败已发响应返回 null。
const joinRoomByInvite = async (req, res, invite) => {
  const room = await Room.findOne({ where: { id: invite.room_id, status: 'active' } });
  if (!room) { notFound(res, '房间不存在或已解散'); return null; }
  const existing = await RoomMember.findOne({ where: { room_id: room.id, user_id: req.userId } });
  if (existing && existing.status === 'active') {
    return { kind: 'room', roomId: room.id, room: roomPayload(room), habitId: existing.habit_id, alreadyMember: true };
  }
  if (existing && existing.status === 'kicked') { forbidden(res, '你已被移出该房间，无法再次加入'); return null; }
  const memberCount = await RoomMember.count({ where: { room_id: room.id, status: 'active' } });
  if (memberCount >= room.max_members) { conflict(res, '房间人数已满'); return null; }
  let habitId = existing && existing.habit_id ? existing.habit_id : null;
  if (habitId) {
    const stillMine = await Habit.findOne({ where: { id: habitId, user_id: req.userId }, attributes: ['id'] });
    if (!stillMine) habitId = null;
  }
  if (!habitId) habitId = (await cloneRoomHabit(req.userId, room.habit_template || {})).id;
  if (existing) {
    existing.status = 'active'; existing.habit_id = habitId; existing.role = 'member';
    await existing.save();
  } else {
    await RoomMember.create({ room_id: room.id, user_id: req.userId, role: 'member', habit_id: habitId, status: 'active' });
  }
  await notify(room.owner_id, 'room_joined', { roomId: room.id, roomName: room.name, from: publicUser(req.user) });
  await audit(req.userId, 'room_join', 'room', room.id, {});
  return { kind: 'room', roomId: room.id, room: roomPayload(room), habitId };
};

exports.createRoom = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  if (isNewAccount(req.user)) return forbidden(res, '新账号注册 24 小时内不能建房，明天再来');
  const body = req.body || {};
  const name = String(body.name || '').trim().slice(0, 30);
  const habitName = String(body.habitName || '').trim().slice(0, 50);
  if (!name || !habitName) return badRequest(res, '房间名和共同习惯名不能为空');
  if (!passFilter(res, name, habitName)) return undefined;
  const template = {
    habitName,
    icon: body.icon ? String(body.icon).slice(0, 500) : null,
    frequency: body.frequency === 'weekly' ? 'weekly' : 'daily',
    target: clampInt(body.target, 1, 100, 1)
  };
  const room = await Room.create({
    owner_id: req.userId,
    name,
    habit_template: template,
    cycle_days: body.cycleDays ? clampInt(body.cycleDays, 1, 365, null) : null,
    max_members: clampInt(body.maxMembers, 2, 30, 12),
    join_approval: asBool(body.joinApproval, false),
    status: 'active'
  });
  const habit = await cloneRoomHabit(req.userId, template);
  await RoomMember.create({
    room_id: room.id, user_id: req.userId, role: 'owner', habit_id: habit.id, status: 'active'
  });
  await audit(req.userId, 'room_create', 'room', room.id, { name });
  return success(res, { room: roomPayload(room, { memberCount: 1, role: 'owner' }), habitId: habit.id });
});

exports.listRooms = h(async (req, res) => {
  const mine = await RoomMember.findAll({ where: { user_id: req.userId, status: 'active' } });
  if (!mine.length) return success(res, []);
  const rooms = await Room.findAll({
    where: { id: { [Op.in]: mine.map((m) => m.room_id) }, status: 'active' },
    order: [['createdAt', 'DESC']]
  });
  const out = [];
  for (const room of rooms) {
    const memberCount = await RoomMember.count({ where: { room_id: room.id, status: 'active' } });
    const m = mine.find((x) => x.room_id === room.id);
    out.push(roomPayload(room, { memberCount, role: m.role, myHabitId: m.habit_id }));
  }
  return success(res, out);
});

exports.getRoom = h(async (req, res) => {
  const roomId = parseInt(req.params.id, 10);
  const room = await Room.findOne({ where: { id: roomId, status: 'active' } });
  if (!room) return notFound(res, '房间不存在或已解散');
  const me = await RoomMember.findOne({ where: { room_id: roomId, user_id: req.userId, status: 'active' } });
  if (!me) return forbidden(res, '你不是该房间成员');
  const members = await RoomMember.findAll({
    where: { room_id: roomId, status: 'active' }, order: [['createdAt', 'ASC']]
  });
  const userMap = await usersByIds(members.map((m) => m.user_id));
  const today = todayKey();
  const { startDate } = weekRange(today);

  // 今日墙：共同习惯一条，证据按成员 room 授权裁决；拉黑成员互隐
  const memberCards = [];
  for (const m of members) {
    if (m.user_id !== req.userId && await blockedPair(req.userId, m.user_id)) continue;
    const base = { ...publicUser(userMap.get(m.user_id)), role: m.role };
    const cards = m.habit_id ? await cardsForUser(m.user_id, 'room') : [];
    const card = cards.find((c) => c.habitId === m.habit_id);
    if (!card) {
      // 社交总开关关/未授权：只露成员身份，不露打卡数据
      memberCards.push({ ...base, checkedToday: false, tier: 'self', visible: false });
      continue;
    }
    const entry = { ...base, checkedToday: card.checkedToday, tier: card.tier, visible: true };
    if (card.evidence) entry.evidence = card.evidence;
    if (card.selfNote) entry.selfNote = card.selfNote;
    if (m.show_streak && card.streak !== undefined) entry.streak = card.streak;
    else if (m.show_streak) {
      const habit = await Habit.findByPk(m.habit_id, { attributes: ['streak'] });
      if (habit) entry.streak = Number(habit.streak) || 0;
    }
    memberCards.push(entry);
  }

  // 同修在场：逐房间授权 + 未过期心跳 + 社交开，5 分钟粒度，只见专注中与时长
  const presenceRows = await RoomPresence.findAll({
    where: { room_id: roomId, visible: true, expires_at: { [Op.gt]: new Date() } }
  });
  const presence = [];
  let presenceMinutes = 0;
  for (const p of presenceRows) {
    const member = members.find((m) => m.user_id === p.user_id);
    if (!member || !member.show_presence) continue;
    if (p.user_id !== req.userId && await blockedPair(req.userId, p.user_id)) continue;
    const s = await getSettings(p.user_id);
    if (!s.socialEnabled || await isBanned(p.user_id)) continue;
    const elapsedMin = Math.max(0, (Date.now() - new Date(p.started_at).getTime()) / 60000);
    presenceMinutes += elapsedMin;
    presence.push({
      ...publicUser(userMap.get(p.user_id)),
      minutesBucket: Math.floor(elapsedMin / 5) * 5
    });
  }

  // 集体进度：自报与佐证同权，不做个人排名
  const habitIds = members.map((m) => m.habit_id).filter(Boolean);
  let weekCheckins = 0; let totalCheckins = 0;
  if (habitIds.length) {
    [weekCheckins, totalCheckins] = await Promise.all([
      HabitCheckIn.count({ where: { habit_id: { [Op.in]: habitIds }, date: { [Op.between]: [startDate, today] } } }),
      HabitCheckIn.count({ where: { habit_id: { [Op.in]: habitIds } } })
    ]);
  }
  const daysElapsed = Math.round((new Date(`${today}T12:00:00Z`) - new Date(`${startDate}T12:00:00Z`)) / 86400000) + 1;
  const weekRate = members.length
    ? Math.min(1, Math.round((weekCheckins / (members.length * daysElapsed)) * 1000) / 1000)
    : 0;

  return success(res, {
    room: roomPayload(room, { memberCount: members.length }),
    members: memberCards,
    presence,
    collective: {
      weekRate,
      totalCheckins,
      // 在场不建历史：此处为当前同修累计分钟，非历史总和
      totalPresenceMinutes: Math.floor(presenceMinutes)
    },
    myHabitId: me.habit_id,
    myShowPresence: Boolean(me.show_presence),
    myShowStreak: Boolean(me.show_streak)
  });
});

exports.joinRoom = h(async (req, res) => {
  if (await guardWrite(req, res)) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const invite = await findValidInvite((req.body || {}).code);
  if (!invite || invite.type !== 'room') return badRequest(res, '邀请码无效或已过期');
  if (invite.owner_id === req.userId) return badRequest(res, '不能使用自己的邀请码');
  if (await blockedPair(req.userId, invite.owner_id)) return badRequest(res, '邀请码无效或已过期');
  const joined = await joinRoomByInvite(req, res, invite);
  if (!joined) return undefined;
  if (!joined.alreadyMember) { invite.used_count += 1; await invite.save(); }
  return success(res, joined);
});

const getMyMembership = (roomId, userId) =>
  RoomMember.findOne({ where: { room_id: roomId, user_id: userId, status: 'active' } });

exports.leaveRoom = h(async (req, res) => {
  const roomId = parseInt(req.params.id, 10);
  const me = await getMyMembership(roomId, req.userId);
  if (!me) return notFound(res, '你不是该房间成员');
  if (me.role === 'owner') return badRequest(res, '房主不能直接退出，请解散房间');
  me.status = 'left';
  await me.save();
  await RoomPresence.destroy({ where: { room_id: roomId, user_id: req.userId } });
  return success(res, { left: true });
});

exports.kickMember = h(async (req, res) => {
  const roomId = parseInt(req.params.id, 10);
  const room = await Room.findOne({ where: { id: roomId, status: 'active' } });
  if (!room) return notFound(res, '房间不存在或已解散');
  if (room.owner_id !== req.userId) return forbidden(res, '只有房主可以移出成员');
  const targetId = parseInt((req.body || {}).userId, 10);
  if (!targetId || targetId === req.userId) return badRequest(res, '移出对象不合法');
  const target = await getMyMembership(roomId, targetId);
  if (!target) return notFound(res, '该用户不是房间成员');
  target.status = 'kicked';
  await target.save();
  await RoomPresence.destroy({ where: { room_id: roomId, user_id: targetId } });
  await notify(targetId, 'room_kicked', { roomId, roomName: room.name });
  await audit(req.userId, 'room_kick', 'room', roomId, { targetId });
  return success(res, { kicked: true, userId: targetId });
});

exports.dissolveRoom = h(async (req, res) => {
  const roomId = parseInt(req.params.id, 10);
  const room = await Room.findOne({ where: { id: roomId, status: 'active' } });
  if (!room) return notFound(res, '房间不存在或已解散');
  if (room.owner_id !== req.userId) return forbidden(res, '只有房主可以解散房间');
  const members = await RoomMember.findAll({ where: { room_id: roomId, status: 'active' } });
  room.status = 'dissolved';
  await room.save();
  await RoomPresence.destroy({ where: { room_id: roomId } });
  for (const m of members) {
    if (m.user_id !== req.userId) await notify(m.user_id, 'room_dissolved', { roomId, roomName: room.name });
  }
  await audit(req.userId, 'room_dissolve', 'room', roomId, {});
  return success(res, { dissolved: true });
});

exports.putPresenceSettings = h(async (req, res) => {
  const roomId = parseInt(req.params.id, 10);
  const me = await getMyMembership(roomId, req.userId);
  if (!me) return notFound(res, '你不是该房间成员');
  const body = req.body || {};
  if (body.showPresence !== undefined) me.show_presence = Boolean(body.showPresence);
  if (body.showStreak !== undefined) me.show_streak = Boolean(body.showStreak);
  await me.save();
  if (!me.show_presence) await RoomPresence.destroy({ where: { room_id: roomId, user_id: req.userId } });
  return success(res, { showPresence: Boolean(me.show_presence), showStreak: Boolean(me.show_streak) });
});

exports.postPresence = h(async (req, res) => {
  const roomId = parseInt(req.params.id, 10);
  const me = await getMyMembership(roomId, req.userId);
  if (!me) return notFound(res, '你不是该房间成员');
  const visible = asBool((req.body || {}).visible, true);
  if (!visible) {
    await RoomPresence.destroy({ where: { room_id: roomId, user_id: req.userId } });
    return success(res, { visible: false });
  }
  if (await guardWrite(req, res)) return undefined;
  const settings = await getSettings(req.userId);
  if (!settings.socialEnabled) return forbidden(res, '请先开启社交');
  if (!me.show_presence) return forbidden(res, '请先开启「同修时可见我的专注状态」');
  const now = new Date();
  const existing = await RoomPresence.findOne({ where: { room_id: roomId, user_id: req.userId } });
  const stillAlive = existing && new Date(existing.expires_at) > now;
  const startedAt = stillAlive ? existing.started_at : now;
  const expiresAt = new Date(now.getTime() + 90000);
  if (existing) {
    existing.started_at = startedAt;
    existing.last_heartbeat_at = now;
    existing.visible = true;
    existing.expires_at = expiresAt;
    await existing.save();
  } else {
    await RoomPresence.create({
      room_id: roomId, user_id: req.userId, started_at: startedAt,
      last_heartbeat_at: now, visible: true, expires_at: expiresAt
    });
  }
  const elapsedMin = Math.max(0, (now.getTime() - new Date(startedAt).getTime()) / 60000);
  return success(res, { visible: true, minutesBucket: Math.floor(elapsedMin / 5) * 5, expiresAt });
});

// ================= 分享快照 / 评论请教 / 有收获 =================
const shareAudienceOf = async (shareId) => ShareAudience.findOne({ where: { share_id: shareId } });

// 受众层裁决：作者本人恒可见；他人需未撤回/未过期/未拉黑/作者社交开 + 受众命中
const canViewShare = async (share, viewerId) => {
  if (share.author_id === viewerId) return true;
  if (share.revoked_at) return false;
  if (share.expire_at && new Date(share.expire_at) <= new Date()) return false;
  if (await blockedPair(viewerId, share.author_id)) return false;
  const authorSettings = await getSettings(share.author_id);
  if (!authorSettings.socialEnabled || await isBanned(share.author_id)) return false;
  const audience = await shareAudienceOf(share.id);
  if (!audience) return false;
  if (audience.audience_type === 'friend_all') return areFriends(viewerId, share.author_id);
  if (audience.audience_type === 'follower_all') return isFollowing(viewerId, share.author_id);
  if (audience.audience_type === 'user') return audience.audience_id === viewerId;
  if (audience.audience_type === 'room') {
    const member = await RoomMember.findOne({
      where: { room_id: audience.audience_id, user_id: viewerId, status: 'active' }
    });
    return Boolean(member);
  }
  return false;
};

const sharePayload = async (share, viewerId, userMap, audience) => {
  const [reactionCount, commentCount, myReaction, myFavorite] = await Promise.all([
    ShareReaction.count({ where: { share_id: share.id } }),
    ShareComment.count({ where: { share_id: share.id, deleted_at: null } }),
    ShareReaction.findOne({ where: { share_id: share.id, user_id: viewerId } }),
    ShareFavorite.findOne({ where: { share_id: share.id, user_id: viewerId } })
  ]);
  const payload = {
    id: share.id,
    author: publicUser(userMap.get(share.author_id)),
    type: share.type,
    title: share.title,
    body: share.body_snapshot,
    commentEnabled: Boolean(share.comment_enabled),
    expireAt: share.expire_at,
    revoked: Boolean(share.revoked_at),
    createdAt: share.createdAt,
    reactionCount,
    reactedByMe: Boolean(myReaction),
    favorited: Boolean(myFavorite),
    commentCount,
    isMine: share.author_id === viewerId,
    audienceType: audience ? audience.audience_type : null
  };
  if (share.author_id === viewerId && audience) payload.audienceId = audience.audience_id;
  // G-P1 署名链：成果卡标注方案来源
  if (share.source_template_id) {
    const tpl = await Template.findByPk(share.source_template_id);
    if (tpl) {
      const authorMap = await usersByIds([tpl.author_id]);
      payload.sourceTemplate = {
        id: tpl.id, title: tpl.title,
        author: publicUser(authorMap.get(tpl.author_id)),
        delisted: tpl.status !== 'active'
      };
    }
  }
  return payload;
};

exports.createShare = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  if (isNewAccount(req.user)) return forbidden(res, '新账号注册 24 小时内不能发分享，明天再来');
  const body = req.body || {};
  const { type, audienceType } = body;
  if (!['achievement', 'weekly', 'note_snippet'].includes(type)) return badRequest(res, 'type 不合法');
  if (!['friend_all', 'follower_all', 'room', 'user', 'self'].includes(audienceType)) return badRequest(res, 'audienceType 不合法');
  const title = String(body.title || '').trim().slice(0, 100);
  const text = String(body.body || '').trim();
  if (!title || !text) return badRequest(res, '标题和内容不能为空');
  const maxBody = type === 'note_snippet' ? 1000 : 2000;
  if (text.length > maxBody) return badRequest(res, `内容不能超过 ${maxBody} 字`);
  if (!passFilter(res, title, text)) return undefined;

  let audienceId = null;
  if (audienceType === 'room') {
    audienceId = parseInt(body.audienceId, 10);
    const member = audienceId && await RoomMember.findOne({
      where: { room_id: audienceId, user_id: req.userId, status: 'active' }
    });
    if (!member) return forbidden(res, '你不是该房间成员，不能分享到该房间');
  } else if (audienceType === 'user') {
    audienceId = parseInt(body.audienceId, 10);
    if (!audienceId || !(await areFriends(req.userId, audienceId))) return forbidden(res, '只能分享给互关好友');
    if (await blockedPair(req.userId, audienceId)) return forbidden(res, '无法分享给该用户');
  }
  // 署名来源：只能标注自己导入过（或自己发布）的方案
  let sourceTemplateId = null; let sourceAuthorId = null;
  const requestedSource = parseInt(body.sourceTemplateId, 10) || null;
  if (requestedSource) {
    const tpl = await Template.findByPk(requestedSource);
    const use = tpl && await TemplateUse.findOne({ where: { template_id: tpl.id, user_id: req.userId, status: 'active' } });
    if (!tpl || (!use && tpl.author_id !== req.userId)) return badRequest(res, '只能标注你正在用的方案来源');
    sourceTemplateId = tpl.id;
    sourceAuthorId = tpl.author_id;
  }
  const settings = await getSettings(req.userId);
  const share = await Share.create({
    source_template_id: sourceTemplateId,
    source_author_id: sourceAuthorId,
    author_id: req.userId,
    type,
    title,
    body_snapshot: text,
    source_ref: body.sourceRef ? String(body.sourceRef).slice(0, 200) : null,
    comment_enabled: settings.commentPolicy === 'none' ? false : asBool(body.commentEnabled, true),
    expire_at: body.expireDays ? new Date(Date.now() + clampInt(body.expireDays, 1, 365, 30) * 86400000) : null
  });
  const audience = await ShareAudience.create({
    share_id: share.id,
    audience_type: audienceType === 'self' ? 'user' : audienceType,
    audience_id: audienceType === 'self' ? req.userId : audienceId
  });
  await audit(req.userId, 'share_create', 'share', share.id, { type, audienceType });
  const userMap = await usersByIds([req.userId]);
  return success(res, await sharePayload(share, req.userId, userMap, audience));
});

exports.listShares = h(async (req, res) => {
  const me = req.userId;
  const fids = await friendIds(me);
  const myRoomIds = (await RoomMember.findAll({ where: { user_id: me, status: 'active' }, attributes: ['room_id'] }))
    .map((m) => m.room_id);
  const following = await followingIds(me);
  const audienceWhere = [
    { audience_type: 'user', audience_id: me },
    ...(myRoomIds.length ? [{ audience_type: 'room', audience_id: { [Op.in]: myRoomIds } }] : []),
    ...(fids.length ? [{ audience_type: 'friend_all' }] : []),
    ...(following.length ? [{ audience_type: 'follower_all' }] : [])
  ];
  const audiences = await ShareAudience.findAll({ where: { [Op.or]: audienceWhere } });
  const audienceByShare = new Map(audiences.map((a) => [a.share_id, a]));
  const candidateIds = [...audienceByShare.keys()];
  const shares = await Share.findAll({
    where: {
      [Op.or]: [
        { author_id: me, revoked_at: null },
        ...(candidateIds.length ? [{ id: { [Op.in]: candidateIds } }] : [])
      ]
    },
    order: [['createdAt', 'DESC']],
    limit: 200
  });
  // friend_all 需作者确为好友（受众表无作者信息，逐条裁决）
  const visible = [];
  for (const share of shares) {
    if (await canViewShare(share, me)) visible.push(share);
    if (visible.length >= 100) break;
  }
  const missingAudienceIds = visible.filter((s) => !audienceByShare.has(s.id)).map((s) => s.id);
  if (missingAudienceIds.length) {
    const extra = await ShareAudience.findAll({ where: { share_id: { [Op.in]: missingAudienceIds } } });
    for (const a of extra) audienceByShare.set(a.share_id, a);
  }
  const userMap = await usersByIds(visible.map((s) => s.author_id));
  const out = [];
  for (const share of visible) out.push(await sharePayload(share, me, userMap, audienceByShare.get(share.id)));
  return success(res, out);
});

exports.deleteShare = h(async (req, res) => {
  const share = await Share.findOne({ where: { id: req.params.id, author_id: req.userId } });
  if (!share) return notFound(res, '分享不存在');
  if (!share.revoked_at) {
    share.revoked_at = new Date();
    await share.save();
    await audit(req.userId, 'share_revoke', 'share', share.id, {});
  }
  return success(res, { revoked: true });
});

const commentPayload = (c, viewerId, userMap) => ({
  id: c.id,
  shareId: c.share_id,
  author: publicUser(userMap.get(c.author_id)),
  kind: c.kind,
  body: c.body,
  isPinned: Boolean(c.is_pinned),
  resolvedAt: c.resolved_at,
  createdAt: c.createdAt,
  isMine: c.author_id === viewerId
});

exports.listComments = h(async (req, res) => {
  const share = await Share.findByPk(req.params.id);
  if (!share || !(await canViewShare(share, req.userId))) return notFound(res, '分享不存在');
  const comments = await ShareComment.findAll({
    where: { share_id: share.id, deleted_at: null },
    order: [['is_pinned', 'DESC'], ['createdAt', 'ASC']]
  });
  const visible = [];
  for (const c of comments) {
    if (c.author_id !== req.userId && await blockedPair(req.userId, c.author_id)) continue;
    visible.push(c);
  }
  const userMap = await usersByIds(visible.map((c) => c.author_id));
  return success(res, visible.map((c) => commentPayload(c, req.userId, userMap)));
});

exports.createComment = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const share = await Share.findByPk(req.params.id);
  if (!share || !(await canViewShare(share, req.userId))) return notFound(res, '分享不存在');
  if (share.revoked_at || (share.expire_at && new Date(share.expire_at) <= new Date())) {
    return badRequest(res, '该分享已撤回或过期');
  }
  const authorSettings = await getSettings(share.author_id);
  if (!share.comment_enabled || authorSettings.commentPolicy === 'none') {
    return forbidden(res, '作者已关闭评论');
  }
  const body = req.body || {};
  const kind = body.kind === 'question' ? 'question' : 'comment';
  const text = String(body.body || '').trim();
  if (!text) return badRequest(res, '评论内容不能为空');
  if (text.length > 500) return badRequest(res, '评论不能超过 500 字');
  if (!passFilter(res, text)) return undefined;
  const hourAgo = new Date(Date.now() - 3600000);
  const recent = await ShareComment.count({
    where: { author_id: req.userId, createdAt: { [Op.gt]: hourAgo } }
  });
  if (recent >= 30) return forbidden(res, '评论太频繁，请稍后再试');
  const comment = await ShareComment.create({
    share_id: share.id, author_id: req.userId, kind, body: text
  });
  if (share.author_id !== req.userId) {
    await notify(share.author_id, kind === 'question' ? 'question' : 'comment', {
      shareId: share.id, commentId: comment.id, from: publicUser(req.user),
      preview: text.slice(0, 80)
    });
  }
  const userMap = await usersByIds([req.userId]);
  return success(res, commentPayload(comment, req.userId, userMap));
});

exports.deleteComment = h(async (req, res) => {
  const comment = await ShareComment.findByPk(req.params.id);
  if (!comment || comment.deleted_at) return notFound(res, '评论不存在');
  const share = await Share.findByPk(comment.share_id);
  const isCommentAuthor = comment.author_id === req.userId;
  const isShareAuthor = share && share.author_id === req.userId;
  if (!isCommentAuthor && !isShareAuthor) return forbidden(res, '无权删除该评论');
  comment.deleted_at = new Date();
  comment.is_pinned = false;
  await comment.save();
  await audit(req.userId, 'comment_delete', 'comment', comment.id, { byShareAuthor: Boolean(isShareAuthor && !isCommentAuthor) });
  return success(res, { deleted: true });
});

exports.resolveComment = h(async (req, res) => {
  const comment = await ShareComment.findByPk(req.params.id);
  if (!comment || comment.deleted_at) return notFound(res, '评论不存在');
  const share = await Share.findByPk(comment.share_id);
  if (!share || share.author_id !== req.userId) return forbidden(res, '只有分享作者可以标记已解答');
  if (comment.kind !== 'question') return badRequest(res, '只有请教可以标记已解答');
  if (!comment.resolved_at) {
    comment.resolved_at = new Date();
    await comment.save();
    if (comment.author_id !== req.userId) {
      await notify(comment.author_id, 'question_resolved', { shareId: share.id, commentId: comment.id, from: publicUser(req.user) });
    }
  }
  const userMap = await usersByIds([comment.author_id]);
  return success(res, commentPayload(comment, req.userId, userMap));
});

exports.pinComment = h(async (req, res) => {
  const comment = await ShareComment.findByPk(req.params.id);
  if (!comment || comment.deleted_at) return notFound(res, '评论不存在');
  const share = await Share.findByPk(comment.share_id);
  if (!share || share.author_id !== req.userId) return forbidden(res, '只有分享作者可以置顶评论');
  if (comment.is_pinned) {
    comment.is_pinned = false;
    await comment.save();
  } else {
    await ShareComment.update({ is_pinned: false }, { where: { share_id: share.id } });
    comment.is_pinned = true;
    await comment.save();
  }
  const userMap = await usersByIds([comment.author_id]);
  return success(res, commentPayload(comment, req.userId, userMap));
});

exports.reactShare = h(async (req, res) => {
  if (await guardWrite(req, res)) return undefined;
  const share = await Share.findByPk(req.params.id);
  if (!share || !(await canViewShare(share, req.userId))) return notFound(res, '分享不存在');
  const existing = await ShareReaction.findOne({ where: { share_id: share.id, user_id: req.userId } });
  let reacted;
  if (existing) { await existing.destroy(); reacted = false; } else {
    await ShareReaction.create({ share_id: share.id, user_id: req.userId, kind: 'learned' });
    reacted = true;
    if (share.author_id !== req.userId) {
      await notify(share.author_id, 'reaction', { shareId: share.id, from: publicUser(req.user) });
    }
  }
  const count = await ShareReaction.count({ where: { share_id: share.id } });
  return success(res, { reacted, reactionCount: count });
});

// ================= 举报 / admin 处理 =================
exports.createReport = h(async (req, res) => {
  const body = req.body || {};
  const targetType = body.targetType;
  const targetId = parseInt(body.targetId, 10);
  const category = REPORT_CATEGORIES[body.category];
  if (!['share', 'comment', 'room', 'user', 'template', 'message'].includes(targetType) || !targetId) return badRequest(res, '举报对象不合法');
  if (!category) return badRequest(res, '举报分类不合法');
  const detail = body.detail ? String(body.detail).trim().slice(0, 500) : null;

  // 附证据快照：举报后对方删帖不影响审核
  let snapshot = null; let ownerId = null;
  if (targetType === 'share') {
    const share = await Share.findByPk(targetId);
    if (!share) return notFound(res, '举报对象不存在');
    ownerId = share.author_id;
    snapshot = { title: share.title, body: share.body_snapshot, authorId: share.author_id, createdAt: share.createdAt };
  } else if (targetType === 'comment') {
    const comment = await ShareComment.findByPk(targetId);
    if (!comment) return notFound(res, '举报对象不存在');
    ownerId = comment.author_id;
    snapshot = { body: comment.body, authorId: comment.author_id, shareId: comment.share_id, createdAt: comment.createdAt };
  } else if (targetType === 'room') {
    const room = await Room.findByPk(targetId);
    if (!room) return notFound(res, '举报对象不存在');
    ownerId = room.owner_id;
    snapshot = { name: room.name, ownerId: room.owner_id, habitTemplate: room.habit_template };
  } else if (targetType === 'template') {
    const tpl = await Template.findByPk(targetId);
    if (!tpl) return notFound(res, '举报对象不存在');
    ownerId = tpl.author_id;
    snapshot = { title: tpl.title, description: tpl.description, structure: tpl.structure_json, authorId: tpl.author_id, createdAt: tpl.createdAt };
  } else if (targetType === 'message') {
    const msg = await Message.findByPk(targetId);
    if (!msg || (msg.sender_id !== req.userId && !(await memberOf(msg.conversation_id, req.userId)))) {
      return notFound(res, '举报对象不存在');
    }
    ownerId = msg.sender_id;
    // 附前后上下文快照：举报后对方撤回不影响审核
    const context = await Message.findAll({
      where: { conversation_id: msg.conversation_id, id: { [Op.between]: [msg.id - 5, msg.id + 5] } },
      order: [['id', 'ASC']]
    });
    snapshot = {
      message: {
        id: msg.id, kind: msg.kind, body: msg.body, senderId: msg.sender_id, createdAt: msg.createdAt,
        // 语音消息取证：时长/转写状态/已转写文本 + 存储定位（快照仅管理员可见）
        ...(msg.kind === 'voice' ? {
          durationSec: msg.duration_sec, transcriptStatus: msg.transcript_status,
          transcript: msg.transcript_status === 'done' ? msg.transcript : null,
          audioStorage: msg.audio_storage, audioKey: msg.audio_key
        } : {})
      },
      context: context.map((m) => ({ id: m.id, senderId: m.sender_id, kind: m.kind, body: m.body, createdAt: m.createdAt }))
    };
  } else {
    const user = await User.findByPk(targetId, { attributes: ['id', 'nickname', 'username', 'avatar'] });
    if (!user) return notFound(res, '举报对象不存在');
    ownerId = user.id;
    snapshot = { nickname: user.nickname, username: user.username, avatar: user.avatar };
  }
  if (ownerId === req.userId) return badRequest(res, '不能举报自己的内容');
  const dup = await Report.findOne({
    where: { reporter_id: req.userId, target_type: targetType, target_id: targetId, status: 'pending' }
  });
  if (dup) return conflict(res, '你已举报过该内容，正在处理中');
  const report = await Report.create({
    reporter_id: req.userId, target_type: targetType, target_id: targetId,
    category, detail, evidence_snapshot: snapshot, status: 'pending'
  });
  await audit(req.userId, 'report_create', targetType, targetId, { reportId: report.id, category });
  return success(res, { id: report.id, status: report.status });
});

exports.adminListReports = h(async (req, res) => {
  const status = ['pending', 'handled', 'dismissed'].includes(req.query.status) ? req.query.status : null;
  const reports = await Report.findAll({
    where: status ? { status } : {},
    order: [['createdAt', 'DESC']],
    limit: 200
  });
  const userMap = await usersByIds(reports.map((r) => r.reporter_id));
  return success(res, reports.map((r) => ({
    id: r.id,
    reporter: publicUser(userMap.get(r.reporter_id)),
    targetType: r.target_type,
    targetId: r.target_id,
    category: r.category,
    detail: r.detail,
    evidenceSnapshot: r.evidence_snapshot,
    status: r.status,
    handledBy: r.handled_by,
    handledAt: r.handled_at,
    result: r.result,
    createdAt: r.createdAt
  })));
});

exports.adminHandleReport = h(async (req, res) => {
  const report = await Report.findByPk(req.params.id);
  if (!report) return notFound(res, '举报不存在');
  if (report.status !== 'pending') return conflict(res, '该举报已处理');
  const action = (req.body || {}).action;
  if (!['dismiss', 'delete_content', 'mute_7d', 'ban_social'].includes(action)) return badRequest(res, 'action 不合法');
  if (action === 'delete_content' && report.target_type === 'user') {
    return badRequest(res, '举报对象为用户时请使用禁言或封社交');
  }

  // 定位内容作者（处罚对象）
  let ownerId = null;
  if (report.target_type === 'share') {
    const share = await Share.findByPk(report.target_id);
    ownerId = share ? share.author_id : null;
    if (share && action !== 'dismiss' && !share.revoked_at) { share.revoked_at = new Date(); await share.save(); }
  } else if (report.target_type === 'comment') {
    const comment = await ShareComment.findByPk(report.target_id);
    ownerId = comment ? comment.author_id : null;
    if (comment && action !== 'dismiss' && !comment.deleted_at) {
      comment.deleted_at = new Date(); comment.is_pinned = false; await comment.save();
    }
  } else if (report.target_type === 'room') {
    const room = await Room.findByPk(report.target_id);
    ownerId = room ? room.owner_id : null;
    if (room && action === 'delete_content' && room.status === 'active') {
      room.status = 'dissolved'; await room.save();
      await RoomPresence.destroy({ where: { room_id: room.id } });
    }
  } else if (report.target_type === 'template') {
    const tpl = await Template.findByPk(report.target_id);
    ownerId = tpl ? tpl.author_id : null;
    if (tpl && action !== 'dismiss' && tpl.status === 'active') { tpl.status = 'delisted'; await tpl.save(); }
  } else if (report.target_type === 'message') {
    const msg = await Message.findByPk(report.target_id);
    ownerId = msg ? msg.sender_id : null;
    if (msg && action !== 'dismiss' && !msg.recalled_at) { msg.recalled_at = new Date(); await msg.save(); }
  } else {
    ownerId = report.target_id;
  }

  if ((action === 'mute_7d' || action === 'ban_social') && ownerId) {
    await SocialSanction.create({
      user_id: ownerId,
      type: action === 'mute_7d' ? 'mute_social' : 'ban_social',
      until_at: action === 'mute_7d' ? new Date(Date.now() + 7 * 86400000) : null,
      reason: `举报处理：${report.category}`,
      operator_id: req.userId
    });
    if (action === 'ban_social') await RoomPresence.destroy({ where: { user_id: ownerId } });
    await notify(ownerId, 'sanction', {
      type: action === 'mute_7d' ? 'mute_social' : 'ban_social',
      untilAt: action === 'mute_7d' ? new Date(Date.now() + 7 * 86400000) : null,
      contact: CONTACT
    });
  }

  report.status = action === 'dismiss' ? 'dismissed' : 'handled';
  report.handled_by = req.userId;
  report.handled_at = new Date();
  report.result = action;
  await report.save();
  await audit(req.userId, 'report_handle', report.target_type, report.target_id, { reportId: report.id, action, ownerId });
  // 举报者只收到成立/不成立，不透露处罚细节
  await notify(report.reporter_id, 'report_result', {
    reportId: report.id, outcome: action === 'dismiss' ? 'not_upheld' : 'upheld'
  });
  return success(res, { id: report.id, status: report.status, result: report.result });
});

// ================= 通知 =================
exports.listNotifications = h(async (req, res) => {
  const rows = await SocialNotification.findAll({
    where: { user_id: req.userId },
    order: [['createdAt', 'DESC']],
    limit: 100
  });
  const unread = await SocialNotification.count({ where: { user_id: req.userId, read_at: null } });
  return success(res, {
    unread,
    notifications: rows.map((n) => ({
      id: n.id, type: n.type, payload: n.payload, readAt: n.read_at, createdAt: n.createdAt
    }))
  });
});

exports.readNotifications = h(async (req, res) => {
  const ids = Array.isArray((req.body || {}).ids) ? req.body.ids.map((x) => parseInt(x, 10)).filter(Boolean) : null;
  await SocialNotification.update(
    { read_at: new Date() },
    { where: { user_id: req.userId, read_at: null, ...(ids && ids.length ? { id: { [Op.in]: ids } } : {}) } }
  );
  // 戳同步标已读
  await Poke.update({ read_at: new Date() }, { where: { to_id: req.userId, read_at: null } });
  const unread = await SocialNotification.count({ where: { user_id: req.userId, read_at: null } });
  return success(res, { unread });
});

// ================= G-P1 模板分享闭环 =================
// 发布：计划块/习惯组合 -> 活模板（自动脱敏：只留相对时段结构，剔除具体日期/笔记正文/链接）。
// 导入：小安适配预览 diff（规则引擎无 BYOK 可用，有 BYOK 语义适配）-> 确认落库带 source 标记。
// 回流：匿名聚合（<3 人只显「有人在用」），点感谢作者才实名。默认口径老大已拍板。
const TEMPLATE_AUDIENCES = ['mutual', 'follower', 'users', 'room'];
const ANCHOR_MIN = 7 * 60; // 相对时间锚点：默认起床 07:00，结构只存 offsetMin
const parseClock = (v) => {
  const m = String(v || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const min = Number(m[1]) * 60 + Number(m[2]);
  return min >= 0 && min < 1440 ? min : null;
};
const fmtClock = (min) => {
  const v = Math.max(0, Math.min(1439, Math.round(min)));
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
};
const bucketLabel = (min) => {
  if (min === null || min === undefined) return '全天';
  if (min < 330) return '深夜';
  if (min < 540) return '清晨';
  if (min < 690) return '上午';
  if (min < 840) return '午间';
  if (min < 1080) return '下午';
  if (min < 1320) return '晚间';
  return '睡前';
};
const relativeOf = (clock) => {
  const min = parseClock(clock);
  if (min === null) return { label: '全天', offsetMin: null };
  return { label: bucketLabel(min), offsetMin: min - ANCHOR_MIN };
};
const relativeText = (rel) => {
  if (!rel || rel.offsetMin === null || rel.offsetMin === undefined) return '全天';
  const abs = Math.abs(rel.offsetMin);
  const span = abs >= 60 ? `${Math.floor(abs / 60)} 小时${abs % 60 ? `${abs % 60} 分钟` : ''}` : `${abs} 分钟`;
  if (rel.offsetMin === 0) return `${rel.label} · 起床时`;
  return rel.offsetMin > 0 ? `${rel.label} · 起床后 ${span}` : `${rel.label} · 起床前 ${span}`;
};
// 脱敏：链接/日期/手机号一律抹掉，模板不含引流
const sanitizeTemplateText = (text) => String(text || '')
  .replace(/https?:\/\/[^\s]+/gi, '[链接已移除]')
  .replace(/\bwww\.[^\s]+/gi, '[链接已移除]')
  .replace(/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g, '[日期已移除]')
  .replace(/1[3-9]\d{9}/g, '[号码已移除]')
  .trim();

// 从作者自己的习惯/计划块构建脱敏结构（发布预览与正式发布共用，服务端重建防篡改）
const buildTemplateStructure = async (userId, body) => {
  const habitIds = [...new Set((Array.isArray(body.habitIds) ? body.habitIds : []).map((x) => parseInt(x, 10)).filter(Boolean))].slice(0, 20);
  let blockIds = [...new Set((Array.isArray(body.scheduleBlockIds) ? body.scheduleBlockIds : []).map((x) => parseInt(x, 10)).filter(Boolean))].slice(0, 30);
  const stripped = [];
  let planTodoBlocks = [];
  const planId = parseInt(body.planId, 10) || null;
  if (planId) {
    const { Plan, PlanBlock } = require('../models');
    const plan = await Plan.findOne({ where: { id: planId, user_id: userId } });
    if (!plan) return { error: '计划不存在' };
    const linked = await ScheduleBlock.findAll({ where: { user_id: userId, plan_id: planId }, attributes: ['id'] });
    blockIds = [...new Set([...blockIds, ...linked.map((b) => b.id)])].slice(0, 30);
    if (!linked.length) {
      // 无排期块时取计划里的待办/标题块文字作结构（正文笔记不带）
      const rows = await PlanBlock.findAll({ where: { plan_id: planId }, order: [['order', 'ASC']] });
      planTodoBlocks = rows
        .filter((r) => ['todo', 'heading'].includes(r.type))
        .map((r) => sanitizeTemplateText(r.content?.text || r.content?.title || ''))
        .filter(Boolean).slice(0, 30);
      if (rows.length > planTodoBlocks.length) stripped.push('计划中的笔记正文/图片等内容未带入模板，只保留待办与标题结构');
    }
  }
  const habits = habitIds.length
    ? await Habit.findAll({ where: { id: { [Op.in]: habitIds }, user_id: userId } }) : [];
  const blocks = blockIds.length
    ? await ScheduleBlock.findAll({ where: { id: { [Op.in]: blockIds }, user_id: userId }, order: [['scheduled_date', 'ASC'], ['start_time', 'ASC']] }) : [];
  if (!habits.length && !blocks.length && !planTodoBlocks.length) {
    return { error: '至少选一个习惯或计划块再发布' };
  }
  const habitItems = [];
  for (const habit of habits) {
    const name = sanitizeTemplateText(habit.name).slice(0, 60);
    if (!name || !checkContent(name).ok) { stripped.push(`习惯「${String(habit.name).slice(0, 20)}」未通过内容过滤，已剔除`); continue; }
    if (habit.description) stripped.push(`习惯「${name}」的个人备注未带入模板`);
    habitItems.push({
      name,
      icon: habit.icon && !/^https?:/i.test(habit.icon) ? String(habit.icon).slice(0, 100) : null,
      color: habit.color || null,
      category: habit.category ? sanitizeTemplateText(habit.category).slice(0, 30) : null,
      frequency: habit.frequency === 'weekly' ? 'weekly' : 'daily',
      target: Math.max(1, Math.min(20, Number(habit.target) || 1)),
      relative: relativeOf(habit.reminderTime)
    });
  }
  const baseDate = blocks.length ? String(blocks[0].scheduled_date).slice(0, 10) : null;
  const blockItems = [];
  for (const block of blocks) {
    const title = sanitizeTemplateText(block.title).slice(0, 80);
    if (!title || !checkContent(title).ok) { stripped.push(`计划块「${String(block.title).slice(0, 20)}」未通过内容过滤，已剔除`); continue; }
    const date = String(block.scheduled_date).slice(0, 10);
    const dayOffset = baseDate
      ? Math.max(0, Math.min(30, Math.round((new Date(`${date}T00:00:00Z`) - new Date(`${baseDate}T00:00:00Z`)) / 86400000)))
      : 0;
    blockItems.push({
      title,
      durationMinutes: Math.max(5, Math.min(480, Number(block.duration_minutes) || 60)),
      dayOffset,
      relative: relativeOf(block.start_time)
    });
  }
  for (const title of planTodoBlocks) {
    if (!checkContent(title).ok) continue;
    blockItems.push({ title: title.slice(0, 80), durationMinutes: 30, dayOffset: 0, relative: { label: '全天', offsetMin: null } });
  }
  if (blocks.length) stripped.push('计划块的具体日期已转成相对天数（第 1 天/第 2 天…），钟点转成相对时段');
  if (!habitItems.length && !blockItems.length) return { error: '选中的内容脱敏后为空，换一组再试' };
  return { structure: { habits: habitItems, blocks: blockItems }, stripped: [...new Set(stripped)] };
};

const canViewTemplate = async (tpl, viewerId) => {
  if (!tpl) return false;
  if (tpl.author_id === viewerId) return true;
  if (tpl.status !== 'active') return false;
  if (await blockedPair(viewerId, tpl.author_id)) return false;
  const authorSettings = await getSettings(tpl.author_id);
  if (!authorSettings.socialEnabled || await isBanned(tpl.author_id)) return false;
  if (tpl.audience === 'mutual') return areFriends(viewerId, tpl.author_id);
  if (tpl.audience === 'follower') return isFollowing(viewerId, tpl.author_id);
  if (tpl.audience === 'users') return Array.isArray(tpl.audience_ids) && tpl.audience_ids.includes(viewerId);
  if (tpl.audience === 'room') {
    if (!tpl.room_id) return false;
    const member = await RoomMember.findOne({ where: { room_id: tpl.room_id, user_id: viewerId, status: 'active' } });
    return Boolean(member);
  }
  return false;
};

// 执行回流聚合：自导入不计；<3 人只显「有人在用」防反推；感谢者实名（本人同意）
const templateStats = async (tpl, { forAuthor = false } = {}) => {
  if (tpl.status !== 'active') return { delisted: true, label: '已下架，回流已停止' };
  const uses = await TemplateUse.findAll({
    where: { template_id: tpl.id, status: 'active', user_id: { [Op.ne]: tpl.author_id } }
  });
  const thankedIds = uses.filter((u) => u.thanked_at).map((u) => u.user_id);
  const thanked = forAuthor && thankedIds.length
    ? [...(await usersByIds(thankedIds)).values()].map(publicUser) : [];
  if (uses.length < 3) {
    return {
      users: null, someoneUsing: uses.length > 0,
      label: uses.length ? '有人在用' : '还没有人用',
      ...(forAuthor ? { thanked } : {})
    };
  }
  const today = todayKey();
  const last7 = addDays(today, -6);
  const persistDays = [];
  let weekActive = 0; let retentionBase = 0; let retained = 0;
  for (const use of uses) {
    const habitIds = (use.adapted_json?.habitIds || []).filter(Boolean);
    let days = new Set();
    if (habitIds.length) {
      const checkins = await HabitCheckIn.findAll({
        where: { habit_id: { [Op.in]: habitIds } }, attributes: ['date']
      });
      days = new Set(checkins.map((c) => String(c.date).slice(0, 10)));
    }
    persistDays.push(days.size);
    const activeThisWeek = [...days].some((d) => d >= last7 && d <= today);
    if (activeThisWeek) weekActive += 1;
    const startedDay = String(use.started_at instanceof Date ? use.started_at.toISOString() : use.started_at).slice(0, 10);
    if (startedDay <= addDays(today, -7)) {
      retentionBase += 1;
      if (activeThisWeek) retained += 1;
    }
  }
  const avgPersistDays = persistDays.length
    ? Math.round((persistDays.reduce((a, b) => a + b, 0) / persistDays.length) * 10) / 10 : 0;
  return {
    users: uses.length, someoneUsing: true,
    label: `${uses.length} 人在用 · 平均坚持 ${avgPersistDays} 天`,
    avgPersistDays, weekActive,
    retention7: retentionBase ? Math.round((retained / retentionBase) * 100) : null,
    ...(forAuthor ? { thanked } : {})
  };
};

const templatePayload = async (tpl, viewerId, userMap, { withStructure = true } = {}) => {
  const [favorite, myUse] = await Promise.all([
    TemplateFavorite.findOne({ where: { user_id: viewerId, template_id: tpl.id } }),
    TemplateUse.findOne({ where: { user_id: viewerId, template_id: tpl.id } })
  ]);
  const structure = tpl.structure_json || {};
  return {
    id: tpl.id,
    author: publicUser(userMap.get(tpl.author_id)),
    title: tpl.title,
    description: tpl.description || null,
    audience: tpl.audience,
    status: tpl.status,
    version: tpl.version,
    isMine: tpl.author_id === viewerId,
    favorited: Boolean(favorite),
    imported: Boolean(myUse && myUse.status === 'active'),
    thanked: Boolean(myUse && myUse.thanked_at),
    habitCount: (structure.habits || []).length,
    blockCount: (structure.blocks || []).length,
    ...(withStructure ? {
      structure: {
        habits: (structure.habits || []).map((x) => ({ ...x, relativeText: relativeText(x.relative) })),
        blocks: (structure.blocks || []).map((x) => ({ ...x, relativeText: relativeText(x.relative) }))
      }
    } : {}),
    stats: await templateStats(tpl, { forAuthor: tpl.author_id === viewerId }),
    createdAt: tpl.createdAt
  };
};

// 发布预览：先看脱敏结果，逐项确认后再发布
exports.previewTemplate = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const built = await buildTemplateStructure(req.userId, req.body || {});
  if (built.error) return badRequest(res, built.error);
  return success(res, {
    structure: {
      habits: built.structure.habits.map((x) => ({ ...x, relativeText: relativeText(x.relative) })),
      blocks: built.structure.blocks.map((x) => ({ ...x, relativeText: relativeText(x.relative) }))
    },
    stripped: built.stripped
  });
});

exports.createTemplate = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  if (isNewAccount(req.user)) return forbidden(res, '新账号注册 24 小时内不能发布模板，明天再来');
  const body = req.body || {};
  const title = sanitizeTemplateText(body.title).slice(0, 100);
  const description = body.description ? sanitizeTemplateText(body.description).slice(0, 500) : null;
  if (!title) return badRequest(res, '模板标题不能为空');
  if (!passFilter(res, title, description)) return undefined;
  const audience = TEMPLATE_AUDIENCES.includes(body.audience) ? body.audience : 'mutual';
  let audienceIds = null; let roomId = null;
  if (audience === 'users') {
    audienceIds = [...new Set((Array.isArray(body.audienceIds) ? body.audienceIds : [])
      .map((x) => parseInt(x, 10)).filter((x) => x && x !== req.userId))].slice(0, 50);
    if (!audienceIds.length) return badRequest(res, '指定好友受众至少选一位互关好友');
    for (const uid of audienceIds) {
      if (!(await areFriends(req.userId, uid))) return forbidden(res, '指定受众只能是互关好友');
    }
  }
  if (audience === 'room') {
    roomId = parseInt(body.roomId, 10) || null;
    const member = roomId && await RoomMember.findOne({ where: { room_id: roomId, user_id: req.userId, status: 'active' } });
    if (!member) return forbidden(res, '你不是该房间成员，不能发布到该房间');
  }
  const built = await buildTemplateStructure(req.userId, body);
  if (built.error) return badRequest(res, built.error);
  const tpl = await Template.create({
    author_id: req.userId, title, description,
    structure_json: built.structure, audience,
    audience_ids: audienceIds, room_id: roomId, status: 'active'
  });
  await audit(req.userId, 'template_create', 'template', tpl.id, { audience });
  const userMap = await usersByIds([req.userId]);
  return success(res, { ...(await templatePayload(tpl, req.userId, userMap)), stripped: built.stripped });
});

exports.listMyTemplates = h(async (req, res) => {
  const rows = await Template.findAll({ where: { author_id: req.userId }, order: [['createdAt', 'DESC']], limit: 100 });
  const userMap = await usersByIds([req.userId]);
  const out = [];
  for (const tpl of rows) out.push(await templatePayload(tpl, req.userId, userMap));
  return success(res, out);
});

// 好友主页模板墙（按受众裁决，未授权整块不下发）
exports.listUserTemplates = h(async (req, res) => {
  const authorId = parseInt(req.params.userId, 10);
  if (!authorId) return badRequest(res, 'userId 不合法');
  const rows = await Template.findAll({
    where: { author_id: authorId, status: 'active' }, order: [['createdAt', 'DESC']], limit: 50
  });
  const visible = [];
  for (const tpl of rows) if (await canViewTemplate(tpl, req.userId)) visible.push(tpl);
  const userMap = await usersByIds([authorId]);
  const out = [];
  for (const tpl of visible) out.push(await templatePayload(tpl, req.userId, userMap));
  return success(res, out);
});

exports.getTemplate = h(async (req, res) => {
  const tpl = await Template.findByPk(req.params.id);
  if (!tpl || !(await canViewTemplate(tpl, req.userId))) return notFound(res, '模板不存在');
  const userMap = await usersByIds([tpl.author_id]);
  return success(res, await templatePayload(tpl, req.userId, userMap));
});

exports.delistTemplate = h(async (req, res) => {
  const tpl = await Template.findOne({ where: { id: req.params.id, author_id: req.userId } });
  if (!tpl) return notFound(res, '模板不存在');
  if (tpl.status !== 'delisted') {
    tpl.status = 'delisted';
    await tpl.save();
    await audit(req.userId, 'template_delist', 'template', tpl.id, {});
  }
  return success(res, { id: tpl.id, status: tpl.status, note: '已下架：已导入的副本保留，但断开更新与回流' });
});

exports.favoriteTemplate = h(async (req, res) => {
  const tpl = await Template.findByPk(req.params.id);
  if (!tpl || !(await canViewTemplate(tpl, req.userId))) return notFound(res, '模板不存在');
  await TemplateFavorite.findOrCreate({
    where: { user_id: req.userId, template_id: tpl.id },
    defaults: { user_id: req.userId, template_id: tpl.id }
  });
  return success(res, { favorited: true });
});

exports.unfavoriteTemplate = h(async (req, res) => {
  await TemplateFavorite.destroy({ where: { user_id: req.userId, template_id: req.params.id } });
  return success(res, { favorited: false });
});

exports.listFavoriteTemplates = h(async (req, res) => {
  const favs = await TemplateFavorite.findAll({ where: { user_id: req.userId }, order: [['createdAt', 'DESC']], limit: 100 });
  const rows = favs.length ? await Template.findAll({ where: { id: { [Op.in]: favs.map((f) => f.template_id) } } }) : [];
  const byId = new Map(rows.map((t) => [t.id, t]));
  const userMap = await usersByIds(rows.map((t) => t.author_id));
  const out = [];
  for (const fav of favs) {
    const tpl = byId.get(fav.template_id);
    if (tpl && await canViewTemplate(tpl, req.userId)) out.push(await templatePayload(tpl, req.userId, userMap));
  }
  return success(res, out);
});

// 我导入的方案（成果卡署名选择/感谢入口）
exports.listMyTemplateUses = h(async (req, res) => {
  const uses = await TemplateUse.findAll({ where: { user_id: req.userId, status: 'active' }, order: [['started_at', 'DESC']] });
  const rows = uses.length ? await Template.findAll({ where: { id: { [Op.in]: uses.map((u) => u.template_id) } } }) : [];
  const byId = new Map(rows.map((t) => [t.id, t]));
  const userMap = await usersByIds(rows.map((t) => t.author_id));
  return success(res, uses.map((use) => {
    const tpl = byId.get(use.template_id);
    return {
      templateId: use.template_id,
      title: tpl ? tpl.title : '（模板已删除）',
      author: tpl ? publicUser(userMap.get(tpl.author_id)) : null,
      status: tpl ? tpl.status : 'delisted',
      startedAt: use.started_at,
      thanked: Boolean(use.thanked_at)
    };
  }));
});

exports.myTemplateStats = h(async (req, res) => {
  const rows = await Template.findAll({ where: { author_id: req.userId }, order: [['createdAt', 'DESC']] });
  const out = [];
  for (const tpl of rows) {
    out.push({ id: tpl.id, title: tpl.title, status: tpl.status, stats: await templateStats(tpl, { forAuthor: true }) });
  }
  return success(res, out);
});

// 小安适配：规则引擎（时间平移/去重合并/冲突标注/强度缩放）+ BYOK 语义适配（命名/说明/强度）
const buildAdaptation = async (userId, tpl, opts = {}) => {
  const structure = tpl.structure_json || {};
  const wakeMin = parseClock(opts.wakeTime) ?? ANCHOR_MIN;
  const shift = Math.max(-180, Math.min(180, wakeMin - ANCHOR_MIN));
  const intensity = { light: 0.7, normal: 1, strong: 1.3 }[opts.intensity] || 1;
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(opts.startDate || '')) ? opts.startDate : addDays(todayKey(), 1);
  const myHabits = await Habit.findAll({ where: { user_id: userId } });
  const myByName = new Map(myHabits.map((x) => [String(x.name).trim().toLowerCase(), x]));
  const myReminderTimes = new Set(myHabits.map((x) => x.reminderTime).filter(Boolean));
  const horizon = addDays(startDate, 30);
  const myBlocks = await ScheduleBlock.findAll({
    where: { user_id: userId, scheduled_date: { [Op.between]: [startDate, horizon] } }
  });
  const blockBusy = (date, startMin, duration) => myBlocks.some((b) => {
    if (String(b.scheduled_date).slice(0, 10) !== date) return false;
    const bs = parseClock(b.start_time);
    if (bs === null) return false;
    return startMin < bs + (Number(b.duration_minutes) || 60) && bs < startMin + duration;
  });
  const items = [];
  (structure.habits || []).forEach((item, idx) => {
    const key = `habit:${idx}`;
    const existing = myByName.get(String(item.name).trim().toLowerCase());
    const baseMin = item.relative && item.relative.offsetMin !== null && item.relative.offsetMin !== undefined
      ? ANCHOR_MIN + item.relative.offsetMin : null;
    const newMin = baseMin === null ? null : Math.max(300, Math.min(1410, baseMin + shift));
    const target = Math.max(1, Math.min(20, Math.round((Number(item.target) || 1) * intensity)));
    let action = 'keep'; let reason = '直接保留';
    if (existing) { action = 'merge'; reason = `你已有同名习惯「${existing.name}」，导入时合并、不重复创建`; }
    else if (newMin !== null && myReminderTimes.has(fmtClock(newMin))) { action = 'conflict'; reason = `${fmtClock(newMin)} 你已有习惯提醒，时间撞了，可取消勾选或改起床时间再预览`; }
    else if (shift !== 0 && newMin !== null) { action = 'shift'; reason = `按你的起床时间平移 ${shift > 0 ? '+' : ''}${shift} 分钟`; }
    if (target !== (Number(item.target) || 1) && action === 'keep') { action = 'scale'; reason = '按你选的强度缩放目标'; }
    items.push({
      key, kind: 'habit', name: item.name, icon: item.icon || null, color: item.color || null,
      category: item.category || null, frequency: item.frequency || 'daily',
      action, reason, selected: action !== 'conflict',
      before: { time: baseMin === null ? null : fmtClock(baseMin), target: Number(item.target) || 1, relativeText: relativeText(item.relative) },
      after: { time: newMin === null ? null : fmtClock(newMin), target },
      existingHabitId: existing ? existing.id : null
    });
  });
  (structure.blocks || []).forEach((item, idx) => {
    const key = `block:${idx}`;
    const date = addDays(startDate, Number(item.dayOffset) || 0);
    const baseMin = item.relative && item.relative.offsetMin !== null && item.relative.offsetMin !== undefined
      ? ANCHOR_MIN + item.relative.offsetMin : null;
    const newMin = baseMin === null ? null : Math.max(300, Math.min(1410, baseMin + shift));
    const duration = Math.max(5, Math.min(480, Math.round((Number(item.durationMinutes) || 60) * intensity)));
    let action = 'keep'; let reason = '直接保留';
    if (newMin !== null && blockBusy(date, newMin, duration)) { action = 'conflict'; reason = `${date} ${fmtClock(newMin)} 你已有计划块，时间重叠`; }
    else if (shift !== 0 && newMin !== null) { action = 'shift'; reason = `按你的起床时间平移 ${shift > 0 ? '+' : ''}${shift} 分钟`; }
    items.push({
      key, kind: 'block', name: item.title, action, reason, selected: action !== 'conflict',
      before: { date: null, time: baseMin === null ? null : fmtClock(baseMin), durationMinutes: Number(item.durationMinutes) || 60, relativeText: relativeText(item.relative) },
      after: { date, time: newMin === null ? null : fmtClock(newMin), durationMinutes: duration }
    });
  });

  // BYOK 语义适配：只允许改名/补说明/微调目标，逐项校验后才应用；无 BYOK 规则引擎照常可用
  let source = 'rule'; let degraded = null;
  if (opts.useAi !== false) {
    try {
      const { generateJson } = require('../utils/aiSupply');
      const prompt = [
        '你是习知的小安。把朋友分享的方案适配给导入者，只做语义微调：名称更贴合导入者、补一句简短说明、目标强度微调。不要新增或删除条目。',
        `导入者已有习惯：${myHabits.map((x) => x.name).slice(0, 30).join('、') || '无'}`,
        `待适配条目：${JSON.stringify(items.map((i) => ({ key: i.key, kind: i.kind, name: i.name, action: i.action, target: i.after.target || null })))}`,
        '只输出 JSON：{"adjustments":[{"key":"habit:0","name":"新名称","description":"一句话说明","target":1,"note":"为什么这样调"}]}，没有要调的就给空数组。'
      ].join('\n');
      const r = await generateJson(userId, { purpose: 'template-adapt', prompt, maxTokens: 800, force: true });
      if (r.data && Array.isArray(r.data.adjustments)) {
        source = r.source === 'cache' ? 'byok' : r.source;
        const byKey = new Map(items.map((i) => [i.key, i]));
        for (const adj of r.data.adjustments.slice(0, 50)) {
          const item = byKey.get(adj?.key);
          if (!item || item.action === 'merge') continue;
          const name = adj.name ? sanitizeTemplateText(adj.name).slice(0, 60) : null;
          if (name && checkContent(name).ok && name !== item.name) {
            item.aiName = name;
            item.reason = `${item.reason}；小安改名：${String(adj.note || '更贴合你的习惯').slice(0, 60)}`;
          }
          if (adj.description && checkContent(String(adj.description)).ok) {
            item.description = sanitizeTemplateText(adj.description).slice(0, 200);
          }
          const t = parseInt(adj.target, 10);
          if (item.kind === 'habit' && t >= 1 && t <= 20) item.after.target = t;
        }
      } else {
        degraded = r.degraded || null;
      }
    } catch (e) {
      degraded = 'AI 适配暂不可用，已用规则引擎适配';
    }
  }
  return { items, startDate, wakeTime: fmtClock(wakeMin), intensity: opts.intensity || 'normal', source, degraded };
};

exports.adaptPreviewTemplate = h(async (req, res) => {
  if (await guardSocialOn(req, res)) return undefined;
  const tpl = await Template.findByPk(req.params.id);
  if (!tpl || !(await canViewTemplate(tpl, req.userId))) return notFound(res, '模板不存在');
  if (tpl.status !== 'active') return badRequest(res, '该模板已下架，不能再导入');
  const body = req.body || {};
  const adaptation = await buildAdaptation(req.userId, tpl, body);
  const userMap = await usersByIds([tpl.author_id]);
  return success(res, {
    template: { id: tpl.id, title: tpl.title, author: publicUser(userMap.get(tpl.author_id)) },
    ...adaptation
  });
});

exports.importTemplate = h(async (req, res) => {
  if (await guardWrite(req, res)) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const tpl = await Template.findByPk(req.params.id);
  if (!tpl || !(await canViewTemplate(tpl, req.userId))) return notFound(res, '模板不存在');
  if (tpl.status !== 'active') return badRequest(res, '该模板已下架，不能再导入');
  const body = req.body || {};
  const existingUse = await TemplateUse.findOne({ where: { template_id: tpl.id, user_id: req.userId } });
  if (existingUse && existingUse.status === 'active' && !body.reimport) {
    return conflict(res, '你已经在用这个方案了');
  }
  const skip = new Set(Array.isArray(body.skipKeys) ? body.skipKeys.map(String) : []);
  const adaptation = await buildAdaptation(req.userId, tpl, body);
  const chosen = adaptation.items.filter((i) => !skip.has(i.key));
  if (!chosen.length) return badRequest(res, '至少保留一条再导入');
  const habitIds = []; const blockIds = []; const merged = [];
  for (const item of chosen) {
    if (item.kind === 'habit') {
      if (item.action === 'merge' && item.existingHabitId) {
        merged.push(item.existingHabitId);
        habitIds.push(item.existingHabitId);
        continue;
      }
      const habit = await Habit.create({
        user_id: req.userId,
        name: item.aiName || item.name,
        description: item.description || null,
        icon: item.icon, color: item.color, category: item.category,
        frequency: item.frequency === 'weekly' ? 'weekly' : 'daily',
        target: item.after.target || 1,
        reminderEnabled: Boolean(item.after.time),
        reminderTime: item.after.time || null,
        source_template_id: tpl.id,
        source_author_id: tpl.author_id
      });
      habitIds.push(habit.id);
    } else {
      const block = await ScheduleBlock.create({
        user_id: req.userId,
        source_type: 'manual',
        title: item.aiName || item.name,
        scheduled_date: item.after.date,
        start_time: item.after.time || null,
        duration_minutes: item.after.durationMinutes || 60,
        status: 'scheduled',
        source_template_id: tpl.id,
        source_author_id: tpl.author_id
      });
      blockIds.push(block.id);
    }
  }
  const adaptedJson = { habitIds, blockIds, mergedHabitIds: merged, wakeTime: adaptation.wakeTime, intensity: adaptation.intensity, source: adaptation.source };
  let use = existingUse;
  if (use) {
    use.status = 'active'; use.adapted_json = adaptedJson; use.started_at = new Date(); use.last_active_at = new Date();
    await use.save();
  } else {
    use = await TemplateUse.create({
      template_id: tpl.id, user_id: req.userId, adapted_json: adaptedJson,
      status: 'active', started_at: new Date(), last_active_at: new Date()
    });
  }
  await audit(req.userId, 'template_import', 'template', tpl.id, { habits: habitIds.length, blocks: blockIds.length });
  // 回流默认匿名：只告诉作者「有人在用」，不带导入者身份
  if (tpl.author_id !== req.userId) {
    await notify(tpl.author_id, 'template_used', { templateId: tpl.id, title: tpl.title });
  }
  const userMap = await usersByIds([tpl.author_id]);
  return success(res, {
    templateId: tpl.id, title: tpl.title, author: publicUser(userMap.get(tpl.author_id)),
    habitIds, blockIds, mergedHabitIds: merged, source: adaptation.source,
    note: '已落库，带方案来源标记；作者只看到匿名聚合，点感谢作者才会实名'
  });
});

// 感谢作者：唯一实名通道
exports.thankTemplate = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  const tpl = await Template.findByPk(req.params.id);
  if (!tpl) return notFound(res, '模板不存在');
  const use = await TemplateUse.findOne({ where: { template_id: tpl.id, user_id: req.userId, status: 'active' } });
  if (!use) return badRequest(res, '先用这个方案，才能感谢作者');
  if (tpl.author_id === req.userId) return badRequest(res, '这是你自己的方案');
  if (!use.thanked_at) {
    use.thanked_at = new Date();
    await use.save();
    await notify(tpl.author_id, 'template_thanked', {
      templateId: tpl.id, title: tpl.title, from: publicUser(req.user)
    });
    await audit(req.userId, 'template_thank', 'template', tpl.id, {});
  }
  return success(res, { thanked: true });
});

// ================= G-P1 消息模块（抖音式：通知聚合置顶 + 会话列表 + 私聊仅互关） =================
const conversationOf = async (a, b) => {
  const [low, high] = pairOf(a, b);
  return Conversation.findOne({ where: { user_low_id: low, user_high_id: high } });
};
const ensureConversation = async (a, b) => {
  const [low, high] = pairOf(a, b);
  const [conv] = await Conversation.findOrCreate({
    where: { user_low_id: low, user_high_id: high },
    defaults: { user_low_id: low, user_high_id: high, type: 'direct' }
  });
  for (const uid of [a, b]) {
    await ConversationMember.findOrCreate({
      where: { conversation_id: conv.id, user_id: uid },
      defaults: { conversation_id: conv.id, user_id: uid }
    });
  }
  return conv;
};
const peerOf = (conv, userId) => (conv.user_low_id === userId ? conv.user_high_id : conv.user_low_id);
const memberOf = (convId, userId) => ConversationMember.findOne({ where: { conversation_id: convId, user_id: userId } });

const unreadInConversation = async (conv, member, userId) => {
  const where = {
    conversation_id: conv.id,
    sender_id: { [Op.ne]: userId },
    recalled_at: null
  };
  if (member?.last_read_message_id) where.id = { [Op.gt]: member.last_read_message_id };
  if (member?.cleared_at) where.createdAt = { [Op.gt]: member.cleared_at };
  return Message.count({ where });
};

// 未读汇总：通知 + 非免打扰会话（免打扰不计角标）
const messagesUnreadTotal = async (userId) => {
  const members = await ConversationMember.findAll({ where: { user_id: userId, muted: false, hidden: false } });
  let total = 0;
  for (const member of members) {
    const conv = await Conversation.findByPk(member.conversation_id);
    if (!conv || await blockedPair(userId, peerOf(conv, userId))) continue;
    total += await unreadInConversation(conv, member, userId);
  }
  return total;
};

const messageSummary = (msg) => {
  if (!msg) return '';
  if (msg.recalled_at) return '撤回了一条消息';
  if (msg.kind === 'poke') return '戳了你一下';
  if (msg.kind === 'voice') return `[语音 ${Math.max(1, msg.duration_sec || 1)}″]`;
  if (msg.kind === 'card') return msg.template_id ? '[方案卡片]' : '[成果卡]';
  if (msg.kind === 'system') return String(msg.body || '');
  return String(msg.body || '').slice(0, 60);
};

const messagePayloads = async (rows, viewerId) => {
  const shareIds = [...new Set(rows.map((m) => m.share_id).filter(Boolean))];
  const templateIds = [...new Set(rows.map((m) => m.template_id).filter(Boolean))];
  const [shares, templates] = await Promise.all([
    shareIds.length ? Share.findAll({ where: { id: { [Op.in]: shareIds } } }) : [],
    templateIds.length ? Template.findAll({ where: { id: { [Op.in]: templateIds } } }) : []
  ]);
  const shareById = new Map(shares.map((s) => [s.id, s]));
  const templateById = new Map(templates.map((t) => [t.id, t]));
  const authorIds = [...shares.map((s) => s.author_id), ...templates.map((t) => t.author_id)];
  const userMap = await usersByIds(authorIds);
  const out = [];
  for (const msg of rows) {
    const payload = {
      id: msg.id, conversationId: msg.conversation_id, senderId: msg.sender_id,
      kind: msg.kind, isMine: msg.sender_id === viewerId,
      recalled: Boolean(msg.recalled_at),
      body: msg.recalled_at ? null : (msg.body || null),
      preset: msg.preset_code || null,
      presetText: msg.preset_code ? (POKE_PRESETS[msg.preset_code] || null) : null,
      createdAt: msg.createdAt
    };
    if (!msg.recalled_at && msg.kind === 'voice') {
      // audioUrl 是鉴权代理路径（相对 /api），客户端带 token 拉 blob 播放；不下发存储 key/直链
      payload.voice = {
        durationSec: msg.duration_sec || null,
        mimeType: msg.audio_mime || null,
        size: msg.audio_size || null,
        audioUrl: `/social/messages/${msg.id}/audio`,
        transcript: msg.transcript_status === 'done' ? (msg.transcript || null) : null,
        transcriptStatus: msg.transcript_status || 'none'
      };
    }
    if (!msg.recalled_at && msg.kind === 'card' && msg.share_id) {
      const share = shareById.get(msg.share_id);
      payload.card = share && !share.revoked_at
        ? { type: 'share', shareId: share.id, title: share.title, body: share.body_snapshot, author: publicUser(userMap.get(share.author_id)) }
        : { type: 'share', shareId: msg.share_id, revoked: true };
    }
    if (!msg.recalled_at && msg.kind === 'card' && msg.template_id) {
      const tpl = templateById.get(msg.template_id);
      if (tpl && tpl.status === 'active' && await canViewTemplate(tpl, viewerId)) {
        const structure = tpl.structure_json || {};
        payload.card = {
          type: 'template', templateId: tpl.id, title: tpl.title, description: tpl.description || null,
          author: publicUser(userMap.get(tpl.author_id)),
          habitCount: (structure.habits || []).length, blockCount: (structure.blocks || []).length,
          statsLabel: (await templateStats(tpl)).label
        };
      } else {
        payload.card = { type: 'template', templateId: msg.template_id, revoked: true };
      }
    }
    out.push(payload);
  }
  return out;
};

const canSendInConversation = async (userId, peerId) => {
  if (await blockedPair(userId, peerId)) return { ok: false, reason: '已不是互关好友，互关后可继续聊天' };
  if (!(await areFriends(userId, peerId))) return { ok: false, reason: '已不是互关好友，互关后可继续聊天' };
  const [mine, theirs] = await Promise.all([getSettings(userId), getSettings(peerId)]);
  if (!mine.socialEnabled) return { ok: false, reason: '请先开启社交' };
  if (!theirs.socialEnabled) return { ok: false, reason: '对方已关闭社交，暂时不能聊天' };
  return { ok: true };
};

exports.listConversations = h(async (req, res) => {
  const me = req.userId;
  const members = await ConversationMember.findAll({ where: { user_id: me } });
  const convIds = members.map((m) => m.conversation_id);
  const convs = convIds.length ? await Conversation.findAll({ where: { id: { [Op.in]: convIds } } }) : [];
  const memberByConv = new Map(members.map((m) => [m.conversation_id, m]));
  const visible = [];
  for (const conv of convs) {
    const member = memberByConv.get(conv.id);
    const peerId = peerOf(conv, me);
    if (await blockedPair(me, peerId)) continue;
    // 删过会话且之后无新消息：不出现在列表
    if (member.hidden && (!conv.last_message_at || (member.cleared_at && new Date(conv.last_message_at) <= new Date(member.cleared_at)))) continue;
    visible.push({ conv, member, peerId });
  }
  const userMap = await usersByIds(visible.map((v) => v.peerId));
  const lastIds = visible.map((v) => v.conv.last_message_id).filter(Boolean);
  const lastMsgs = lastIds.length ? await Message.findAll({ where: { id: { [Op.in]: lastIds } } }) : [];
  const lastById = new Map(lastMsgs.map((m) => [m.id, m]));
  const conversations = [];
  for (const { conv, member, peerId } of visible) {
    const last = lastById.get(conv.last_message_id);
    conversations.push({
      id: conv.id,
      peer: publicUser(userMap.get(peerId)),
      lastMessage: last ? { summary: messageSummary(last), kind: last.kind, senderId: last.sender_id, createdAt: last.createdAt } : null,
      lastMessageAt: conv.last_message_at,
      unread: await unreadInConversation(conv, member, me),
      pinned: Boolean(member.pinned_at),
      muted: Boolean(member.muted),
      canSend: (await canSendInConversation(me, peerId)).ok
    });
  }
  conversations.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return new Date(b.lastMessageAt || 0) - new Date(a.lastMessageAt || 0);
  });
  const [notificationsUnread, latestNotification] = await Promise.all([
    SocialNotification.count({ where: { user_id: me, read_at: null } }),
    SocialNotification.findOne({ where: { user_id: me }, order: [['createdAt', 'DESC']] })
  ]);
  const messagesUnread = conversations.filter((c) => !c.muted).reduce((sum, c) => sum + c.unread, 0);
  return success(res, {
    notifications: {
      unread: notificationsUnread,
      latest: latestNotification ? { type: latestNotification.type, createdAt: latestNotification.createdAt } : null
    },
    conversations,
    messagesUnread,
    unreadTotal: notificationsUnread + messagesUnread
  });
});

exports.messagesUnread = h(async (req, res) => {
  const [notificationsUnread, messagesUnread] = await Promise.all([
    SocialNotification.count({ where: { user_id: req.userId, read_at: null } }),
    messagesUnreadTotal(req.userId)
  ]);
  return success(res, { notificationsUnread, messagesUnread, unreadTotal: notificationsUnread + messagesUnread });
});

exports.openConversation = h(async (req, res) => {
  if (await guardWrite(req, res)) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const peerId = parseInt((req.body || {}).userId, 10);
  if (!peerId || peerId === req.userId) return badRequest(res, '聊天对象不合法');
  if (await blockedPair(req.userId, peerId)) return forbidden(res, '无法与该用户聊天');
  const existing = await conversationOf(req.userId, peerId);
  if (!existing) {
    if (!(await areFriends(req.userId, peerId))) return forbidden(res, '私聊仅限互关好友，互关后可聊天');
  }
  const conv = existing || await ensureConversation(req.userId, peerId);
  await ensureConversation(req.userId, peerId);
  const member = await memberOf(conv.id, req.userId);
  if (member && member.hidden) { member.hidden = false; await member.save(); }
  const userMap = await usersByIds([peerId]);
  const sendState = await canSendInConversation(req.userId, peerId);
  return success(res, {
    id: conv.id, peer: publicUser(userMap.get(peerId)),
    canSend: sendState.ok, canSendReason: sendState.ok ? null : sendState.reason,
    pinned: Boolean(member?.pinned_at), muted: Boolean(member?.muted)
  });
});

const loadMyConversation = async (req, res) => {
  const conv = await Conversation.findByPk(req.params.id);
  if (!conv || (conv.user_low_id !== req.userId && conv.user_high_id !== req.userId)) {
    notFound(res, '会话不存在');
    return null;
  }
  return conv;
};

exports.listMessages = h(async (req, res) => {
  const conv = await loadMyConversation(req, res);
  if (!conv) return undefined;
  if (await blockedPair(req.userId, peerOf(conv, req.userId))) return notFound(res, '会话不存在');
  const member = await memberOf(conv.id, req.userId);
  const sinceId = parseInt(req.query.since_id, 10) || null;
  const beforeId = parseInt(req.query.before_id, 10) || null;
  const limit = clampInt(req.query.limit, 1, 100, 50);
  const where = { conversation_id: conv.id };
  if (member?.cleared_at && !sinceId) where.createdAt = { [Op.gt]: member.cleared_at };
  if (sinceId) where.id = { [Op.gt]: sinceId };
  if (beforeId) where.id = { ...(where.id || {}), [Op.lt]: beforeId };
  const rows = await Message.findAll({ where, order: [['id', sinceId ? 'ASC' : 'DESC']], limit });
  const ordered = sinceId ? rows : rows.reverse();
  const peerId = peerOf(conv, req.userId);
  const userMap = await usersByIds([peerId]);
  const sendState = await canSendInConversation(req.userId, peerId);
  return success(res, {
    conversation: {
      id: conv.id, peer: publicUser(userMap.get(peerId)),
      canSend: sendState.ok, canSendReason: sendState.ok ? null : sendState.reason,
      pinned: Boolean(member?.pinned_at), muted: Boolean(member?.muted)
    },
    messages: await messagePayloads(ordered, req.userId)
  });
});

const deliverMessage = async (conv, senderId, fields) => {
  const msg = await Message.create({ conversation_id: conv.id, sender_id: senderId, ...fields });
  conv.last_message_id = msg.id;
  conv.last_message_at = msg.createdAt || new Date();
  await conv.save();
  // 对方删过会话：新消息让会话重新出现
  await ConversationMember.update({ hidden: false }, { where: { conversation_id: conv.id } });
  return msg;
};

exports.sendMessage = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const conv = await loadMyConversation(req, res);
  if (!conv) return undefined;
  const peerId = peerOf(conv, req.userId);
  const sendState = await canSendInConversation(req.userId, peerId);
  if (!sendState.ok) return forbidden(res, sendState.reason);
  const body = req.body || {};
  const kind = ['text', 'card', 'poke', 'voice'].includes(body.kind) ? body.kind : 'text';
  const clientMsgId = body.clientMsgId ? String(body.clientMsgId).slice(0, 64) : null;
  if (clientMsgId) {
    const dup = await Message.findOne({ where: { sender_id: req.userId, client_msg_id: clientMsgId } });
    if (dup) return success(res, (await messagePayloads([dup], req.userId))[0]);
  }
  // 频率限流 + 新号冷静期
  const minuteAgo = new Date(Date.now() - 60000);
  const recent = await Message.count({ where: { sender_id: req.userId, createdAt: { [Op.gt]: minuteAgo } } });
  if (recent >= 30) return forbidden(res, '发得太快啦，歇一会儿再聊');
  if (isNewAccount(req.user)) {
    const dayAgo = new Date(Date.now() - 86400000);
    const todayCount = await Message.count({ where: { sender_id: req.userId, createdAt: { [Op.gt]: dayAgo } } });
    if (todayCount >= 20) return forbidden(res, '新账号 24 小时内私聊上限 20 条，明天再聊');
  }
  let fields = { kind, client_msg_id: clientMsgId };
  if (kind === 'text') {
    const text = String(body.body || '').trim();
    if (!text) return badRequest(res, '消息不能为空');
    if (text.length > 1000) return badRequest(res, '一条消息不能超过 1000 字');
    if (!passFilter(res, text)) return undefined;
    fields.body = text;
  } else if (kind === 'poke') {
    let presetCode = body.preset;
    if (!POKE_PRESETS[presetCode]) presetCode = Object.keys(POKE_PRESETS).find((k) => POKE_PRESETS[k] === body.preset);
    if (!presetCode) return badRequest(res, `preset 必须是预设文案之一：${Object.values(POKE_PRESETS).join(' / ')}`);
    const targetSettings = await getSettings(peerId);
    if (!targetSettings.pokeEnabled) return forbidden(res, '对方未开启接收戳鼓励');
    try {
      await Poke.create({
        from_id: req.userId, to_id: peerId,
        kind: body.pokeKind === 'cheer' ? 'cheer' : 'remind',
        preset_code: presetCode, poke_date: todayKey()
      });
    } catch (e) {
      if (e.name === 'SequelizeUniqueConstraintError') return conflict(res, '今天已经戳过啦');
      throw e;
    }
    fields.preset_code = presetCode;
    fields.body = POKE_PRESETS[presetCode];
  } else if (kind === 'voice') {
    // 语音消息：base64 音频（复用网页 MediaRecorder helper），限 60 秒 / 6MB；
    // 权限与文本一致（互关/拉黑/禁言/限频已在上方统一校验）
    const durationSec = Math.round(Number(body.durationSec));
    if (!Number.isFinite(durationSec) || durationSec < 1) return badRequest(res, '录音太短啦，按住多说一会儿');
    if (durationSec > MAX_VOICE_SECONDS) return badRequest(res, `一条语音不能超过 ${MAX_VOICE_SECONDS} 秒`);
    const mimeType = String(body.mimeType || '').split(';')[0].trim().toLowerCase();
    if (!VOICE_MIMES.includes(mimeType)) return badRequest(res, '录音格式不正确，请重新录一段');
    const raw = String(body.audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!raw) return badRequest(res, '没有收到录音，请重新录一段');
    if (Math.floor(raw.length * 3 / 4) > MAX_VOICE_BYTES) return badRequest(res, '录音过大，请控制在 60 秒内再试');
    const buffer = Buffer.from(raw, 'base64');
    if (!buffer.length) return badRequest(res, '没有收到录音，请重新录一段');
    if (buffer.length > MAX_VOICE_BYTES) return badRequest(res, '录音过大，请控制在 60 秒内再试');
    let stored;
    try {
      stored = await saveVoiceAudio({ buffer, mimeType });
    } catch (e) {
      Logger.warn('voice message save failed', { error: e.message });
      return badRequest(res, '语音保存失败，请稍后重试');
    }
    fields.audio_storage = stored.storage;
    fields.audio_key = stored.key;
    fields.audio_mime = mimeType;
    fields.audio_size = stored.size;
    fields.duration_sec = durationSec;
    fields.transcript_status = 'none';
  } else {
    const shareId = parseInt(body.shareId, 10) || null;
    const templateId = parseInt(body.templateId, 10) || null;
    if (!shareId && !templateId) return badRequest(res, '卡片消息需要 shareId 或 templateId');
    if (shareId) {
      const share = await Share.findByPk(shareId);
      if (!share || share.revoked_at) return notFound(res, '成果卡不存在');
      if (share.author_id !== req.userId && !(await canViewShare(share, req.userId))) {
        return forbidden(res, '你看不到这张成果卡，不能转发');
      }
      fields.share_id = share.id;
    } else {
      const tpl = await Template.findByPk(templateId);
      if (!tpl || !(await canViewTemplate(tpl, req.userId))) return notFound(res, '模板不存在');
      if (!(await canViewTemplate(tpl, peerId))) {
        return forbidden(res, '这个方案的受众未包含对方，对方打开会看不到；请先调整受众或让对方关注你');
      }
      fields.template_id = tpl.id;
    }
  }
  let msg;
  try {
    msg = await deliverMessage(conv, req.userId, fields);
  } catch (e) {
    // 语音已落存储但消息落库失败：回滚删音频，不留孤儿文件
    if (fields.audio_key) await deleteVoiceAudio({ storage: fields.audio_storage, key: fields.audio_key });
    throw e;
  }
  return success(res, (await messagePayloads([msg], req.userId))[0]);
});

// 语音消息鉴权读取：会话成员 + 未撤回 + 未拉黑才给音频字节（Range 供拖动/续播）
const loadMyVoiceMessage = async (req, res) => {
  const msg = await Message.findByPk(req.params.id);
  if (!msg || msg.kind !== 'voice' || msg.recalled_at) { notFound(res, '消息不存在'); return null; }
  const conv = await Conversation.findByPk(msg.conversation_id);
  if (!conv || (conv.user_low_id !== req.userId && conv.user_high_id !== req.userId)) {
    notFound(res, '消息不存在');
    return null;
  }
  if (await blockedPair(req.userId, peerOf(conv, req.userId))) { notFound(res, '消息不存在'); return null; }
  return msg;
};

exports.getMessageAudio = h(async (req, res) => {
  const msg = await loadMyVoiceMessage(req, res);
  if (!msg) return undefined;
  const audio = await readVoiceAudio(msg).catch((e) => {
    Logger.warn('voice message read failed', { error: e.message });
    return null;
  });
  if (!audio) return notFound(res, '语音文件不存在');
  const { buffer, mimeType } = audio;
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  if (range && (range[1] || range[2])) {
    let start = range[1] ? parseInt(range[1], 10) : 0;
    let end = range[2] ? parseInt(range[2], 10) : buffer.length - 1;
    if (!range[1]) { start = Math.max(0, buffer.length - end); end = buffer.length - 1; }
    if (start > end || start >= buffer.length) {
      res.setHeader('Content-Range', `bytes */${buffer.length}`);
      return res.status(416).end();
    }
    end = Math.min(end, buffer.length - 1);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${buffer.length}`);
    res.setHeader('Content-Length', end - start + 1);
    return res.status(206).end(buffer.subarray(start, end + 1));
  }
  res.setHeader('Content-Length', buffer.length);
  return res.status(200).end(buffer);
});

// 语音转文字：请求者 BYOK 转写，结果缓存到消息（再次请求直接返回缓存，不重复扣额度）；
// 转写文本过内容过滤，命中则标记 blocked、不存原文、不展示（语音本体仍可播放/举报）
exports.transcribeMessage = h(async (req, res) => {
  if (await guardWrite(req, res)) return undefined;
  const msg = await loadMyVoiceMessage(req, res);
  if (!msg) return undefined;
  if (msg.transcript_status === 'done' && msg.transcript) {
    return success(res, { messageId: msg.id, transcript: msg.transcript, transcriptStatus: 'done', cached: true });
  }
  if (msg.transcript_status === 'blocked') {
    return success(res, {
      messageId: msg.id, transcript: null, transcriptStatus: 'blocked', cached: true,
      blockedReason: '这条语音的转写内容包含违规信息，已被拦截'
    });
  }
  const audio = await readVoiceAudio(msg).catch(() => null);
  if (!audio) return notFound(res, '语音文件不存在');
  let result;
  try {
    result = await transcribeAudio(req.userId, {
      buffer: audio.buffer, mimeType: audio.mimeType, filename: `voice-${msg.id}`
    }, null, 'chat');
  } catch (e) {
    msg.transcript_status = 'failed';
    msg.transcript_at = new Date();
    await msg.save().catch(() => null);
    const status = Number(e.statusCode) || 500;
    return res.status(status).json({
      success: false,
      error: status >= 500 && !e.code ? '语音转文字失败，请稍后重试。' : e.message,
      message: status >= 500 && !e.code ? '语音转文字失败，请稍后重试。' : e.message,
      code: status,
      errorCode: e.code || 'VOICE_TRANSCRIBE_FAILED',
      ...(e.hint ? { hint: e.hint } : {}),
      timestamp: new Date().toISOString()
    });
  }
  const text = String(result.text || '').trim().slice(0, 2000);
  const check = checkContent(text);
  msg.transcript_at = new Date();
  if (!check.ok) {
    msg.transcript = null;
    msg.transcript_status = 'blocked';
    await msg.save();
    await audit(req.userId, 'message_voice_transcript_blocked', 'message', msg.id, {
      conversationId: msg.conversation_id, category: check.category
    });
    return success(res, {
      messageId: msg.id, transcript: null, transcriptStatus: 'blocked', cached: false,
      blockedReason: check.reason
    });
  }
  msg.transcript = text;
  msg.transcript_status = 'done';
  await msg.save();
  return success(res, { messageId: msg.id, transcript: text, transcriptStatus: 'done', cached: false });
});

// 分享选人发卡：选互关好友，把成果卡/方案卡发进私聊
exports.shareToFriend = h(async (req, res) => {
  if (await guardWrite(req, res, { speech: true })) return undefined;
  if (await guardSocialOn(req, res)) return undefined;
  const body = req.body || {};
  const peerId = parseInt(body.userId, 10);
  if (!peerId || peerId === req.userId) return badRequest(res, '分享对象不合法');
  if (await blockedPair(req.userId, peerId) || !(await areFriends(req.userId, peerId))) {
    return forbidden(res, '只能发给互关好友');
  }
  const conv = await ensureConversation(req.userId, peerId);
  req.params = { ...(req.params || {}), id: conv.id };
  req.body = { ...body, kind: 'card' };
  return exports.sendMessage(req, res);
});

exports.readConversation = h(async (req, res) => {
  const conv = await loadMyConversation(req, res);
  if (!conv) return undefined;
  const member = await memberOf(conv.id, req.userId);
  const upTo = parseInt((req.body || {}).upToMessageId, 10) || conv.last_message_id;
  if (member && upTo && (!member.last_read_message_id || upTo > member.last_read_message_id)) {
    member.last_read_message_id = upTo;
    await member.save();
  }
  return success(res, { unread: member ? await unreadInConversation(conv, member, req.userId) : 0 });
});

exports.pinConversation = h(async (req, res) => {
  const conv = await loadMyConversation(req, res);
  if (!conv) return undefined;
  const member = await memberOf(conv.id, req.userId);
  if (!member) return notFound(res, '会话不存在');
  member.pinned_at = (req.body || {}).pinned ? new Date() : null;
  await member.save();
  return success(res, { pinned: Boolean(member.pinned_at) });
});

exports.muteConversation = h(async (req, res) => {
  const conv = await loadMyConversation(req, res);
  if (!conv) return undefined;
  const member = await memberOf(conv.id, req.userId);
  if (!member) return notFound(res, '会话不存在');
  member.muted = Boolean((req.body || {}).muted);
  await member.save();
  return success(res, { muted: Boolean(member.muted) });
});

// 删除会话：只删自己列表（cleared_at 之后的历史不可见），对方不受影响
exports.deleteConversation = h(async (req, res) => {
  const conv = await loadMyConversation(req, res);
  if (!conv) return undefined;
  const member = await memberOf(conv.id, req.userId);
  if (!member) return notFound(res, '会话不存在');
  member.hidden = true;
  member.cleared_at = new Date();
  member.last_read_message_id = conv.last_message_id || member.last_read_message_id;
  await member.save();
  return success(res, { deleted: true });
});

exports.recallMessage = h(async (req, res) => {
  const msg = await Message.findByPk(req.params.id);
  if (!msg || msg.sender_id !== req.userId) return notFound(res, '消息不存在');
  if (msg.recalled_at) return success(res, { recalled: true });
  if (Date.now() - new Date(msg.createdAt).getTime() > 2 * 60000) {
    return badRequest(res, '超过 2 分钟不能撤回了');
  }
  msg.recalled_at = new Date();
  await msg.save();
  await audit(req.userId, 'message_recall', 'message', msg.id, { conversationId: msg.conversation_id });
  return success(res, { recalled: true });
});
