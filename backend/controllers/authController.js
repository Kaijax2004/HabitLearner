const { Op } = require('sequelize');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { User, NotificationSettings, UserSocialIdentity, LoginLog } = require('../models');
const { generateToken } = require('../utils/jwt');
const { getJwtSecret } = require('../utils/secrets');
const { sendVerifyCode, verifyCode, getVerifyCodeDeliveryStatus } = require('../utils/verifyCode');
const { success, created, notFound, unauthorized, badRequest, conflict } = require('../utils/response');
const Logger = require('../utils/logger');
const { isAdminUser, normalizeEmail } = require('../utils/admin');
const { buildAssetUrls } = require('../utils/assetUrls');
const { storedFileUrl } = require('../utils/upload');
const fetchCompat = require('../utils/fetchCompat');
const { getRequestIp, resolveRequestLocation } = require('../utils/ipLocation');
const objectStorage = require('../utils/objectStorage');
const { ensureNewUserDefaults, WELCOME_NEXT_ACTION } = require('../utils/newUserDefaults');
const { checkContent } = require('../utils/contentFilter');
const { safeFetch } = require('../utils/ssrf');

const VERIFY_CODE_TYPES = new Set(['password_change', 'password_reset', 'email_verify', 'email_login', 'email_bind', 'email_unbind', 'account_delete', 'other']);

// 发码冷却/上限：429 + retryAfterSeconds 透传给前端倒计时
const sendCodeError = (res, err) => {
  if (err?.statusCode === 429) {
    return res.status(429).json({
      success: false,
      error: err.message,
      code: 429,
      retryAfterSeconds: err.retryAfterSeconds || 60
    });
  }
  return null;
};
const SOCIAL_LOGIN_TYPES = new Set(['qq', 'wx', 'google', 'github']); // 快捷登录只保留 QQ/微信/GitHub/谷歌
const SOCIAL_ACTIONS = new Set(['login', 'bind', 'unlink', 'delete']);
const SOCIAL_PROFILE_TICKET_TYPE = 'social_profile';
const SOCIAL_EXCHANGE_TICKET_TYPE = 'social_exchange'; // 手机端回跳一次性兑换票据（3 分钟）
const ACCOUNT_DELETION_GRACE_DAYS = Number(process.env.ACCOUNT_DELETION_GRACE_DAYS || 15);
const JUHE_LOGIN_BASE_URL = (process.env.JUHE_LOGIN_BASE_URL || 'https://open.juhedenglu.cn').replace(/\/+$/, '');
const JUHE_LOGIN_APPID = process.env.JUHE_LOGIN_APPID || '';
const JUHE_LOGIN_APPKEY = process.env.JUHE_LOGIN_APPKEY || '';
const JUHE_LOGIN_CALLBACK = process.env.JUHE_LOGIN_CALLBACK || '';

const LOGIN_LOG_RETENTION_DAYS = Math.max(7, Number(process.env.LOGIN_LOG_RETENTION_DAYS || 180));
let lastLoginLogPruneAt = 0;
const pruneLoginLogs = async () => {
  const now = Date.now();
  if (now - lastLoginLogPruneAt < 24 * 60 * 60 * 1000) return;
  lastLoginLogPruneAt = now;
  try {
    await LoginLog.destroy({
      where: { createdAt: { [Op.lt]: new Date(now - LOGIN_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000) } }
    });
  } catch (_e) { /* 清理失败不阻塞登录，下次再试 */ lastLoginLogPruneAt = 0; }
};

// 登录日志全覆盖：密码/邮箱验证码/社交（provider 为 qq/wx/google/github），成功与失败都记，不存凭证。
const recordLogin = async (req, userId, provider, successFlag = true, reason = null) => {
  try {
    await LoginLog.create({
      user_id: userId || null,
      provider: String(provider || 'password').slice(0, 40),
      success: successFlag,
      ip: getRequestIp(req) || null,
      user_agent: String(req?.headers?.['user-agent'] || '').slice(0, 500) || null,
      reason: reason ? String(reason).slice(0, 120) : null
    });
    await pruneLoginLogs();
  } catch (_e) { /* 日志失败不阻塞登录 */ }
};

const ensureNotificationSettings = async (userId, options = {}) => {
  if (!userId) return;

  await NotificationSettings.findOrCreate({
    where: { user_id: userId },
    defaults: { user_id: userId }
  });
  // 新手默认数据/引导状态（幂等）：首登播种示例习惯+今日第一块，
  // 老用户只补空状态不塞示例；失败不阻塞登录/注册
  await ensureNewUserDefaults(userId, options).catch(() => null);
};

// 登录回调提速：非关键副作用（头像转存/IP 定位/通知设置播种/登录日志）后台执行，
// 不阻塞发 token/回跳。后台任务各自吞错并记日志，绝不产生 unhandled rejection。
const runInBackground = (label, task) => {
  setImmediate(() => {
    Promise.resolve()
      .then(task)
      .catch((err) => Logger.warn('Background auth task failed', { label, error: err?.message || String(err) }));
  });
};

// 响应发出后 req 可能被回收：后台任务只用这份快照（IP/UA/定位头），不持有原 req。
const snapshotRequest = (req) => ({
  headers: { ...(req?.headers || {}) },
  ip: req?.ip || null,
  socket: { remoteAddress: req?.socket?.remoteAddress || null }
});

const scheduleRecordLogin = (req, userId, provider, successFlag = true, reason = null) => {
  const snapshot = snapshotRequest(req);
  runInBackground('recordLogin', () => recordLogin(snapshot, userId, provider, successFlag, reason));
};

const isPlaceholderEmail = (email) => /^social\+.+@social\.habitlearner\.cn$/i.test(String(email || '').trim());

const hasBoundEmail = (user) => Boolean(
  user?.email
  && !isPlaceholderEmail(user.email)
  && (user.emailBoundAt || user.emailVerifiedAt || user.password)
);

const buildAuthMethods = (user, linkedProviders = []) => ({
  password: Boolean(user.password),
  hasPassword: Boolean(user.password),
  email: hasBoundEmail(user),
  emailCode: hasBoundEmail(user),
  linkedProviders
});

const findUniqueUsername = async (baseName, excludeUserId = null) => {
  const normalized = String(baseName || 'user')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '')
    .slice(0, 40) || 'user';

  for (let index = 0; index < 100; index += 1) {
    const candidate = index === 0 ? normalized : `${normalized}_${index + 1}`;
    const existing = await User.findOne({
      where: {
        username: candidate,
        ...(excludeUserId ? { id: { [Op.ne]: excludeUserId } } : {})
      }
    });

    if (!existing) {
      return candidate;
    }
  }

  return `${normalized}_${Date.now()}`.slice(0, 50);
};

const createActionTicket = ({ email = null, userId = null, type, extra = {} }) => {
  const secret = getJwtSecret();

  return jwt.sign(
    { email, userId, type, ...extra },
    secret,
    { expiresIn: '15m' }
  );
};

const verifyActionTicket = (ticket, allowedTypes = []) => {
  const secret = getJwtSecret();

  try {
    const decoded = jwt.verify(ticket, secret);
    if (allowedTypes.length && !allowedTypes.includes(decoded.type)) {
      return null;
    }
    return decoded;
  } catch (_error) {
    return null;
  }
};

const normalizeRedirectPath = (value = '') => {
  const path = String(value || '').trim();
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('://')) {
    return '/dashboard';
  }
  return path;
};

const getFrontendUrl = () => (process.env.FRONTEND_URL || process.env.PUBLIC_SITE_URL || 'http://localhost:5173').replace(/\/+$/, '');

const redirectToFrontendAuth = (res, params = {}) => {
  const url = new URL('/auth/social/callback', `${getFrontendUrl()}/`);
  const hash = new URLSearchParams(params).toString();
  return res.redirect(`${url.toString()}#${hash}`);
};

