const { Op, QueryTypes } = require('sequelize');
const {
  sequelize,
  User,
  UserSocialIdentity,
  Habit,
  HabitCheckIn,
  Plan,
  PomodoroSession,
  QuickCapture,
  ScheduleBlock,
  ReviewEntry,
  WorkspacePage,
  WorkspaceEvent
} = require('../models');
const { success, notFound } = require('../utils/response');
const { getEmailDeliveryStatus } = require('../utils/emailService');
const { PROVINCE_ALIASES, getChinaProvinceFromLocation, normalizeLocationLabel } = require('../utils/ipLocation');

const SOCIAL_PROVIDERS = new Set(['qq', 'wx', 'google', 'github']);
const LOGIN_PROVIDERS = new Set(['password', 'email_code', 'email_register']);
const MAX_PAGE_SIZE = 100;
const isPlaceholderEmail = (email) => /^social\+.+@social\.habitlearner\.cn$/i.test(String(email || '').trim());

const clampInt = (value, min, max, fallback) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.round(parsed), min), max);
};

const startOfLocalDay = (offset = 0) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return date;
};

const daysAgo = (days) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
};

const toPlain = (record) => (typeof record?.toJSON === 'function' ? record.toJSON() : record);

const compactUser = (user) => {
  const data = toPlain(user) || {};
  return {
    id: data.id,
    username: data.username,
    nickname: data.nickname || null,
    displayName: data.nickname || data.username,
    email: isPlaceholderEmail(data.email) ? null : data.email,
    avatar: data.avatar || null,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    emailVerifiedAt: data.emailVerifiedAt || null,
    profileCompletedAt: data.profileCompletedAt || null,
    privacyPolicyAcceptedAt: data.privacyPolicyAcceptedAt || null,
    lastLoginAt: data.lastLoginAt || null,
    lastLoginIp: data.lastLoginIp || null,
    lastLoginLocation: data.lastLoginLocation || null,
    lastLoginProvider: data.lastLoginProvider || null,
    socialIdentities: Array.isArray(data.socialIdentities)
      ? data.socialIdentities.map(compactIdentity)
      : []
  };
};

const compactIdentity = (identity) => {
  const data = toPlain(identity) || {};
  return {
    provider: data.provider,
    socialUid: data.social_uid,
    nickname: data.nickname || null,
    avatar: data.avatar || null,
    gender: data.gender || null,
    location: data.location || null,
    ip: data.ip || null,
    lastLoginAt: data.last_login_at || null
  };
};

const sanitizeRawProfile = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const blocked = /token|secret|key|code|authorization/i;
  return Object.entries(value).reduce((result, [key, item]) => {
    if (!blocked.test(key)) {
      result[key] = item;
    }
    return result;
  }, {});
};

const count = (model, where, options = {}) => model.count({ where, ...options });

const buildDateWhere = (field, from, to) => {
  const range = {};
  if (from) range[Op.gte] = from;
  if (to) range[Op.lt] = to;
  return Object.keys(range).length ? { [field]: range } : {};
};

const countBehaviorActiveUsers = async (since) => {
  const rows = await sequelize.query(`
    SELECT COUNT(DISTINCT user_id) AS total FROM (
      SELECT user_id FROM plans WHERE createdAt >= :since OR updatedAt >= :since
      UNION SELECT user_id FROM habits WHERE createdAt >= :since OR updatedAt >= :since
      UNION SELECT h.user_id FROM habit_checkins hc INNER JOIN habits h ON h.id = hc.habit_id WHERE hc.createdAt >= :since OR hc.updatedAt >= :since
      UNION SELECT user_id FROM schedule_blocks WHERE createdAt >= :since OR updatedAt >= :since
      UNION SELECT user_id FROM pomodoro_sessions WHERE createdAt >= :since OR updatedAt >= :since
      UNION SELECT user_id FROM quick_captures WHERE createdAt >= :since OR updatedAt >= :since
      UNION SELECT user_id FROM review_entries WHERE createdAt >= :since OR updatedAt >= :since
      UNION SELECT user_id FROM workspace_pages WHERE createdAt >= :since OR updatedAt >= :since
    ) activity
  `, {
    replacements: { since },
    type: QueryTypes.SELECT
  });

  return Number(rows?.[0]?.total || 0);
};

