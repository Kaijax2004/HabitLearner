const { Op } = require('sequelize');
const {
  NotificationSettings,
  PrivacySettings,
  User,
  Habit,
  HabitCheckIn,
  HabitComment,
  Plan,
  PlanBlock,
  QuickCapture,
  ReviewEntry,
  PomodoroSession,
  ScheduleBlock,
  ReviewCard,
  WorkspacePage,
  WorkspaceBlock
} = require('../models');
const { success } = require('../utils/response');
const { getEmailDeliveryStatus, sendAdminBroadcastEmail: dispatchAdminBroadcastEmail } = require('../utils/emailService');
const { normalizeEmail } = require('../utils/admin');

const getDateRangeStart = (dateRange) => {
  if (dateRange === '30days') return new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  if (dateRange === '90days') return new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  if (dateRange === '1year') return new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
  return null;
};

const toPlain = (records = []) => records.map((record) => (
  typeof record?.toJSON === 'function' ? record.toJSON() : record
));

const toCsvCell = (value) => {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return `"${String(text).replace(/"/g, '""')}"`;
};

const buildExportCsv = (payload) => {
  const lines = [
    '模块,字段,值',
    `导出信息,导出时间,${payload.exportInfo.exportedAt}`,
    `导出信息,格式,${payload.exportInfo.format}`,
    `导出信息,时间范围,${payload.exportInfo.dateRange}`
  ];

  if (payload.user) {
    lines.push(`账户,用户名,${payload.user.username || payload.user.name || ''}`);
    lines.push(`账户,邮箱,${payload.user.email || ''}`);
    lines.push(`账户,注册时间,${payload.user.createdAt || ''}`);
  }

  if (Array.isArray(payload.habits)) {
    lines.push('');
    lines.push('习惯名称,分类,目标次数,连击,创建时间');
    payload.habits.forEach((habit) => {
      lines.push([
        toCsvCell(habit.name),
        toCsvCell(habit.category),
        habit.target || 1,
        habit.streak || 0,
        toCsvCell(habit.createdAt)
      ].join(','));
    });
  }

  if (Array.isArray(payload.plans)) {
    lines.push('');
    lines.push('计划标题,类型,状态,优先级,截止日期');
    payload.plans.forEach((plan) => {
      lines.push([
        toCsvCell(plan.title),
        toCsvCell(plan.custom_type_name || plan.type),
        toCsvCell(plan.status),
        toCsvCell(plan.priority),
        toCsvCell(plan.due_date)
      ].join(','));
    });
  }

  const csvSection = (title, headers, rows) => {
    if (!Array.isArray(rows)) return;
    lines.push('');
    lines.push(title);
    lines.push(headers.join(','));
    rows.forEach((row) => lines.push(row.map(toCsvCell).join(',')));
  };
  csvSection('收集箱', ['类型', '状态', '内容', '创建时间'],
    payload.captures?.map((c) => [c.type, c.status, c.content, c.createdAt]));
  csvSection('复盘', ['日期', '类型', '完成', '卡点', '下一步', '心情'],
    payload.reviews?.map((r) => [r.review_date, r.type, r.completed, r.blocked, r.next_step, r.mood]));
  csvSection('专注', ['标题', '状态', '开始时间', '专注秒数', '完成番茄'],
    payload.pomodoroSessions?.map((p) => [p.title, p.status, p.started_at, p.total_focus_seconds, p.completed_pomodoros]));
  csvSection('日程块', ['日期', '开始时间', '时长分钟', '标题', '状态'],
    payload.scheduleBlocks?.map((b) => [b.scheduled_date, b.start_time, b.duration_minutes, b.title, b.status]));
  csvSection('复习卡', ['标题', '问题', '答案', '下次复习', '复习次数', '答对次数'],
    payload.reviewCards?.map((c) => [c.title, c.question, c.answer, c.next_review_date, c.review_count, c.correct_count]));

  if (payload.statistics) {
    lines.push('');
    lines.push('统计项,值');
    Object.entries(payload.statistics).forEach(([key, value]) => {
      lines.push(`${key},${typeof value === 'object' ? toCsvCell(value) : value}`);
    });
  }

  return `\ufeff${lines.join('\n')}`;
};

const DEFAULT_SOUND_EVENTS = {
  notification: 'atelier_chime',
  dismiss: 'soft_tap',
  complete: 'warm_resolve',
  focus_start: 'deep_start',
  error: 'low_notice',
  focus_end: 'clear_finish',
  snooze: 'quiet_snooze'
};

const clampInt = (value, min, max, fallback) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.round(parsed), min), max);
};