// 手机端无原生 SDK：授权在系统浏览器/Custom Tab 完成，回调经自定义 scheme 回 App。
// 长效 token 不进 scheme URL，只带 3 分钟兑换票据，App 再走 HTTPS 兑换。
const redirectToMobileAuth = (res, params = {}) => {
  const hash = new URLSearchParams(params).toString();
  return res.redirect(`habitlearner://auth/callback#${hash}`);
};
const redirectAuthResult = (res, platform, params = {}) => {
  if (platform !== 'mobile') return redirectToFrontendAuth(res, params);
  if (params.error) return redirectToMobileAuth(res, { error: params.error });
  const ticket = jwt.sign(
    {
      type: SOCIAL_EXCHANGE_TICKET_TYPE,
      userId: params.userId ? Number(params.userId) : null,
      provider: params.provider || '',
      action: params.action || 'login',
      message: params.message || '',
      deletionScheduledAt: params.deletionScheduledAt || ''
    },
    getJwtSecret(),
    { expiresIn: '3m' }
  );
  return redirectToMobileAuth(res, { exchangeTicket: ticket, provider: params.provider || '', action: params.action || 'login' });
};

const normalizeProvider = (value) => {
  const normalized = String(value || '').trim().toLowerCase();
  return SOCIAL_LOGIN_TYPES.has(normalized) ? normalized : null;
};

const createSocialState = ({ provider, redirect, action = 'login', userId = null, platform = '' }) => {
  const secret = getJwtSecret();
  const normalizedAction = SOCIAL_ACTIONS.has(action) ? action : 'login';
  return jwt.sign(
    {
      provider,
      redirect: normalizeRedirectPath(redirect),
      action: normalizedAction,
      userId: userId ? Number(userId) : null,
      platform: platform === 'mobile' ? 'mobile' : '',
      nonce: crypto.randomBytes(16).toString('hex')
    },
    secret,
    { expiresIn: '10m' }
  );
};

const verifySocialState = (state) => {
  if (!state) return null;
  const secret = getJwtSecret();

  try {
    const decoded = jwt.verify(state, secret);
    const provider = normalizeProvider(decoded.provider);
    if (!provider) return null;
    return {
      provider,
      redirect: normalizeRedirectPath(decoded.redirect),
      action: SOCIAL_ACTIONS.has(decoded.action) ? decoded.action : 'login',
      userId: decoded.userId ? Number(decoded.userId) : null,
      platform: decoded.platform === 'mobile' ? 'mobile' : ''
    };
  } catch (_error) {
    return null;
  }
};

const readCookie = (req, name) => {
  const cookieHeader = req.headers?.cookie || '';
  const cookies = Object.fromEntries(
    cookieHeader.split(';').map((pair) => {
      const index = pair.indexOf('=');
      if (index === -1) return ['', ''];
      const key = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      return [key, decodeURIComponent(value)];
    }).filter(([key]) => key)
  );

  return cookies[name] || '';
};

const sanitizeSocialUid = (value) => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9._-]/g, '')
  .slice(0, 80) || `${Date.now()}`;

const normalizeUsername = (value) => String(value || '')
  .trim()
  .replace(/[^a-zA-Z0-9]/g, '')
  .slice(0, 20)
  .toLowerCase();

const findUserByUsername = async (username, excludeUserId = null) => {
  if (!username) return false;
  return User.findOne({
    where: {
      [Op.and]: [
        User.sequelize.where(
          User.sequelize.fn('LOWER', User.sequelize.col('username')),
          username.toLowerCase()
        ),
        ...(excludeUserId ? [{ id: { [Op.ne]: excludeUserId } }] : [])
      ]
    }
  });
};

const isUsernameAvailable = async (username, excludeUserId = null) => {
  if (!username) return false;
  const existing = await findUserByUsername(username, excludeUserId);
  return !existing;
};

const isDeletedUser = (user) => user?.status === 'deleted' || Boolean(user?.deletedAt);

const ensureUniqueUsername = async (baseName, excludeUserId = null) => {
  const normalizedBase = normalizeUsername(baseName);
  const base = normalizedBase.length >= 6 ? normalizedBase : `user${Date.now().toString().slice(-6)}`;
  const candidateBase = base.slice(0, 20);

  for (let index = 0; index < 50; index += 1) {
    const candidate = index === 0 ? candidateBase : `${candidateBase}${index + 1}`.slice(0, 20);
    const existing = await findUserByUsername(candidate, excludeUserId);

    if (!existing) {
      return candidate;
    }
  }

  return `${candidateBase}${Date.now().toString().slice(-4)}`.slice(0, 20);
};

const buildDisplayName = (user) => user.nickname || user.username || '用户';

const createSocialProfileTicket = (userId) => createActionTicket({
  userId,
  type: SOCIAL_PROFILE_TICKET_TYPE
});

const readJuheResult = async (response, fallbackMessage) => {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(fallbackMessage || `聚合登录请求失败：HTTP ${response.status}`);
  }

  if (typeof data.code !== 'undefined' && Number(data.code) !== 0) {
    throw new Error(data.msg || fallbackMessage || '聚合登录返回异常');
  }

  return data;
};

// 有 username 即已完成注册:老账号缺时间戳/status 未回填时也直接进工作台,不再发补资料 ticket
const isProfileComplete = (user) => Boolean(user?.username);
const buildUserPayload = (user, req = null) => {
  const avatarPath = user.avatar || '';
  const avatarUrls = req && avatarPath && !/^https?:\/\//i.test(avatarPath) ? buildAssetUrls(req, avatarPath) : null;
  const emailBound = hasBoundEmail(user);
  const profileComplete = isProfileComplete(user);

  return {
    id: user.id,
    username: user.username || null,
    nickname: user.nickname || null,
    signature: user.signature || null,
    name: user.nickname || user.username || null,
    displayName: buildDisplayName(user),
    email: emailBound ? user.email : null,
    emailBound,
    avatar: user.avatar,
    avatarUrl: avatarUrls?.publicUrl || user.avatar || '',
    createdAt: user.createdAt,
    emailVerifiedAt: user.emailVerifiedAt,
    emailBoundAt: user.emailBoundAt || null,
    usernameLockedAt: user.usernameLockedAt || null,
    profileCompletedAt: user.profileCompletedAt || null,
    profileComplete,
    privacyPolicyAcceptedAt: user.privacyPolicyAcceptedAt || null,
    accountStatus: user.status || 'active',
    deletionRequestedAt: user.deletionRequestedAt || null,
    deletionScheduledAt: user.deletionScheduledAt || null,
    lastLoginAt: user.lastLoginAt,
    lastLoginIp: user.lastLoginIp || null,
    lastLoginLocation: user.lastLoginLocation || null,
    lastLoginProvider: user.lastLoginProvider || null,
    isAdmin: isAdminUser(user),
    authMethods: buildAuthMethods(user),
    // social_uid 换 appid 可能不一致的兜底：引导绑邮箱作为跨应用找回/合并锚点
    accountRecovery: {
      emailBound,
      needsEmailBind: !emailBound,
      mergeHint: emailBound ? null : '建议绑定邮箱：更换快捷登录应用配置后第三方标识可能变化，绑定邮箱可找回并合并账号，避免变成新号。'
    },
    security: {
      isAdmin: isAdminUser(user),
      loginPersistence: 'token_profile_bootstrap',
      verification: getVerifyCodeDeliveryStatus()
    }
  };
};

const loadUserSocialIdentities = async (userId) => {
  if (!userId) return [];

  const identities = await UserSocialIdentity.findAll({
    where: { user_id: userId },
    order: [['last_login_at', 'DESC'], ['createdAt', 'DESC']]
  });

  return identities.map(buildSocialIdentityPayload);
};

const buildProfilePayload = async (user, req = null) => {
  const socialIdentities = await loadUserSocialIdentities(user.id);
  const payload = buildUserPayload(user, req);
  payload.socialIdentities = socialIdentities;
  payload.authMethods = buildAuthMethods(user, socialIdentities.map((item) => item.provider));
  return payload;
};