const countByLastLoginProvider = async () => {
  const rows = await User.findAll({
    attributes: [
      'lastLoginProvider',
      [sequelize.fn('COUNT', sequelize.col('id')), 'count']
    ],
    group: ['lastLoginProvider'],
    raw: true
  });

  return rows.reduce((result, row) => {
    const key = row.lastLoginProvider || 'unknown';
    result[key] = Number(row.count || 0);
    return result;
  }, {});
};

const countBySocialProvider = async () => {
  const rows = await UserSocialIdentity.findAll({
    attributes: [
      'provider',
      [sequelize.fn('COUNT', sequelize.col('id')), 'count']
    ],
    group: ['provider'],
    raw: true
  });

  return rows.reduce((result, row) => {
    result[row.provider || 'unknown'] = Number(row.count || 0);
    return result;
  }, {});
};

const formatDateKey = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const objectToSeries = (value = {}, labels = {}) => Object.entries(value)
  .map(([key, countValue]) => ({
    key,
    label: labels[key] || key,
    value: Number(countValue || 0)
  }))
  .sort((a, b) => b.value - a.value);

const buildDailySeries = async (days = 30) => {
  const safeDays = clampInt(days, 7, 120, 30);
  const start = startOfLocalDay(-(safeDays - 1));
  const keys = Array.from({ length: safeDays }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return formatDateKey(date);
  });
  const base = keys.reduce((result, key) => {
    result[key] = { date: key, registered: 0, loginActive: 0, behaviorActive: 0 };
    return result;
  }, {});

  const [registeredRows, loginRows, behaviorRows] = await Promise.all([
    sequelize.query(`
      SELECT DATE(createdAt) AS day, COUNT(id) AS total
      FROM users
      WHERE createdAt >= :start
      GROUP BY DATE(createdAt)
    `, { replacements: { start }, type: QueryTypes.SELECT }),
    sequelize.query(`
      SELECT DATE(last_login_at) AS day, COUNT(DISTINCT id) AS total
      FROM users
      WHERE last_login_at >= :start
      GROUP BY DATE(last_login_at)
    `, { replacements: { start }, type: QueryTypes.SELECT }),
    sequelize.query(`
      SELECT day, COUNT(DISTINCT user_id) AS total FROM (
        SELECT user_id, DATE(createdAt) AS day FROM plans WHERE createdAt >= :start
        UNION SELECT user_id, DATE(updatedAt) AS day FROM plans WHERE updatedAt >= :start
        UNION SELECT user_id, DATE(createdAt) AS day FROM habits WHERE createdAt >= :start
        UNION SELECT user_id, DATE(updatedAt) AS day FROM habits WHERE updatedAt >= :start
        UNION SELECT h.user_id, DATE(hc.createdAt) AS day FROM habit_checkins hc INNER JOIN habits h ON h.id = hc.habit_id WHERE hc.createdAt >= :start
        UNION SELECT user_id, DATE(createdAt) AS day FROM schedule_blocks WHERE createdAt >= :start
        UNION SELECT user_id, DATE(updatedAt) AS day FROM schedule_blocks WHERE updatedAt >= :start
        UNION SELECT user_id, DATE(createdAt) AS day FROM pomodoro_sessions WHERE createdAt >= :start
        UNION SELECT user_id, DATE(updatedAt) AS day FROM pomodoro_sessions WHERE updatedAt >= :start
        UNION SELECT user_id, DATE(createdAt) AS day FROM quick_captures WHERE createdAt >= :start
        UNION SELECT user_id, DATE(updatedAt) AS day FROM quick_captures WHERE updatedAt >= :start
        UNION SELECT user_id, DATE(createdAt) AS day FROM review_entries WHERE createdAt >= :start
        UNION SELECT user_id, DATE(updatedAt) AS day FROM review_entries WHERE updatedAt >= :start
        UNION SELECT user_id, DATE(createdAt) AS day FROM workspace_pages WHERE createdAt >= :start
        UNION SELECT user_id, DATE(updatedAt) AS day FROM workspace_pages WHERE updatedAt >= :start
      ) activity
      GROUP BY day
    `, { replacements: { start }, type: QueryTypes.SELECT })
  ]);

  const applyRows = (rows, field) => {
    rows.forEach((row) => {
      const key = String(row.day || '').slice(0, 10);
      if (base[key]) {
        base[key][field] = Number(row.total || 0);
      }
    });
  };

  applyRows(registeredRows, 'registered');
  applyRows(loginRows, 'loginActive');
  applyRows(behaviorRows, 'behaviorActive');
  return keys.map((key) => base[key]);
};