const normalizeSoundEvents = (events = {}) => {
  const source = events && typeof events === 'object' && !Array.isArray(events) ? events : {};
  return Object.keys(DEFAULT_SOUND_EVENTS).reduce((result, key) => {
    const value = typeof source[key] === 'string' && source[key].trim()
      ? source[key].trim().slice(0, 80)
      : DEFAULT_SOUND_EVENTS[key];
    result[key] = value;
    return result;
  }, {});
};

const normalizeNotificationPayload = (body = {}) => ({
  pushNotifications: body.pushNotifications !== undefined ? Boolean(body.pushNotifications) : undefined,
  emailNotifications: body.emailNotifications !== undefined ? Boolean(body.emailNotifications) : undefined,
  habitsReminder: body.habitsReminder !== undefined
    ? Boolean(body.habitsReminder)
    : (body.habitReminders !== undefined ? Boolean(body.habitReminders) : undefined),
  plansReminder: body.plansReminder !== undefined
    ? Boolean(body.plansReminder)
    : (body.planReminders !== undefined ? Boolean(body.planReminders) : undefined),
  learningReminders: body.learningReminders !== undefined ? Boolean(body.learningReminders) : undefined,
  weeklyReports: body.weeklyReports !== undefined ? Boolean(body.weeklyReports) : undefined,
  quietHours: body.quietHours !== undefined ? Boolean(body.quietHours) : undefined,
  quietStartTime: typeof body.quietStartTime === 'string' ? body.quietStartTime.slice(0, 5) : undefined,
  quietEndTime: typeof body.quietEndTime === 'string' ? body.quietEndTime.slice(0, 5) : undefined,
  reminderTime: typeof body.reminderTime === 'string' ? body.reminderTime.slice(0, 10) : undefined,
  reminderDays: Array.isArray(body.reminderDays) ? body.reminderDays : undefined,
  soundEnabled: body.soundEnabled !== undefined ? Boolean(body.soundEnabled) : undefined,
  soundVolume: body.soundVolume !== undefined ? clampInt(body.soundVolume, 0, 100, 36) : undefined,
  soundTheme: typeof body.soundTheme === 'string' ? body.soundTheme.trim().slice(0, 40) || 'atelier' : undefined,
  soundEvents: body.soundEvents !== undefined ? normalizeSoundEvents(body.soundEvents) : undefined,
  eveningReviewEnabled: body.eveningReviewEnabled !== undefined ? Boolean(body.eveningReviewEnabled) : undefined,
  eveningReviewTime: typeof body.eveningReviewTime === 'string' && /^\d{2}:\d{2}$/.test(body.eveningReviewTime) ? body.eveningReviewTime : undefined
});

const compactUndefined = (payload) => Object.fromEntries(
  Object.entries(payload).filter(([, value]) => value !== undefined)
);

const getBroadcastRecipients = async () => {
  const users = await User.findAll({
    attributes: ['id', 'username', 'email', 'createdAt'],
    order: [['createdAt', 'DESC']]
  });

  return users
    .map((user) => (typeof user.toJSON === 'function' ? user.toJSON() : user))
    .filter((user) => normalizeEmail(user.email));
};

// 获取通知设置
exports.getNotificationSettings = async (req, res, next) => {
  try {
    let settings = await NotificationSettings.findOne({
      where: { user_id: req.userId }
    });

    if (!settings) {
      settings = await NotificationSettings.create({
        user_id: req.userId
      });
    }

    res.json({
      success: true,
      data: settings
    });
  } catch (error) {
    next(error);
  }
};

// 更新通知设置
exports.updateNotificationSettings = async (req, res, next) => {
  try {
    const payload = compactUndefined(normalizeNotificationPayload(req.body));
    let settings = await NotificationSettings.findOne({
      where: { user_id: req.userId }
    });

    if (!settings) {
      settings = await NotificationSettings.create({
        user_id: req.userId,
        ...payload
      });
    } else {
      await settings.update(payload);
    }

    res.json({
      success: true,
      data: settings
    });
  } catch (error) {
    next(error);
  }
};

// 获取隐私设置
exports.getPrivacySettings = async (req, res, next) => {
  try {
    let settings = await PrivacySettings.findOne({
      where: { user_id: req.userId }
    });

    if (!settings) {
      settings = await PrivacySettings.create({
        user_id: req.userId
      });
    }

    res.json({
      success: true,
      data: settings
    });
  } catch (error) {
    next(error);
  }
};