const buildSocialIdentityPayload = (identity, user = null) => ({
  username: user?.username || null,
  profileComplete: user ? isProfileComplete(user) : false,
  provider: identity.provider,
  nickname: identity.nickname || null,
  avatar: identity.avatar || null,
  lastLoginAt: identity.last_login_at || null,
  createdAt: identity.createdAt || null
});

const getProviderDisplayName = (provider) => ({
  qq: 'QQ用户',
  wx: '微信用户',
  google: 'Google用户',
  github: 'GitHub用户'
}[provider] || '用户');

const AVATAR_CONTENT_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const isOwnAvatarUrl = (value) => {
  const url = String(value || '');
  if (!url) return false;
  if (url.includes('/avatars/social/')) return true;
  const base = String(process.env.STORAGE_PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  return Boolean(base && url.startsWith(`${base}/`));
};

// 社交头像转存对象存储（R2 公开媒体桶），存自有 URL；未启用/下载失败/类型不符时回退第三方热链。
const transferSocialAvatar = async (provider, socialUid, avatarUrl, existingAvatar = null) => {
  const source = String(avatarUrl || '').trim();
  if (!/^https?:\/\//i.test(source)) return source || existingAvatar || null;
  if (isOwnAvatarUrl(existingAvatar)) return existingAvatar; // 已转存过，不重复下载
  if (!objectStorage.isObjectStorageEnabled()) return source;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await safeFetch(source, { headers: { Accept: 'image/*' }, signal: controller.signal });
    } finally { clearTimeout(timer); }
    if (!response.ok) return source;
    const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = AVATAR_CONTENT_TYPES[contentType];
    if (!ext) return source;
    const body = Buffer.from(await response.arrayBuffer());
    if (!body.length || body.length > 2 * 1024 * 1024) return source;
    const digest = crypto.createHash('sha256').update(`${provider}:${socialUid}`).digest('hex').slice(0, 24);
    const contentHash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 12);
    const result = await objectStorage.putObject({
      key: `avatars/social/${provider}/${digest}-${contentHash}.${ext}`,
      body, contentType, visibility: 'public'
    });
    return result.publicUrl || result.url || source;
  } catch (_e) {
    return source; // 转存失败回退热链，不阻塞登录
  }
};

// 社交登录的后台收尾：头像转存到自有存储、IP 定位、通知设置/新手播种、登录日志。
// 登录时先落第三方热链头像与旧定位，后台完成后用「条件更新」替换——
// 仅当字段仍是登录时写入的值才覆盖，用户期间改了头像/新登录改了定位都不会被旧任务冲掉。
const scheduleSocialLoginBackground = ({
  reqSnapshot, provider, socialUid, userId, identityId,
  profileAvatar, identityAvatarAtLogin, userAvatarAtLogin,
  previousLocation, needsLocation, seedStarter
}) => {
  runInBackground('socialLoginBackground', async () => {
    const jobs = [
      ensureNotificationSettings(userId, seedStarter ? { seedStarter: true } : {}),
      recordLogin(reqSnapshot, userId, provider, true)
    ];

    if (needsLocation) {
      jobs.push((async () => {
        const location = await resolveRequestLocation(reqSnapshot, previousLocation || '');
        if (location && location !== previousLocation) {
          await User.update(
            { lastLoginLocation: location },
            { where: { id: userId, lastLoginLocation: previousLocation || null } }
          );
        }
      })());
    }

    if (profileAvatar && !isOwnAvatarUrl(identityAvatarAtLogin)) {
      jobs.push((async () => {
        const storedAvatar = await transferSocialAvatar(provider, socialUid, profileAvatar, identityAvatarAtLogin);
        if (!storedAvatar || storedAvatar === profileAvatar) return; // 转存失败/未启用：保留热链
        await UserSocialIdentity.update(
          { avatar: storedAvatar },
          { where: { id: identityId, avatar: identityAvatarAtLogin || null } }
        );
        // 用户头像当时用的正是这条热链才替换为自有 URL；自定义头像不动
        if (userAvatarAtLogin && userAvatarAtLogin === profileAvatar) {
          await User.update(
            { avatar: storedAvatar },
            { where: { id: userId, avatar: profileAvatar } }
          );
        }
      })());
    }

    const results = await Promise.allSettled(jobs);
    results.forEach((result) => {
      if (result.status === 'rejected') {
        Logger.warn('Social login background job failed', { provider, error: result.reason?.message || String(result.reason) });
      }
    });
  });
};

const upsertSocialIdentity = async (provider, profile = {}, req = null, options = {}) => {
  const socialUid = String(profile.social_uid || '').trim();
  if (!socialUid) {
    throw new Error('聚合登录未返回可用的第三方身份标识');
  }

  let identity = await UserSocialIdentity.findOne({
    where: { provider, social_uid: socialUid }
  });

  const action = options.action === 'bind' ? 'bind' : 'login';
  const bindUserId = options.bindUserId ? Number(options.bindUserId) : null;
  let user = identity ? await User.findByPk(identity.user_id) : null;
  const profileNickname = String(profile.nickname || '').trim();
  const profileAvatar = String(profile.faceimg || profile.avatar || '').trim();
  // 提速：IP 定位（最长 ~1.2s）与头像转存（最长 8s+上传）不再串行阻塞回调，
  // 先用资料自带定位/第三方热链头像落库，后台完成后再条件更新（见 scheduleSocialLoginBackground）。
  const profileLocation = String(profile.location || '').trim();
  const profileIp = String(profile.ip || getRequestIp(req) || '').trim();
  const immediateAvatar = isOwnAvatarUrl(identity?.avatar)
    ? identity.avatar
    : (profileAvatar || identity?.avatar || null);

  if (user && isDeletedUser(user)) {
    const error = new Error('该账户已注销，无法继续登录');
    error.statusCode = 401;
    throw error;
  }

  if (action === 'bind') {
    if (!bindUserId) {
      const error = new Error('绑定会话已失效，请返回后重新绑定');
      error.statusCode = 401;
      throw error;
    }

    user = await User.findByPk(bindUserId);
    if (!user) {
      const error = new Error('绑定账户不存在');
      error.statusCode = 404;
      throw error;
    }

    if (identity && Number(identity.user_id) !== Number(bindUserId)) {
      const error = new Error('该第三方账号已绑定到其他账户。如这是你的旧账号，请先登录旧账号并绑定邮箱确认归属，再联系合并，避免数据分散在两个账号。');
      error.statusCode = 409;
      throw error;
    }

    const existingForUser = await UserSocialIdentity.findOne({ where: { user_id: bindUserId, provider } });
    if (existingForUser && String(existingForUser.social_uid) !== socialUid) {
      const error = new Error('当前账户已绑定另一个同平台账号，请先解绑后再绑定新的。');
      error.statusCode = 409;
      throw error;
    }
    if (!identity) {
      identity = await UserSocialIdentity.create({
        user_id: bindUserId,
        provider,
        social_uid: socialUid
      });
    }
  }

  let isNewUser = false;
  if (!user) {
    isNewUser = true;
    user = await User.create({
      username: null,
      nickname: profileNickname || null,
      email: null,
      password: null,
      avatar: immediateAvatar || null,
      emailVerifiedAt: null,
      lastLoginAt: new Date(),
      lastLoginProvider: provider,
      lastLoginLocation: profileLocation || null,
      lastLoginIp: profileIp || null,
      emailBoundAt: null,
      usernameLockedAt: null,
      profileCompletedAt: null,
      privacyPolicyAcceptedAt: null,
      status: 'pending_profile'
    });
    // 通知设置/新手播种改后台执行（seedStarter 标记在下方统一调度）

    identity = await UserSocialIdentity.create({
      user_id: user.id,
      provider,
      social_uid: socialUid
    });
  }

  identity.access_token = null; // 聚合登录 token 用完即弃，不落库
  identity.nickname = profileNickname || identity.nickname || null;
  identity.avatar = immediateAvatar || identity.avatar || null;
  identity.gender = profile.gender || identity.gender || null;
  identity.location = profile.location || identity.location || null;
  identity.ip = profile.ip || identity.ip || null;
  const { access_token: _drop, ...safeProfile } = profile || {};
  identity.raw_profile = safeProfile;
  identity.last_login_at = new Date();
  await identity.save();

  user.lastLoginAt = new Date();
  user.lastLoginProvider = provider;
  user.lastLoginLocation = profileLocation || user.lastLoginLocation || null;
  user.lastLoginIp = profileIp || user.lastLoginIp || null;
  if (!user.nickname && profileNickname) {
    user.nickname = profileNickname;
  }
  if (immediateAvatar && (!user.avatar || user.avatar === profileAvatar)) {
    user.avatar = immediateAvatar;
  }
  await user.save();

  // 头像转存/IP 定位/通知设置播种/登录日志全部后台收尾，不阻塞发 token 与回跳
  scheduleSocialLoginBackground({
    reqSnapshot: snapshotRequest(req),
    provider,
    socialUid,
    userId: user.id,
    identityId: identity.id,
    profileAvatar,
    identityAvatarAtLogin: identity.avatar || null,
    userAvatarAtLogin: user.avatar || null,
    previousLocation: user.lastLoginLocation || null,
    needsLocation: !profileLocation,
    seedStarter: isNewUser
  });

  return { user, identity };
};