const extractCityLabel = (location) => {
  const label = normalizeLocationLabel(location);
  if (!label) return '';
  const parts = label.split(/[\\/|,，\s]+/).map((part) => part.trim()).filter(Boolean);
  return parts.slice(-1)[0] || label;
};

const buildRegionAnalytics = async () => {
  const users = await User.findAll({
    attributes: ['id', 'username', 'nickname', 'email', 'avatar', 'createdAt', 'lastLoginAt', 'lastLoginIp', 'lastLoginLocation', 'lastLoginProvider'],
    include: [{
      model: UserSocialIdentity,
      as: 'socialIdentities',
      attributes: ['provider', 'nickname', 'location', 'ip', 'last_login_at'],
      required: false
    }],
    order: [['createdAt', 'DESC']]
  });

  const provinceCounts = {};
  const cityCounts = {};
  const unknownUsers = [];
  const recentLocatedUsers = [];

  users.map(toPlain).forEach((user) => {
    const identities = Array.isArray(user.socialIdentities) ? user.socialIdentities : [];
    const candidates = [
      user.lastLoginLocation,
      ...identities.map((identity) => identity.location)
    ].map(normalizeLocationLabel).filter(Boolean);
    const location = candidates[0] || '';
    const province = getChinaProvinceFromLocation(location);
    const city = extractCityLabel(location);

    if (province) {
      provinceCounts[province] = (provinceCounts[province] || 0) + 1;
      if (city && city !== province) {
        cityCounts[city] = (cityCounts[city] || 0) + 1;
      }
      recentLocatedUsers.push({
        id: user.id,
        displayName: user.nickname || user.username,
        provider: user.lastLoginProvider || identities[0]?.provider || 'unknown',
        location,
        ip: user.lastLoginIp || identities.find((identity) => identity.ip)?.ip || '',
        lastLoginAt: user.lastLoginAt || identities[0]?.last_login_at || null
      });
    } else {
      unknownUsers.push(user.id);
    }
  });

  const maxValue = Math.max(...Object.values(provinceCounts), 0);
  const provinces = PROVINCE_ALIASES.map(([name]) => ({
    name,
    value: provinceCounts[name] || 0,
    intensity: maxValue ? Number(((provinceCounts[name] || 0) / maxValue).toFixed(4)) : 0
  }));

  const topRegions = provinces
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);

  const topCities = Object.entries(cityCounts)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);

  return {
    provinces,
    topRegions,
    topCities,
    locatedUsers: users.length - unknownUsers.length,
    unknownUsers: unknownUsers.length,
    recentLocatedUsers: recentLocatedUsers
      .sort((a, b) => new Date(b.lastLoginAt || 0).getTime() - new Date(a.lastLoginAt || 0).getTime())
      .slice(0, 8)
  };
};

const buildConversionFunnel = async () => {
  const mauStart = daysAgo(30);
  const [
    totalUsers,
    emailVerified,
    profileCompleted,
    socialLinked,
    loginMau,
    behaviorMau
  ] = await Promise.all([
    User.count(),
    User.count({ where: { emailVerifiedAt: { [Op.ne]: null } } }),
    User.count({ where: { profileCompletedAt: { [Op.ne]: null }, privacyPolicyAcceptedAt: { [Op.ne]: null } } }),
    UserSocialIdentity.count({ distinct: true, col: 'user_id' }),
    User.count({ where: { lastLoginAt: { [Op.gte]: mauStart } } }),
    countBehaviorActiveUsers(mauStart)
  ]);

  const rate = (value) => (totalUsers ? Number(((value / totalUsers) * 100).toFixed(1)) : 0);
  return [
    { key: 'total', label: '注册账户', value: totalUsers, rate: 100 },
    { key: 'profile', label: '完成资料', value: profileCompleted, rate: rate(profileCompleted) },
    { key: 'email', label: '邮箱验证', value: emailVerified, rate: rate(emailVerified) },
    { key: 'social', label: '绑定社交', value: socialLinked, rate: rate(socialLinked) },
    { key: 'loginMau', label: '30 天登录', value: loginMau, rate: rate(loginMau) },
    { key: 'behaviorMau', label: '30 天行为', value: behaviorMau, rate: rate(behaviorMau) }
  ];
};