// 更新隐私设置：字段白名单，id/user_id 等一律忽略，值统一布尔化
const PRIVACY_FIELDS = ['dataCollection', 'analytics', 'crashReports', 'publicProfile'];
exports.updatePrivacySettings = async (req, res, next) => {
  try {
    const payload = {};
    for (const field of PRIVACY_FIELDS) {
      if (req.body?.[field] !== undefined) payload[field] = Boolean(req.body[field]);
    }

    let settings = await PrivacySettings.findOne({
      where: { user_id: req.userId }
    });

    if (!settings) {
      settings = await PrivacySettings.create({
        user_id: req.userId,
        ...payload
      });
    } else if (Object.keys(payload).length) {
      await settings.update(payload);
    }

    res.json({
      success: true,
      data: settings
    });
  } catch (error) {
    next(error);
  }
};

// 导出用户数据
exports.exportData = async (req, res, next) => {
  try {
    const {
      format = 'json',
      dateRange = 'all',
      includeHabits = true,
      includePlans = true,
      includeStatistics = true,
      includeCaptures = true,
      includeReviews = true,
      includePomodoro = true,
      includeScheduleBlocks = true,
      includeReviewCards = true,
      includeRecords = true
    } = req.body;

    const startDate = getDateRangeStart(dateRange);
    const exportInfo = {
      format,
      dateRange,
      exportedAt: new Date().toISOString(),
      version: '1.4.0'
    };

    const payload = {
      exportInfo
    };

    const user = await User.findByPk(req.userId, {
      attributes: ['id', 'username', 'email', 'avatar', 'createdAt']
    });

    if (user) {
      payload.user = user.toJSON();
    }

    if (includeHabits) {
      const habits = await Habit.findAll({
        where: { user_id: req.userId },
        include: [
          { model: HabitCheckIn, as: 'checkIns' },
          { model: HabitComment, as: 'dailyComments' }
        ],
        order: [['createdAt', 'DESC']]
      });

      payload.habits = toPlain(habits).map((habit) => {
        if (!startDate) return habit;

        return {
          ...habit,
          checkIns: Array.isArray(habit.checkIns)
            ? habit.checkIns.filter((checkIn) => new Date(checkIn.date || checkIn.createdAt) >= startDate)
            : [],
          dailyComments: Array.isArray(habit.dailyComments)
            ? habit.dailyComments.filter((comment) => new Date(comment.date || comment.createdAt) >= startDate)
            : []
        };
      }).filter((habit) => {
        if (!startDate) return true;

        return new Date(habit.createdAt) >= startDate ||
          habit.checkIns.length > 0 ||
          habit.dailyComments.length > 0;
      });
    }

    if (includePlans) {
      const plans = await Plan.findAll({
        where: { user_id: req.userId },
        include: [{ model: PlanBlock, as: 'blocks' }],
        order: [['updatedAt', 'DESC']]
      });

      payload.plans = toPlain(plans).filter((plan) => (
        !startDate ||
        new Date(plan.createdAt) >= startDate ||
        new Date(plan.updatedAt) >= startDate ||
        (Array.isArray(plan.blocks) && plan.blocks.some((block) => new Date(block.updatedAt || block.createdAt) >= startDate))
      ));
    }

    // 导出补全：收集 / 复盘 / 专注 / 日程 / 复习卡（按 dateRange 过滤）
    const sinceWhere = (field) => (startDate ? { [field]: { [Op.gte]: startDate } } : {});
    const sinceDay = startDate ? startDate.toISOString().slice(0, 10) : null;

    if (includeCaptures) {
      payload.captures = toPlain(await QuickCapture.findAll({
        where: { user_id: req.userId, ...sinceWhere('createdAt') },
        order: [['createdAt', 'DESC']]
      }));
    }
    if (includeReviews) {
      payload.reviews = toPlain(await ReviewEntry.findAll({
        where: { user_id: req.userId, ...(sinceDay ? { review_date: { [Op.gte]: sinceDay } } : {}) },
        order: [['review_date', 'DESC']]
      }));
    }
    if (includePomodoro) {
      payload.pomodoroSessions = toPlain(await PomodoroSession.findAll({
        where: { user_id: req.userId, ...sinceWhere('started_at') },
        order: [['started_at', 'DESC']]
      }));
    }
    if (includeScheduleBlocks) {
      payload.scheduleBlocks = toPlain(await ScheduleBlock.findAll({
        where: { user_id: req.userId, ...(sinceDay ? { scheduled_date: { [Op.gte]: sinceDay } } : {}) },
        order: [['scheduled_date', 'DESC'], ['start_time', 'ASC']]
      }));
    }
    if (includeReviewCards) {
      payload.reviewCards = toPlain(await ReviewCard.findAll({
        where: { user_id: req.userId, ...sinceWhere('createdAt') },
        order: [['next_review_date', 'ASC']]
      }));
    }

    if (includeRecords) {
      // 记录（计划/笔记/备忘）含正文块；版本历史不导出（避免体积膨胀）
      const pages = await WorkspacePage.findAll({
        where: { user_id: req.userId, status: 'active', ...sinceWhere('createdAt') },
        order: [['updatedAt', 'DESC']]
      });
      const blocks = pages.length ? await WorkspaceBlock.findAll({
        where: { page_id: { [Op.in]: pages.map((page) => page.id) } },
        order: [['position', 'ASC'], ['id', 'ASC']]
      }) : [];
      const byPage = new Map();
      blocks.forEach((b) => { if (!byPage.has(b.page_id)) byPage.set(b.page_id, []); byPage.get(b.page_id).push(b.toJSON()); });
      payload.records = pages.map((page) => {
        const json = page.toJSON();
        const { _history, ...safeProps } = json.properties || {};
        return { ...json, properties: safeProps, blocks: byPage.get(page.id) || [] };
      });
    }

    if (includeStatistics) {
      const habits = payload.habits || [];
      const plans = payload.plans || [];

      payload.statistics = {
        totalHabits: habits.length,
        totalHabitCheckIns: habits.reduce((sum, habit) => sum + ((habit.checkIns || []).length), 0),
        totalPlans: plans.length,
        completedPlans: plans.filter((plan) => plan.status === 'completed').length,
        totalCaptures: payload.captures?.length || 0,
        totalReviews: payload.reviews?.length || 0,
        totalPomodoroSessions: payload.pomodoroSessions?.length || 0,
        totalFocusSeconds: (payload.pomodoroSessions || []).reduce((sum, p) => sum + Number(p.total_focus_seconds || 0), 0),
        totalScheduleBlocks: payload.scheduleBlocks?.length || 0,
        completedScheduleBlocks: (payload.scheduleBlocks || []).filter((b) => b.status === 'completed').length,
        totalReviewCards: payload.reviewCards?.length || 0
      };
    }

    const content = format === 'csv'
      ? buildExportCsv(payload)
      : JSON.stringify(payload, null, 2);
    const filename = `habitlearner-export-${new Date().toISOString().slice(0, 10)}.${format}`;
    const mimeType = format === 'csv'
      ? 'text/csv;charset=utf-8'
      : 'application/json;charset=utf-8';

    return success(res, {
      filename,
      mimeType,
      content,
      exportInfo,
      summary: {
        habits: payload.habits?.length || 0,
        plans: payload.plans?.length || 0,
        captures: payload.captures?.length || 0,
        reviews: payload.reviews?.length || 0,
        pomodoroSessions: payload.pomodoroSessions?.length || 0,
        scheduleBlocks: payload.scheduleBlocks?.length || 0,
        reviewCards: payload.reviewCards?.length || 0,
        records: payload.records?.length || 0
      }
    }, '导出数据已生成');
  } catch (error) {
    next(error);
  }
};