const getJuheConnectUrl = () => `${JUHE_LOGIN_BASE_URL}/connect.php`;

const getJuheCallbackUrl = () => JUHE_LOGIN_CALLBACK;

const ensureJuheConfig = () => {
  if (!JUHE_LOGIN_APPID || !JUHE_LOGIN_APPKEY || !getJuheCallbackUrl()) {
    throw new Error('快捷登录尚未配置');
  }
};

// 聚合登录请求超时：start 实测最慢约 6s（GitHub），给足余量但不无限挂起；
// 超时返回可读错误让用户重试，错误信息不带 URL（URL 内含 appkey）。
const JUHE_START_TIMEOUT_MS = Math.max(3000, Number(process.env.JUHE_LOGIN_START_TIMEOUT_MS || 10000));
const JUHE_CALLBACK_TIMEOUT_MS = Math.max(3000, Number(process.env.JUHE_LOGIN_CALLBACK_TIMEOUT_MS || 12000));

const requestJuhe = async (params, fallbackMessage, timeoutMs = JUHE_START_TIMEOUT_MS) => {
  ensureJuheConfig();
  const url = new URL(getJuheConnectUrl());
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, value);
    }
  });

  try {
    const response = await fetchCompat(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs)
    });
    return await readJuheResult(response, fallbackMessage);
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      const timeoutError = new Error('快捷登录服务响应超时，请稍后重试');
      timeoutError.statusCode = 504;
      throw timeoutError;
    }
    throw err;
  }
};

// state 不依赖跨域 cookie：透传到回调 URL 路径 /callback/<stateJWT>，聚合回调追加 ?type&code 不影响路径
const fetchJuheLoginTarget = async (provider, state) => requestJuhe({
  act: 'login',
  appid: JUHE_LOGIN_APPID,
  appkey: JUHE_LOGIN_APPKEY,
  type: provider,
  redirect_uri: state ? `${getJuheCallbackUrl().replace(/\/+$/, '')}/${encodeURIComponent(state)}` : getJuheCallbackUrl()
}, '聚合登录地址获取失败');

const fetchJuheUserProfile = async ({ provider, code }) => requestJuhe({
  act: 'callback',
  appid: JUHE_LOGIN_APPID,
  appkey: JUHE_LOGIN_APPKEY,
  type: provider,
  code
}, '聚合登录用户信息获取失败', JUHE_CALLBACK_TIMEOUT_MS);

const countLoginMethods = async (userId, userOverride = null) => {
  const user = userOverride || await User.findByPk(userId);
  if (!user) return 0;
  const socialCount = await UserSocialIdentity.count({ where: { user_id: user.id } });
  return Number(Boolean(user.password)) + Number(hasBoundEmail(user)) + socialCount;
};

const ensureCanRemoveLoginMethod = async (user, removing = {}) => {
  const socialCount = await UserSocialIdentity.count({ where: { user_id: user.id } });
  const nextCount = Number(Boolean(user.password && !removing.password))
    + Number(hasBoundEmail(user) && !removing.email)
    + Math.max(0, socialCount - Number(Boolean(removing.social)));

  if (nextCount < 1) {
    const error = new Error('至少需要保留一种可用登录方式，只有注销账户时才会清除全部绑定');
    error.statusCode = 409;
    throw error;
  }
};

const markAccountDeletionPending = async (user, req = null) => {
  const now = new Date();
  const scheduledAt = new Date(now.getTime() + ACCOUNT_DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000);
  user.status = 'deletion_pending';
  user.deletionRequestedAt = now;
  user.deletionScheduledAt = scheduledAt;
  user.lastLoginIp = getRequestIp(req) || user.lastLoginIp || null;
  user.lastLoginLocation = await resolveRequestLocation(req, user.lastLoginLocation) || user.lastLoginLocation || null;
  await user.save();
  return scheduledAt;
};

const findBoundSocialIdentity = async ({ userId, provider, socialUid }) => UserSocialIdentity.findOne({
  where: {
    user_id: userId,
    provider,
    social_uid: socialUid
  }
});

exports.checkUsername = async (req, res, next) => {
  try {
    const username = normalizeUsername(req.query.username);
    if (!username || !/^[a-zA-Z0-9]{6,20}$/.test(username)) {
      return badRequest(res, '用户名必须为 6-20 位字母或数字');
    }

    const available = await isUsernameAvailable(username, req.userId || null);
    return success(res, { username, available }, available ? '用户名可用' : '该用户名已被使用');
  } catch (err) {
    return next(err);
  }
};

exports.register = async (req, res, next) => {
  try {
    const name = normalizeUsername(req.body.name);
    const nickname = String(req.body.nickname || name || '').trim();
    const email = normalizeEmail(req.body.email);
    const password = req.body.password;
    const verificationCode = String(req.body.verificationCode || '').trim();
    const acceptedPrivacyPolicy = Boolean(req.body.acceptedPrivacyPolicy);

    Logger.info('User registration attempt', { email, username: name });

    if (!name || !email || !password || !verificationCode) {
      return badRequest(res, '注册信息不完整');
    }

    if (!acceptedPrivacyPolicy) {
      return badRequest(res, '请先阅读并同意《用户协议》与《隐私政策》');
    }

    if (!/^[a-zA-Z0-9]{6,20}$/.test(name)) {
      return badRequest(res, '用户名必须为 6-20 位字母或数字');
    }

    // 先查重、后验码：冲突时不消耗验证码，也不给爆破留计数机会
    const existingByEmail = await User.findOne({ where: { email } });
    const existingByUsername = await findUserByUsername(name);

    if (existingByUsername && (!existingByEmail || existingByUsername.id !== existingByEmail.id)) {
      return conflict(res, '该用户名已被使用');
    }

    if (existingByEmail?.password) {
      return conflict(res, '该邮箱已注册，请直接登录');
    }

    const verifyResult = await verifyCode(email, verificationCode, 'email_verify');
    if (!verifyResult.valid) {
      return badRequest(res, verifyResult.message);
    }

    if (existingByEmail) {

      existingByEmail.username = name;
      existingByEmail.nickname = nickname || existingByEmail.nickname || name;
      existingByEmail.password = password;
      existingByEmail.emailVerifiedAt = existingByEmail.emailVerifiedAt || new Date();
      existingByEmail.emailBoundAt = existingByEmail.emailBoundAt || new Date();
      existingByEmail.usernameLockedAt = existingByEmail.usernameLockedAt || new Date();
      existingByEmail.profileCompletedAt = new Date();
      existingByEmail.privacyPolicyAcceptedAt = new Date();
      existingByEmail.lastLoginAt = new Date();
      existingByEmail.lastLoginIp = getRequestIp(req) || existingByEmail.lastLoginIp || null;
      existingByEmail.lastLoginLocation = await resolveRequestLocation(req, existingByEmail.lastLoginLocation) || existingByEmail.lastLoginLocation || null;
      existingByEmail.lastLoginProvider = 'email_register';
      existingByEmail.status = 'active';
      await existingByEmail.save();
      await ensureNotificationSettings(existingByEmail.id, { seedStarter: true });

      const token = generateToken(existingByEmail.id, existingByEmail.tokenVersion);
      return success(res, {
        user: await buildProfilePayload(existingByEmail, req),
        token,
        nextAction: WELCOME_NEXT_ACTION
      }, '账户创建成功');
    }

    const user = await User.create({
      username: name,
      nickname: nickname || name,
      email,
      password,
      emailVerifiedAt: new Date(),
      emailBoundAt: new Date(),
      usernameLockedAt: new Date(),
      profileCompletedAt: new Date(),
      privacyPolicyAcceptedAt: new Date(),
      status: 'active',
      lastLoginAt: new Date(),
      lastLoginIp: getRequestIp(req) || null,
      lastLoginLocation: await resolveRequestLocation(req) || null,
      lastLoginProvider: 'email_register'
    });

    await ensureNotificationSettings(user.id, { seedStarter: true });

    const token = generateToken(user.id, user.tokenVersion);
    Logger.info('User registered successfully', { userId: user.id, email });
    return created(res, {
      user: await buildProfilePayload(user, req),
      token,
      nextAction: WELCOME_NEXT_ACTION
    }, '注册成功');
  } catch (err) {
    Logger.error('Registration error', { error: err.message, email: req.body.email });
    return next(err);
  }
};