const buildProductHealth = async (days = 30) => {
  const since = startOfLocalDay(-(clampInt(days, 7, 120, 30) - 1));
  const events = await WorkspaceEvent.findAll({
    where: { createdAt: { [Op.gte]: since } },
    attributes: ['event_type', 'action'],
    limit: 5000,
    order: [['createdAt', 'DESC']]
  });
  const countEvents = (patterns) => events.filter((event) => {
    const type = String(event.event_type || '');
    const action = String(event.action || '');
    return patterns.some((pattern) => pattern.test(type) || pattern.test(action));
  }).length;

  const dailyStartViews = countEvents([/dashboard_daily_start_view$/, /daily_start_view$/]);
  const nextStepClicks = countEvents([/dashboard_next_step_click$/, /next_step_click$/]);
  const focusStarts = countEvents([/pomodoro.*create/, /start_focus_session/, /focus_start/]);
  const scheduleCompletions = countEvents([/complete_today_schedule_block/, /status_completed/]);
  const reviewSaves = countEvents([/review\.(create|update)/]);
  const aiConfirmations = countEvents([/assistant\.action/]);
  const items = [
    { key: 'dailyStartViews', label: '日启动查看', value: dailyStartViews },
    { key: 'nextStepClicks', label: '下一步点击', value: nextStepClicks },
    { key: 'focusStarts', label: '专注开始', value: focusStarts },
    { key: 'scheduleCompletions', label: '任务完成', value: scheduleCompletions },
    { key: 'reviewSaves', label: '复盘保存', value: reviewSaves },
    { key: 'aiConfirmations', label: 'AI 确认执行', value: aiConfirmations }
  ];
  const max = Math.max(1, ...items.map((item) => item.value));

  return {
    activationRate: dailyStartViews ? Math.round((Math.max(nextStepClicks, focusStarts, scheduleCompletions) / dailyStartViews) * 100) : 0,
    closeLoopRate: dailyStartViews ? Math.round((reviewSaves / dailyStartViews) * 100) : 0,
    items: items.map((item) => ({ ...item, rate: Math.round((item.value / max) * 100) }))
  };
};

const buildUserWhere = (query = {}) => {
  const where = {};
  const and = [];
  const q = String(query.q || '').trim();

  if (q) {
    and.push({ [Op.or]: [
      { username: { [Op.like]: `%${q}%` } },
      { nickname: { [Op.like]: `%${q}%` } },
      { email: { [Op.like]: `%${q}%` } }
    ] });
  }

  if (query.profileStatus === 'complete') {
    where.profileCompletedAt = { [Op.ne]: null };
    where.privacyPolicyAcceptedAt = { [Op.ne]: null };
  }

  if (query.profileStatus === 'incomplete') {
    and.push({ [Op.or]: [
      { profileCompletedAt: null },
      { privacyPolicyAcceptedAt: null }
    ] });
  }

  if (query.activeWithin && query.activeWithin !== 'all') {
    const days = clampInt(String(query.activeWithin).replace(/\D/g, ''), 1, 3650, 30);
    where.lastLoginAt = { [Op.gte]: daysAgo(days) };
  }

  const createdFrom = query.createdFrom ? new Date(query.createdFrom) : null;
  const createdTo = query.createdTo ? new Date(query.createdTo) : null;
  if (createdTo && !Number.isNaN(createdTo.getTime())) {
    createdTo.setDate(createdTo.getDate() + 1);
  }
  Object.assign(where, buildDateWhere(
    'createdAt',
    createdFrom && !Number.isNaN(createdFrom.getTime()) ? createdFrom : null,
    createdTo && !Number.isNaN(createdTo.getTime()) ? createdTo : null
  ));

  const provider = String(query.provider || '').trim();
  if (LOGIN_PROVIDERS.has(provider)) {
    where.lastLoginProvider = provider;
  }

  if (and.length) {
    where[Op.and] = and;
  }

  return where;
};

const buildSocialInclude = (provider) => ({
  model: UserSocialIdentity,
  as: 'socialIdentities',
  attributes: ['provider', 'social_uid', 'nickname', 'avatar', 'gender', 'location', 'ip', 'last_login_at'],
  required: SOCIAL_PROVIDERS.has(provider),
  ...(SOCIAL_PROVIDERS.has(provider) ? { where: { provider } } : {})
});