exports.getAdminEmailAudience = async (req, res, next) => {
  try {
    const recipients = await getBroadcastRecipients();
    const emailStatus = getEmailDeliveryStatus();

    return success(res, {
      totalUsers: recipients.length,
      sampleRecipients: recipients.slice(0, 5).map((user) => ({
        id: user.id,
        username: user.username,
        email: user.email
      })),
      delivery: emailStatus,
      sender: {
        fromEmail: process.env.RESEND_FROM_EMAIL || 'GF@habitlearner.cn',
        fromName: process.env.RESEND_FROM_NAME || 'HabitLearner'
      }
    });
  } catch (error) {
    next(error);
  }
};

exports.sendAdminBroadcastEmail = async (req, res, next) => {
  try {
    const {
      category = 'custom',
      subject,
      summary = '',
      content,
      replyTo = '',
      attachments = [],
      inlineImages = []
    } = req.body;

    if (!subject || !content) {
      return res.status(400).json({
        success: false,
        error: 'subject 和 content 不能为空',
        code: 400
      });
    }

    const recipients = await getBroadcastRecipients();
    if (!recipients.length) {
      return res.status(400).json({
        success: false,
        error: '当前没有可发送的用户邮箱',
        code: 400
      });
    }

    const result = await dispatchAdminBroadcastEmail({
      recipients: recipients.map((user) => user.email),
      category,
      subject,
      summary,
      content,
      replyTo,
      attachments,
      inlineImages
    });

    return success(res, {
      recipientCount: recipients.length,
      attachmentCount: attachments.length,
      inlineImageCount: inlineImages.length,
      delivery: result.delivery,
      providerResponse: result.providerResponse || null
    }, result.delivery.message);
  } catch (error) {
    next(error);
  }
};