exports.login = async (req, res, next) => {
  try {
    const loginId = String(req.body.loginId || req.body.email || '').trim();
    const password = req.body.password;

    Logger.info('User login attempt', { loginId });

    const user = loginId.includes('@')
      ? await User.findOne({ where: { email: normalizeEmail(loginId) } })
      : await findUserByUsername(normalizeUsername(loginId));
    if (!user) {
      await recordLogin(req, null, 'password', false, 'user_not_found');
      return unauthorized(res, '账号或密码错误');
    }

    if (isDeletedUser(user)) {
      await recordLogin(req, user.id, 'password', false, 'deleted');
      return unauthorized(res, '该账户已注销，无法继续登录');
    }

    if (!user.password) {
      await recordLogin(req, user.id, 'password', false, 'no_password');
      return unauthorized(res, '该账户尚未设置密码，请使用邮箱验证码登录');
    }

    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      await recordLogin(req, user.id, 'password', false, 'bad_password');
      return unauthorized(res, '账号或密码错误');
    }

    user.lastLoginAt = new Date();
    user.lastLoginIp = getRequestIp(req) || user.lastLoginIp || null;
    user.lastLoginLocation = await resolveRequestLocation(req, user.lastLoginLocation) || user.lastLoginLocation || null;
    user.lastLoginProvider = 'password';
    await user.save();
    await recordLogin(req, user.id, 'password', true);

    const token = generateToken(user.id, user.tokenVersion);
    return success(res, {
      user: await buildProfilePayload(user, req),
      token
    }, '登录成功');
  } catch (err) {
    Logger.error('Login error', { error: err.message, loginId: req.body.loginId || req.body.email });
    return next(err);
  }
};

exports.loginWithCode = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || '').trim();

    if (!email || !code) {
      return badRequest(res, '邮箱和验证码不能为空');
    }

    const verifyResult = await verifyCode(email, code, 'email_login');
    if (!verifyResult.valid) {
      const known = await User.findOne({ where: { email } }).catch(() => null);
      await recordLogin(req, known?.id || null, 'email_code', false, 'bad_code');
      return badRequest(res, verifyResult.message);
    }

    const user = await User.findOne({ where: { email } });
    if (!user) {
      await recordLogin(req, null, 'email_code', false, 'user_not_found');
      return notFound(res, '该邮箱尚未注册，请先注册账户');
    }

    if (isDeletedUser(user)) {
      await recordLogin(req, user.id, 'email_code', false, 'deleted');
      return unauthorized(res, '该账户已注销，无法继续登录');
    }

    if (!hasBoundEmail(user)) {
      await recordLogin(req, user.id, 'email_code', false, 'email_not_bound');
      return unauthorized(res, '该账户尚未绑定邮箱，请使用其他方式登录');
    }

    user.emailVerifiedAt = user.emailVerifiedAt || new Date();
    user.lastLoginAt = new Date();
    user.lastLoginIp = getRequestIp(req) || user.lastLoginIp || null;
    user.lastLoginLocation = await resolveRequestLocation(req, user.lastLoginLocation) || user.lastLoginLocation || null;
    user.lastLoginProvider = 'email_code';
    await user.save();
    await recordLogin(req, user.id, 'email_code', true);

    await ensureNotificationSettings(user.id);

    const token = generateToken(user.id, user.tokenVersion);
    return success(res, {
      user: await buildProfilePayload(user, req),
      token
    }, '登录成功');
  } catch (err) {
    Logger.error('Login with code error', { error: err.message, email: req.body.email });
    return next(err);
  }
};

exports.getProfile = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    if (!user) {
      return notFound(res, '用户不存在');
    }
    if (isDeletedUser(user)) {
      return unauthorized(res, '该账户已注销');
    }

    return success(res, await buildProfilePayload(user, req));
  } catch (err) {
    return next(err);
  }
};

exports.updateProfile = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    if (!user) {
      return notFound(res, '用户不存在');
    }

    const requestedUsername = normalizeUsername(req.body.username || '');
    if (requestedUsername && requestedUsername !== String(user.username || '').toLowerCase()) {
      return badRequest(res, '用户名是唯一身份铭牌，注册完成后不可修改');
    }

    // 昵称可重名、不做唯一校验；用户名唯一不可改（上方已拦）
    const nickname = String(req.body.nickname || req.body.displayName || req.body.name || '').trim();
    if (nickname) {
      const nickCheck = checkContent(nickname);
      if (!nickCheck.ok) return badRequest(res, nickCheck.reason);
      user.nickname = nickname.slice(0, 120);
    }
    if (req.body.signature !== undefined) {
      const signature = String(req.body.signature || '').trim();
      if (signature) {
        const sigCheck = checkContent(signature);
        if (!sigCheck.ok) return badRequest(res, sigCheck.reason);
      }
      user.signature = signature ? signature.slice(0, 120) : null;
    }

    if (req.file) {
      user.avatar = storedFileUrl(req.file, 'icons');
    }

    await user.save();
    return success(res, await buildProfilePayload(user, req), '更新成功');
  } catch (err) {
    Logger.error('Update profile error', { error: err.message, userId: req.userId });
    return next(err);
  }
};

exports.sendVerifyCode = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const type = String(req.body.type || 'other').trim();

    if (!email) {
      return badRequest(res, '邮箱不能为空');
    }

    if (!VERIFY_CODE_TYPES.has(type)) {
      return badRequest(res, '不支持的验证码类型');
    }

    const existingUser = await User.findOne({ where: { email } });

    if ((type === 'email_verify' || type === 'email_bind') && existingUser) {
      return conflict(res, '该邮箱已注册，请直接登录');
    }

    if (type === 'email_login' && !existingUser) {
      return notFound(res, '该邮箱尚未注册，请先注册账户');
    }

    if ((type === 'password_change' || type === 'password_reset' || type === 'email_unbind' || type === 'account_delete') && !existingUser) {
      return notFound(res, '该邮箱尚未注册');
    }

    const result = await sendVerifyCode(email, type);
    return success(res, {
      verification: {
        enabled: result.delivery.enabled,
        deliveryMode: result.delivery.deliveryMode
      },
      cooldownSeconds: result.cooldownSeconds
    }, '验证码已发送');
  } catch (err) {
    return sendCodeError(res, err) || next(err);
  }
};