const countUserBehavior = async (userId) => {
  const [
    plans,
    habits,
    habitCheckIns,
    scheduleBlocks,
    pomodoroSessions,
    quickCaptures,
    reviewEntries,
    workspacePages
  ] = await Promise.all([
    count(Plan, { user_id: userId }),
    count(Habit, { user_id: userId }),
    HabitCheckIn.count({ include: [{ model: Habit, as: 'habit', attributes: [], where: { user_id: userId } }] }),
    count(ScheduleBlock, { user_id: userId }),
    count(PomodoroSession, { user_id: userId }),
    count(QuickCapture, { user_id: userId }),
    count(ReviewEntry, { user_id: userId }),
    count(WorkspacePage, { user_id: userId })
  ]);

  return {
    plans,
    habits,
    habitCheckIns,
    scheduleBlocks,
    pomodoroSessions,
    quickCaptures,
    reviewEntries,
    workspacePages
  };
};

const fetchRecentActivity = async (userId) => {
  const recent = await Promise.all([
    Plan.findAll({ where: { user_id: userId }, attributes: ['id', 'title', 'updatedAt', 'createdAt'], order: [['updatedAt', 'DESC']], limit: 5 }),
    ScheduleBlock.findAll({ where: { user_id: userId }, attributes: ['id', 'title', 'status', 'updatedAt', 'createdAt'], order: [['updatedAt', 'DESC']], limit: 5 }),
    PomodoroSession.findAll({ where: { user_id: userId }, attributes: ['id', 'title', 'status', 'updatedAt', 'createdAt'], order: [['updatedAt', 'DESC']], limit: 5 }),
    QuickCapture.findAll({ where: { user_id: userId }, attributes: ['id', 'type', 'content', 'status', 'updatedAt', 'createdAt'], order: [['updatedAt', 'DESC']], limit: 5 }),
    ReviewEntry.findAll({ where: { user_id: userId }, attributes: ['id', 'type', 'review_date', 'updatedAt', 'createdAt'], order: [['updatedAt', 'DESC']], limit: 5 })
  ]);

  const [plans, schedules, pomodoros, captures, reviews] = recent.map((items) => items.map(toPlain));
  return [
    ...plans.map((item) => ({ type: 'plan', label: '计划', title: item.title, at: item.updatedAt || item.createdAt })),
    ...schedules.map((item) => ({ type: 'schedule', label: '日程', title: item.title, status: item.status, at: item.updatedAt || item.createdAt })),
    ...pomodoros.map((item) => ({ type: 'focus', label: '专注', title: item.title || '专注会话', status: item.status, at: item.updatedAt || item.createdAt })),
    ...captures.map((item) => ({ type: 'capture', label: '收集', title: String(item.content || '').slice(0, 80), status: item.status, at: item.updatedAt || item.createdAt })),
    ...reviews.map((item) => ({ type: 'review', label: '复盘', title: `${item.type === 'weekly' ? '周复盘' : '日复盘'} ${item.review_date || ''}`.trim(), at: item.updatedAt || item.createdAt }))
  ]
    .filter((item) => item.at)
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 12);
};

exports.getUsersOverview = async (_req, res, next) => {
  try {
    const todayStart = startOfLocalDay();
    const yesterdayStart = startOfLocalDay(-1);
    const tomorrowStart = startOfLocalDay(1);
    const dauStart = daysAgo(1);
    const mauStart = daysAgo(30);

    const [
      totalUsers,
      todayNewUsers,
      yesterdayNewUsers,
      loginDau,
      loginMau,
      behaviorDau,
      behaviorMau,
      completedProfiles,
      providerBreakdown,
      loginProviderBreakdown
    ] = await Promise.all([
      User.count(),
      User.count({ where: { createdAt: { [Op.gte]: todayStart, [Op.lt]: tomorrowStart } } }),
      User.count({ where: { createdAt: { [Op.gte]: yesterdayStart, [Op.lt]: todayStart } } }),
      User.count({ where: { lastLoginAt: { [Op.gte]: dauStart } } }),
      User.count({ where: { lastLoginAt: { [Op.gte]: mauStart } } }),
      countBehaviorActiveUsers(dauStart),
      countBehaviorActiveUsers(mauStart),
      User.count({ where: { profileCompletedAt: { [Op.ne]: null }, privacyPolicyAcceptedAt: { [Op.ne]: null } } }),
      countBySocialProvider(),
      countByLastLoginProvider()
    ]);

    return success(res, {
      totalUsers,
      todayNewUsers,
      yesterdayNewUsers,
      loginDau,
      loginMau,
      behaviorDau,
      behaviorMau,
      completedProfiles,
      incompleteProfiles: Math.max(totalUsers - completedProfiles, 0),
      providerBreakdown,
      loginProviderBreakdown,
      emailDelivery: getEmailDeliveryStatus()
    }, '用户运营概览已加载');
  } catch (error) {
    return next(error);
  }
};