exports.verifyCode = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || '').trim();
    const type = req.body.type ? String(req.body.type).trim() : null;

    if (!email || !code) {
      return badRequest(res, '邮箱和验证码不能为空');
    }

    if (type && !VERIFY_CODE_TYPES.has(type)) {
      return badRequest(res, '不支持的验证码类型');
    }

    const result = await verifyCode(email, code, type || null);
    if (!result.valid) {
      if (result.locked) {
        return res.status(429).json({
          success: false,
          error: result.message,
          code: 429,
          retryAfterSeconds: result.retryAfterSeconds || 900
        });
      }
      return badRequest(res, result.message);
    }

    const data = {};
    if (type === 'password_change' || type === 'password_reset') {
      const user = await User.findOne({ where: { email } });
      data.ticket = createActionTicket({
        email,
        userId: user?.id || null,
        type
      });
    }

    return success(res, data, '验证码验证成功');
  } catch (err) {
    return next(err);
  }
};

exports.sendEmailBindCode = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    if (!email) {
      return badRequest(res, '邮箱不能为空');
    }

    const existing = await User.findOne({ where: { email } });
    if (existing && Number(existing.id) !== Number(req.userId)) {
      return conflict(res, '该邮箱已被其他账户绑定。如这是你的旧账号，请先登录旧账号确认数据，再走账号合并，不要在新账号重复建数据。');
    }

    const result = await sendVerifyCode(email, 'email_bind');
    return success(res, {
      verification: {
        enabled: result.delivery.enabled,
        deliveryMode: result.delivery.deliveryMode
      }
    }, '验证码已发送');
  } catch (err) {
    return sendCodeError(res, err) || next(err);
  }
};

exports.bindEmail = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    if (!user) {
      return notFound(res, '用户不存在');
    }

    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || req.query.code || '').trim();
    if (!email || !code) {
      return badRequest(res, '邮箱和验证码不能为空');
    }

    const existing = await User.findOne({
      where: {
        email,
        id: { [Op.ne]: user.id }
      }
    });
    if (existing) {
      return conflict(res, '该邮箱已被其他账户绑定。如这是你的旧账号，请先登录旧账号确认数据，再走账号合并，不要在新账号重复建数据。');
    }

    const verifyResult = await verifyCode(email, code, 'email_bind');
    if (!verifyResult.valid) {
      return badRequest(res, verifyResult.message);
    }

    user.email = email;
    user.emailVerifiedAt = new Date();
    user.emailBoundAt = new Date();
    await user.save();

    return success(res, await buildProfilePayload(user, req), '邮箱已绑定');
  } catch (err) {
    return next(err);
  }
};

exports.sendEmailUnbindCode = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    if (!user) {
      return notFound(res, '用户不存在');
    }

    if (!hasBoundEmail(user)) {
      return badRequest(res, '当前账号未绑定邮箱');
    }

    const result = await sendVerifyCode(user.email, 'email_unbind');
    return success(res, {
      email: user.email,
      verification: {
        enabled: result.delivery.enabled,
        deliveryMode: result.delivery.deliveryMode
      }
    }, '验证码已发送');
  } catch (err) {
    return sendCodeError(res, err) || next(err);
  }
};

exports.unbindEmail = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    if (!user) {
      return notFound(res, '用户不存在');
    }

    if (!hasBoundEmail(user)) {
      return badRequest(res, '当前账号未绑定邮箱');
    }

    await ensureCanRemoveLoginMethod(user, { email: true });

    const code = String(req.body.code || req.query.code || '').trim();
    if (!code) {
      return badRequest(res, '验证码不能为空');
    }

    const verifyResult = await verifyCode(user.email, code, 'email_unbind');
    if (!verifyResult.valid) {
      return badRequest(res, verifyResult.message);
    }

    user.email = null;
    user.emailVerifiedAt = null;
    user.emailBoundAt = null;
    await user.save();

    return success(res, await buildProfilePayload(user, req), '邮箱已解绑');
  } catch (err) {
    if (err.statusCode === 409) {
      return conflict(res, err.message);
    }
    return next(err);
  }
};

exports.changePassword = async (req, res, next) => {
  try {
    const { newPassword, confirmPassword, ticket } = req.body;
    const oldPassword = req.body.currentPassword || req.body.oldPassword || '';

    if (!newPassword) {
      return badRequest(res, '新密码不能为空');
    }

    if (newPassword !== confirmPassword) {
      return badRequest(res, '两次输入的新密码不一致');
    }

    let targetUserId = req.userId || null;
    let targetEmail = null;

    if (ticket) {
      const decodedTicket = verifyActionTicket(ticket, ['password_change', 'password_reset']);
      if (!decodedTicket) {
        return unauthorized(res, '密码修改凭证无效或已过期');
      }

      targetEmail = decodedTicket.email || null;
      if (!targetUserId && decodedTicket.userId) {
        targetUserId = decodedTicket.userId;
      }

      if (req.userId && decodedTicket.userId && Number(decodedTicket.userId) !== Number(req.userId)) {
        return unauthorized(res, '密码修改凭证与当前账户不匹配');
      }
    }

    if (!targetUserId && !targetEmail) {
      return unauthorized(res, '请先完成身份验证');
    }

    const user = targetUserId
      ? await User.findByPk(targetUserId)
      : await User.findOne({ where: { email: targetEmail } });

    if (!user) {
      return notFound(res, '用户不存在');
    }

    if (targetEmail && user.email !== targetEmail) {
      return unauthorized(res, '密码修改凭证与当前账户不匹配');
    }

    // 改密必须二选一验明身份：邮箱验证码 ticket，或旧密码。仅凭登录态不够。
    if (!ticket) {
      if (!user.password) {
        return badRequest(res, '当前账户尚未设置密码，请先通过邮箱验证码获取改密凭证');
      }
      if (!oldPassword) {
        return badRequest(res, '修改密码需提供旧密码，或先通过邮箱验证码获取改密凭证');
      }
      const oldPasswordValid = await user.comparePassword(oldPassword);
      if (!oldPasswordValid) {
        return unauthorized(res, '旧密码不正确');
      }
      if (oldPassword === newPassword) {
        return badRequest(res, '新密码不能与旧密码相同');
      }
    }

    user.password = newPassword;
    user.emailVerifiedAt = user.emailVerifiedAt || new Date();
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1; // 吊销全部旧会话
    await user.save();

    // 当前登录态改密时签发新 token 续上本机，其它设备旧 token 失效
    const token = req.userId && Number(req.userId) === Number(user.id)
      ? generateToken(user.id, user.tokenVersion) : null;
    return success(res, token ? { token } : null, '密码修改成功，其它设备已下线');
  } catch (err) {
    return next(err);
  }
};

exports.resetPassword = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || '').trim();
    const { newPassword, confirmPassword } = req.body;

    if (!email || !code || !newPassword || !confirmPassword) {
      return badRequest(res, '参数不完整');
    }

    if (newPassword !== confirmPassword) {
      return badRequest(res, '两次输入的新密码不一致');
    }

    const verifyResult = await verifyCode(email, code, 'password_reset');
    if (!verifyResult.valid) {
      return badRequest(res, verifyResult.message);
    }

    const user = await User.findOne({ where: { email } });
    if (!user) {
      return notFound(res, '用户不存在');
    }

    user.password = newPassword;
    user.emailVerifiedAt = user.emailVerifiedAt || new Date();
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1; // 重置后吊销全部旧会话
    await user.save();

    return success(res, null, '密码重置成功，请重新登录');
  } catch (err) {
    return next(err);
  }
};

exports.startSocialLogin = async (req, res, next) => {
  try {
    const provider = normalizeProvider(req.params.type);
    if (!provider) {
      return badRequest(res, '不支持的快捷登录方式');
    }

    const state = createSocialState({
      provider,
      redirect: req.query.redirect,
      platform: req.query.platform
    });

    res.cookie('habitlearner_social_state', state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: '/',
      ...(process.env.NODE_ENV === 'production' ? { domain: '.habitlearner.cn' } : {})
    });

    const loginData = await fetchJuheLoginTarget(provider, state);
    if (!loginData.url && !loginData.qrcode) {
      throw new Error('聚合登录未返回跳转地址');
    }

    // 微信扫码形态：format=json 时返回 qrcode 给前端弹窗展示，不直接跳转
    if (String(req.query.format || '') === 'json') {
      return success(res, {
        provider,
        url: loginData.url || null,
        qrcode: loginData.qrcode || null
      }, '已生成快捷登录地址');
    }
    return res.redirect(loginData.url);
  } catch (err) {
    Logger.error('Social login start error', { error: err.message, type: req.params.type });
    return redirectToFrontendAuth(res, { error: err.message || '快捷登录启动失败' });
  }
};

exports.startSocialLinkLogin = async (req, res, next) => {
  try {
    const provider = normalizeProvider(req.params.type);
    if (!provider) {
      return badRequest(res, '不支持的快捷登录方式');
    }

    const state = createSocialState({
      provider,
      redirect: req.body?.redirect || req.query.redirect || '/profile',
      action: 'bind',
      userId: req.userId,
      platform: req.body?.platform || req.query.platform
    });

    res.cookie('habitlearner_social_state', state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: '/',
      ...(process.env.NODE_ENV === 'production' ? { domain: '.habitlearner.cn' } : {})
    });

    const loginData = await fetchJuheLoginTarget(provider, state);
    if (!loginData.url && !loginData.qrcode) {
      throw new Error('聚合登录未返回跳转地址');
    }

    return success(res, { url: loginData.url || null, qrcode: loginData.qrcode || null, provider }, '已生成绑定链接');
  } catch (err) {
    Logger.error('Social link login error', { error: err.message, type: req.params.type, userId: req.userId });
    return next(err);
  }
};

exports.startSocialUnlinkLogin = async (req, res, next) => {
  try {
    const provider = normalizeProvider(req.params.type);
    if (!provider) {
      return badRequest(res, '不支持的快捷登录方式');
    }

    const user = await User.findByPk(req.userId);
    if (!user) {
      return notFound(res, '用户不存在');
    }

    const existing = await UserSocialIdentity.findOne({
      where: { user_id: user.id, provider }
    });
    if (!existing) {
      return badRequest(res, '该第三方账号尚未绑定');
    }

    await ensureCanRemoveLoginMethod(user, { social: true });

    const state = createSocialState({
      provider,
      redirect: req.body?.redirect || req.query.redirect || '/profile',
      action: 'unlink',
      userId: req.userId,
      platform: req.body?.platform || req.query.platform
    });

    res.cookie('habitlearner_social_state', state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: '/',
      ...(process.env.NODE_ENV === 'production' ? { domain: '.habitlearner.cn' } : {})
    });

    const loginData = await fetchJuheLoginTarget(provider, state);
    if (!loginData.url && !loginData.qrcode) {
      throw new Error('聚合登录未返回跳转地址');
    }

    return success(res, { url: loginData.url || null, qrcode: loginData.qrcode || null, provider }, '已生成解绑验证链接');
  } catch (err) {
    Logger.error('Social unlink login error', { error: err.message, type: req.params.type, userId: req.userId });
    if (err.statusCode === 409) {
      return conflict(res, err.message);
    }
    return next(err);
  }
};

exports.handleJuheCallback = async (req, res, next) => {
  try {
    const state = String(req.params.state || req.query.state || readCookie(req, 'habitlearner_social_state') || '').trim();
    const decodedState = verifySocialState(state);
    if (!decodedState) {
      scheduleRecordLogin(req, null, normalizeProvider(req.query.type) || 'social', false, 'state_expired');
      return redirectToFrontendAuth(res, { error: '快捷登录状态已过期，请重新登录' });
    }

    const code = String(req.query.code || '').trim();
    const callbackProvider = normalizeProvider(req.query.type);
    if (!code || !callbackProvider) {
      scheduleRecordLogin(req, decodedState.userId, decodedState.provider, false, 'bad_callback');
      return redirectAuthResult(res, decodedState.platform, { error: '快捷登录回调参数不完整' });
    }

    if (callbackProvider !== decodedState.provider) {
      scheduleRecordLogin(req, decodedState.userId, callbackProvider, false, 'provider_mismatch');
      return redirectAuthResult(res, decodedState.platform, { error: '快捷登录类型不匹配，请重新登录' });
    }

    const profile = await fetchJuheUserProfile({
      code,
      provider: callbackProvider
    });

    if (decodedState.action === 'unlink') {
      const socialUid = String(profile.social_uid || '').trim();
      const identity = await findBoundSocialIdentity({
        userId: decodedState.userId,
        provider: callbackProvider,
        socialUid
      });
      if (!identity) {
        scheduleRecordLogin(req, decodedState.userId, callbackProvider, false, 'unlink_mismatch');
        return redirectAuthResult(res, decodedState.platform, { error: '第三方身份验证不匹配，解绑已取消' });
      }

      const user = await User.findByPk(decodedState.userId);
      await ensureCanRemoveLoginMethod(user, { social: true });
      await identity.destroy();
      const token = generateToken(user.id, user.tokenVersion);
      res.clearCookie('habitlearner_social_state');
      return redirectAuthResult(res, decodedState.platform, {
        token,
        userId: String(user.id),
        redirect: decodedState.redirect,
        provider: callbackProvider,
        complete: '1',
        action: 'unlink',
        message: '第三方登录已解绑'
      });
    }

    if (decodedState.action === 'delete') {
      const socialUid = String(profile.social_uid || '').trim();
      const identity = await findBoundSocialIdentity({
        userId: decodedState.userId,
        provider: callbackProvider,
        socialUid
      });
      if (!identity) {
        scheduleRecordLogin(req, decodedState.userId, callbackProvider, false, 'delete_mismatch');
        return redirectAuthResult(res, decodedState.platform, { error: '第三方身份验证不匹配，注销已取消' });
      }

      const user = await User.findByPk(decodedState.userId);
      const scheduledAt = await markAccountDeletionPending(user, req);
      const token = generateToken(user.id, user.tokenVersion);
      res.clearCookie('habitlearner_social_state');
      return redirectAuthResult(res, decodedState.platform, {
        token,
        userId: String(user.id),
        redirect: decodedState.redirect,
        provider: callbackProvider,
        complete: '1',
        action: 'delete',
        message: `账户已进入 ${ACCOUNT_DELETION_GRACE_DAYS} 天注销冷静期`,
        deletionScheduledAt: scheduledAt.toISOString()
      });
    }

    const { user, identity } = await upsertSocialIdentity(callbackProvider, profile, req, {
      action: decodedState.action,
      bindUserId: decodedState.userId
    });
    // 首次快捷登录注册闸：未同意用户协议与隐私政策不发 token，走补全页同意后才完成注册；老用户已同意不受影响
    const profileComplete = isProfileComplete(user) && Boolean(user.privacyPolicyAcceptedAt);
    const token = profileComplete ? generateToken(user.id, user.tokenVersion) : '';
    const profileTicket = profileComplete ? '' : createSocialProfileTicket(user.id);

    res.clearCookie('habitlearner_social_state');
    return redirectAuthResult(res, decodedState.platform, {
      token,
      profileTicket,
      redirect: user.status === 'deletion_pending' ? '/profile' : decodedState.redirect,
      provider: callbackProvider,
      userId: String(user.id),
      complete: profileComplete ? '1' : '0',
      action: decodedState.action || 'login',
      message: decodedState.action === 'bind' ? '第三方登录已绑定' : '',
      profile: JSON.stringify(buildSocialIdentityPayload(identity, user))
    });
  } catch (err) {
    scheduleRecordLogin(req, null, normalizeProvider(req.query.type) || 'social', false, String(err.message || 'social_failed').slice(0, 80));
    Logger.error('Juhe social callback error', { error: err.message, query: req.query });
    return redirectToFrontendAuth(res, { error: err.message || '快捷登录失败' });
  }
};