exports.getUsersAnalytics = async (req, res, next) => {
  try {
    const days = clampInt(req.query.days, 7, 120, 30);
    const [
      dailySeries,
      regionAnalytics,
      conversionFunnel,
      productHealth,
      providerBreakdown,
      loginProviderBreakdown
    ] = await Promise.all([
      buildDailySeries(days),
      buildRegionAnalytics(),
      buildConversionFunnel(),
      buildProductHealth(days),
      countBySocialProvider(),
      countByLastLoginProvider()
    ]);

    const providerLabels = {
      wx: '微信',
      qq: 'QQ',
      google: 'Google',
      github: 'GitHub',
      password: '密码登录',
      email_code: '验证码登录',
      email_register: '邮箱注册',
      unknown: '未知'
    };

    return success(res, {
      days,
      dailySeries,
      conversionFunnel,
      productHealth,
      regionAnalytics,
      providerSeries: objectToSeries(providerBreakdown, providerLabels),
      loginProviderSeries: objectToSeries(loginProviderBreakdown, providerLabels),
      ipLocation: {
        enabled: process.env.IP_GEOLOCATION_ENABLED !== 'false',
        provider: process.env.IP_GEOLOCATION_API_URL ? 'custom' : 'ip-api',
        note: 'IP 地区为运营分析推断结果，可能存在运营商出口、代理或 VPN 带来的误差。'
      }
    }, '用户分析数据已加载');
  } catch (error) {
    return next(error);
  }
};

exports.listUsers = async (req, res, next) => {
  try {
    const page = clampInt(req.query.page, 1, 100000, 1);
    const pageSize = clampInt(req.query.pageSize, 1, MAX_PAGE_SIZE, 20);
    const provider = String(req.query.provider || '').trim();
    const where = buildUserWhere(req.query);

    const result = await User.findAndCountAll({
      where,
      attributes: [
        'id', 'username', 'nickname', 'email', 'avatar', 'createdAt', 'updatedAt',
        'emailVerifiedAt', 'profileCompletedAt', 'privacyPolicyAcceptedAt',
        'lastLoginAt', 'lastLoginIp', 'lastLoginLocation', 'lastLoginProvider'
      ],
      include: [buildSocialInclude(provider)],
      distinct: true,
      order: [['createdAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize
    });

    return success(res, {
      items: result.rows.map(compactUser),
      pagination: {
        page,
        pageSize,
        total: result.count,
        totalPages: Math.ceil(result.count / pageSize)
      }
    }, '用户列表已加载');
  } catch (error) {
    return next(error);
  }
};

exports.getUserDetail = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id, {
      attributes: [
        'id', 'username', 'nickname', 'email', 'avatar', 'createdAt', 'updatedAt',
        'emailVerifiedAt', 'profileCompletedAt', 'privacyPolicyAcceptedAt',
        'lastLoginAt', 'lastLoginIp', 'lastLoginLocation', 'lastLoginProvider'
      ],
      include: [{
        model: UserSocialIdentity,
        as: 'socialIdentities',
        attributes: ['provider', 'social_uid', 'nickname', 'avatar', 'gender', 'location', 'ip', 'raw_profile', 'last_login_at', 'createdAt', 'updatedAt']
      }]
    });

    if (!user) {
      return notFound(res, '用户不存在');
    }

    const data = toPlain(user);
    const socialIdentities = (data.socialIdentities || []).map((identity) => ({
      ...compactIdentity(identity),
      rawProfile: sanitizeRawProfile(identity.raw_profile || {})
    }));

    const [behaviorCounts, recentActivity] = await Promise.all([
      countUserBehavior(user.id),
      fetchRecentActivity(user.id)
    ]);

    return success(res, {
      user: {
        ...compactUser({ ...data, socialIdentities }),
        socialIdentities
      },
      behaviorCounts,
      recentActivity
    }, '用户详情已加载');
  } catch (error) {
    return next(error);
  }
};