// 手机端回跳兑换：scheme 里只带 3 分钟票据，HTTPS 兑换成 token / 补全资料票据
exports.exchangeSocialTicket = async (req, res, next) => {
  try {
    const ticket = String(req.body.ticket || '').trim();
    const decoded = verifyActionTicket(ticket, [SOCIAL_EXCHANGE_TICKET_TYPE]);
    if (!decoded?.userId) {
      return unauthorized(res, '快捷登录凭证无效或已过期，请重新登录');
    }
    const user = await User.findByPk(decoded.userId);
    if (!user || isDeletedUser(user)) {
      return unauthorized(res, '该账户不存在或已注销');
    }
    const profileComplete = Boolean(user.profileCompletedAt && user.privacyPolicyAcceptedAt && user.username);
    if (!profileComplete) {
      return success(res, {
        profileTicket: createSocialProfileTicket(user.id),
        provider: decoded.provider || '',
        action: decoded.action || 'login',
        complete: false
      }, '请补全资料后完成注册');
    }
    return success(res, {
      token: generateToken(user.id, user.tokenVersion),
      user: await buildProfilePayload(user, req),
      provider: decoded.provider || '',
      action: decoded.action || 'login',
      message: decoded.message || '',
      complete: true
    }, decoded.message || '快捷登录成功');
  } catch (err) {
    return next(err);
  }
};

exports.completeSocialProfile = async (req, res, next) => {
  try {
    let targetUserId = req.userId || null;
    if (!targetUserId) {
      const ticket = String(req.body.ticket || '').trim();
      const decodedTicket = verifyActionTicket(ticket, [SOCIAL_PROFILE_TICKET_TYPE]);
      targetUserId = decodedTicket?.userId || null;
    }

    if (!targetUserId) {
      return unauthorized(res, '资料完成凭证无效或已过期，请重新快捷登录');
    }

    const user = await User.findByPk(targetUserId);
    if (!user) {
      return notFound(res, '用户不存在');
    }
    if (isDeletedUser(user)) {
      return unauthorized(res, '该账户已注销');
    }

    const username = normalizeUsername(req.body.username);
    const nickname = String(req.body.nickname || '').trim();
    const email = normalizeEmail(req.body.email);
    const emailVerificationCode = String(req.body.emailVerificationCode || req.body.emailCode || '').trim();
    const acceptedPrivacyPolicy = Boolean(req.body.acceptedPrivacyPolicy);

    if (!username || !/^[a-zA-Z0-9]{6,20}$/.test(username)) {
      return badRequest(res, '用户名必须为 6-20 位字母或数字');
    }

    if (user.usernameLockedAt && username !== String(user.username || '').toLowerCase()) {
      return badRequest(res, '用户名是唯一身份铭牌，注册完成后不可修改');
    }

    if (!acceptedPrivacyPolicy) {
      return badRequest(res, '请先阅读并同意《用户协议》与《隐私政策》');
    }

    const existingByUsername = await findUserByUsername(username, user.id);

    if (existingByUsername) {
      return conflict(res, '该用户名已被使用');
    }

    if (email) {
      if (!emailVerificationCode) {
        return badRequest(res, '绑定邮箱需要先填写邮箱验证码');
      }

      const existingByEmail = await User.findOne({
        where: {
          email,
          id: { [Op.ne]: user.id }
        }
      });

      if (existingByEmail) {
        return conflict(res, '该邮箱已被其他账户使用。如这是你的旧账号，请用邮箱登录旧账号后绑定第三方账号完成合并。');
      }

      const verifyResult = await verifyCode(email, emailVerificationCode, 'email_bind');
      if (!verifyResult.valid) {
        return badRequest(res, verifyResult.message);
      }

      user.email = email;
      user.emailVerifiedAt = new Date();
      user.emailBoundAt = new Date();
    }

    user.username = username;
    user.nickname = nickname || user.nickname || username;
    user.usernameLockedAt = user.usernameLockedAt || new Date();
    user.profileCompletedAt = new Date();
    user.privacyPolicyAcceptedAt = new Date();
    user.status = 'active';
    await user.save();
    const token = generateToken(user.id, user.tokenVersion);

    return success(res, {
      user: await buildProfilePayload(user, req),
      token
    }, '资料已完善');
  } catch (err) {
    return next(err);
  }
};

exports.requestAccountDeletion = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    if (!user) {
      return notFound(res, '用户不存在');
    }
    if (isDeletedUser(user)) {
      return unauthorized(res, '该账户已注销');
    }

    const password = String(req.body.password || '');
    const emailCode = String(req.body.emailCode || req.body.code || '').trim();
    const socialProvider = normalizeProvider(req.body.socialProvider);

    if (password) {
      const ok = await user.comparePassword(password);
      if (!ok) {
        return unauthorized(res, '密码验证失败');
      }

      const scheduledAt = await markAccountDeletionPending(user, req);
      return success(res, {
        user: await buildProfilePayload(user, req),
        deletionScheduledAt: scheduledAt
      }, `账户已进入 ${ACCOUNT_DELETION_GRACE_DAYS} 天注销冷静期`);
    }

    if (emailCode) {
      if (!hasBoundEmail(user)) {
        return badRequest(res, '当前账号未绑定邮箱，无法使用邮箱验证码注销');
      }

      const verifyResult = await verifyCode(user.email, emailCode, 'account_delete');
      if (!verifyResult.valid) {
        return badRequest(res, verifyResult.message);
      }

      const scheduledAt = await markAccountDeletionPending(user, req);
      return success(res, {
        user: await buildProfilePayload(user, req),
        deletionScheduledAt: scheduledAt
      }, `账户已进入 ${ACCOUNT_DELETION_GRACE_DAYS} 天注销冷静期`);
    }

    if (socialProvider) {
      const identity = await UserSocialIdentity.findOne({
        where: { user_id: user.id, provider: socialProvider }
      });
      if (!identity) {
        return badRequest(res, '该第三方账号尚未绑定');
      }

      const state = createSocialState({
        provider: socialProvider,
        redirect: req.body?.redirect || req.query.redirect || '/profile',
        action: 'delete',
        userId: req.userId
      });

      res.cookie('habitlearner_social_state', state, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 10 * 60 * 1000
      });

      const loginData = await fetchJuheLoginTarget(socialProvider, state);
      if (!loginData.url && !loginData.qrcode) {
        throw new Error('聚合登录未返回跳转地址');
      }

      return success(res, { url: loginData.url || null, qrcode: loginData.qrcode || null, provider: socialProvider }, '已生成注销验证链接');
    }

    return badRequest(res, '请先通过密码、邮箱验证码或第三方重登完成注销验证');
  } catch (err) {
    return next(err);
  }
};

exports.cancelAccountDeletion = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.userId);
    if (!user) {
      return notFound(res, '用户不存在');
    }

    if (user.status !== 'deletion_pending') {
      return badRequest(res, '当前账户不在注销冷静期');
    }

    user.status = 'active';
    user.deletionRequestedAt = null;
    user.deletionScheduledAt = null;
    await user.save();

    return success(res, await buildProfilePayload(user, req), '账户注销已撤销');
  } catch (err) {
    return next(err);
  }
};

exports.logout = async (req, res, next) => {
  try {
    // 吊销全部已发 token（token_version+1）
    if (req.user) {
      req.user.tokenVersion = (Number(req.user.tokenVersion) || 0) + 1;
      await req.user.save();
    }
    return success(res, null, '登出成功');
  } catch (err) {
    return next(err);
  }
};


// 原生社交登录（微信/QQ SDK 拉起授权）尚未启用：无企业资质拉不起 SDK，
// 手机端走聚合网页授权 + scheme 回跳兑换票据。这里保留路由引用的三个
// 处理函数做兼容占位，避免 Route.get() 回调为 undefined 导致启动崩溃；
// 正式接 SDK 时在此实现，勿删除。
exports.getNativeSocialConfig = async (req, res) => {
  return success(res, { enabled: false, providers: [] }, '原生社交登录未启用');
};

exports.nativeSocialLogin = async (req, res) => {
  return res.status(501).json({ success: false, error: '原生社交登录未启用', code: 501 });
};

exports.nativeSocialBind = async (req, res) => {
  return res.status(501).json({ success: false, error: '原生社交登录未启用', code: 501 });
};
