const { Habit, HabitCheckIn, HabitComment, WorkspaceState, InterventionEvent } = require('../models');
const { currentStreakOfHabit } = require('../utils/statsCore');
const { Op } = require('sequelize');
const { invalidateUserCache } = require('../utils/cache');
const { dayKey, todayKey, timeKey, addDays, isValidDayKey } = require('../utils/time');
// 业务日期统一 Asia/Shanghai（utils/time），不再用服务器本地时区

const normalizeReminderTimes = (source = {}) => {
  let candidateTimes = [];

  if (Array.isArray(source.reminderTimes)) {
    candidateTimes = source.reminderTimes;
  } else if (typeof source.reminderTimes === 'string' && source.reminderTimes.trim()) {
    try {
      const parsed = JSON.parse(source.reminderTimes);
      candidateTimes = Array.isArray(parsed) ? parsed : [source.reminderTimes];
    } catch (error) {
      candidateTimes = source.reminderTimes.split(',');
    }
  } else if (typeof source.reminderTime === 'string' && source.reminderTime.trim()) {
    candidateTimes = [source.reminderTime];
  }

  return [...new Set(candidateTimes
    .map((time) => (typeof time === 'string' ? time.trim() : ''))
    .filter((time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time))
  )].sort().slice(0, 5); // 多提醒最多 5 个，双端一致
};

const mapCheckInRecord = (checkIn) => ({
  date: String(checkIn.date || '').slice(0, 10),
  count: checkIn.count,
  time: checkIn.time,
  comment: checkIn.comment_title || checkIn.comment_content ? {
    title: checkIn.comment_title,
    content: checkIn.comment_content
  } : undefined
});

const mapCommentRecord = (comment) => ({
  date: String(comment.date || '').slice(0, 10),
  title: comment.title,
  content: comment.content
});

// 习惯图标双端同步字段 habits.icon：内置图标存 emoji 字符，自定义上传存图片 URL
// （对象存储绝对 URL 或 /uploads/icons/... 相对路径，客户端按 API 域名解析）。拒绝 data: 内嵌图。
const normalizeHabitIcon = (value) => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const icon = String(value).trim().slice(0, 500);
  if (!icon || /^data:/i.test(icon)) return null;
  return icon;
};

const normalizeFrequency = (value) => (value === 'weekly' ? 'weekly' : 'daily');
const normalizeTarget = (value) => {
  const target = Math.round(Number(value));
  return Number.isFinite(target) && target >= 1 ? Math.min(target, 999) : 1;
};
const normalizeShortText = (value, limit) => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return String(value).trim().slice(0, limit) || null;
};
// 本周（周一至周日，Asia/Shanghai 业务日）完成数
const weekRangeKeys = () => {
  const today = todayKey();
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const weekStart = addDays(today, dow === 0 ? -6 : 1 - dow);
  return { weekStart, weekEnd: addDays(weekStart, 6) };
};

const serializeHabit = (habit, extra = {}) => {
  const reminderTimes = normalizeReminderTimes(habit);

  return {
    id: habit.id,
    name: habit.name,
    description: habit.description,
    icon: habit.icon,
    color: habit.color,
    enableComments: habit.enableComments,
    reminderEnabled: habit.reminderEnabled,
    reminderTime: reminderTimes[0] || habit.reminderTime || null,
    reminderTimes,
    frequency: habit.frequency,
    target: habit.target,
    streak: currentStreakOfHabit(habit), // 统一口径：断连后归零（statsCore）
    lastCompleted: habit.lastCompleted,
    todayCount: extra.todayCount ?? 0,
    // 周期口径：daily 按今日 target，weekly 按本周（周一至周日）target
    ...(() => {
      const { weekStart, weekEnd } = weekRangeKeys();
      const weekCount = (extra.checkIns || [])
        .filter((checkIn) => checkIn.date >= weekStart && checkIn.date <= weekEnd)
        .reduce((sum, checkIn) => sum + Number(checkIn.count || 0), 0);
      const periodCount = habit.frequency === 'weekly' ? weekCount : (extra.todayCount ?? 0);
      return {
        weekStart,
        weekEnd,
        weekCount,
        weekTarget: habit.frequency === 'weekly' ? habit.target : null,
        periodCount,
        periodTarget: habit.target,
        periodDone: periodCount >= habit.target
      };
    })(),
    category: habit.category,
    checkIns: extra.checkIns || [],
    dailyComments: extra.dailyComments || [],
    createdAt: habit.createdAt,
    updatedAt: habit.updatedAt
  };
};

// 按真实打卡日期重算连续天数：从今天（或昨天）往前数连续有记录的天数
const recomputeStreak = async (habitId) => {
  const rows = await HabitCheckIn.findAll({
    where: { habit_id: habitId },
    attributes: ['date', 'count'],
    order: [['date', 'DESC']],
    limit: 400
  });
  const days = new Set(rows.filter(r => Number(r.count) > 0).map(r => String(r.date).slice(0, 10)));
  let cursor = todayKey();
  if (!days.has(cursor)) cursor = addDays(cursor, -1);
  let streak = 0;
  while (days.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  const latest = rows.find(r => Number(r.count) > 0);
  return { streak, lastCompletedDate: latest ? String(latest.date).slice(0, 10) : null };
};

// 获取习惯列表
exports.getHabits = async (req, res, next) => {
  try {
    const today = todayKey();
    
    const habits = await Habit.findAll({
      where: { user_id: req.userId },
      include: [
        {
          model: HabitCheckIn,
          as: 'checkIns',
          where: { date: today },
          required: false
        },
        {
          model: HabitComment,
          as: 'dailyComments',
          where: { date: today },
          required: false
        }
      ],
      order: [['createdAt', 'DESC']]
    });

    const habitsData = await Promise.all(habits.map(async (habit) => {
      const todayCheckIn = await HabitCheckIn.findOne({
        where: {
          habit_id: habit.id,
          date: today
        }
      });

      const allCheckIns = await HabitCheckIn.findAll({
        where: { habit_id: habit.id },
        order: [['date', 'DESC'], ['createdAt', 'DESC']],
        limit: 30
      });

      const dailyComments = await HabitComment.findAll({
        where: { habit_id: habit.id },
        order: [['date', 'DESC']],
        limit: 30
      });

      return serializeHabit(habit, {
        todayCount: todayCheckIn ? todayCheckIn.count : 0,
        checkIns: allCheckIns.map(mapCheckInRecord),
        dailyComments: dailyComments.map(mapCommentRecord)
      });
    }));

    res.json({
      success: true,
      data: habitsData,
      message: 'ok'
    });
  } catch (error) {
    next(error);
  }
};

// 创建习惯
exports.createHabit = async (req, res, next) => {
  try {
    const {
      name,
      description,
      icon,
      color,
      frequency,
      target,
      category,
      enableComments,
      reminderEnabled,
      reminderTime
    } = req.body;

    if (!name || !frequency || target === undefined || target === null || target === '') {
      return res.status(400).json({
        success: false,
        error: '参数错误：name、frequency、target不能为空',
        code: 400
      });
    }
    if (!['daily', 'weekly'].includes(frequency)) {
      return res.status(400).json({ success: false, error: 'frequency 必须是 daily 或 weekly', code: 400 });
    }

    const normalizedReminderTimes = Boolean(reminderEnabled)
      ? normalizeReminderTimes({ reminderTimes: req.body.reminderTimes, reminderTime })
      : [];

    const habit = await Habit.create({
      user_id: req.userId,
      name,
      description,
      icon: normalizeHabitIcon(icon),
      color: normalizeShortText(color, 50),
      enableComments: Boolean(enableComments),
      reminderEnabled: Boolean(reminderEnabled),
      reminderTime: normalizedReminderTimes[0] || null,
      reminderTimes: normalizedReminderTimes.length ? JSON.stringify(normalizedReminderTimes) : null,
      frequency: normalizeFrequency(frequency),
      target: normalizeTarget(target),
      category: normalizeShortText(category, 100),
      streak: 0
    });
    invalidateUserCache(req.userId);

    res.status(201).json({
      success: true,
      data: serializeHabit(habit, { todayCount: 0, checkIns: [], dailyComments: [] }),
      message: '创建成功'
    });
  } catch (error) {
    next(error);
  }
};

// 更新习惯
exports.updateHabit = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      name,
      description,
      icon,
      color,
      frequency,
      target,
      category,
      enableComments,
      reminderEnabled,
      reminderTime
    } = req.body;

    const habit = await Habit.findOne({
      where: { id, user_id: req.userId }
    });

    if (!habit) {
      return res.status(404).json({
        success: false,
        error: '习惯不存在',
        code: 404
      });
    }

    if (name) habit.name = name;
    if (description !== undefined) habit.description = description;
    if (icon !== undefined) habit.icon = normalizeHabitIcon(icon);
    if (color !== undefined) habit.color = normalizeShortText(color, 50);
    if (frequency !== undefined) {
      if (!['daily', 'weekly'].includes(frequency)) {
        return res.status(400).json({ success: false, error: 'frequency 必须是 daily 或 weekly', code: 400 });
      }
      habit.frequency = frequency;
    }
    if (target !== undefined) habit.target = normalizeTarget(target);
    if (category !== undefined) habit.category = normalizeShortText(category, 100);
    if (enableComments !== undefined) habit.enableComments = Boolean(enableComments);
    if (reminderEnabled !== undefined) {
      habit.reminderEnabled = Boolean(reminderEnabled);
    }
    if (habit.reminderEnabled) {
      const normalizedReminderTimes = normalizeReminderTimes({
        reminderTimes: req.body.reminderTimes,
        reminderTime: reminderTime !== undefined ? reminderTime : habit.reminderTime
      });
      habit.reminderTime = normalizedReminderTimes[0] || null;
      habit.reminderTimes = normalizedReminderTimes.length ? JSON.stringify(normalizedReminderTimes) : null;
    } else if (!habit.reminderEnabled) {
      habit.reminderTime = null;
      habit.reminderTimes = null;
    }

    await habit.save();
    invalidateUserCache(req.userId);

    // 返回完整打卡/留言数据，避免前端用空数组覆盖已有记录（详情显示 0 次）
    const today = todayKey();
    const todayCheckIn = await HabitCheckIn.findOne({ where: { habit_id: id, date: today } });
    const allCheckIns = await HabitCheckIn.findAll({
      where: { habit_id: id },
      order: [['date', 'DESC'], ['createdAt', 'DESC']],
      limit: 30
    });
    const dailyComments = await HabitComment.findAll({
      where: { habit_id: id },
      order: [['date', 'DESC']],
      limit: 30
    });

    res.json({
      success: true,
      data: serializeHabit(habit, {
        todayCount: todayCheckIn ? todayCheckIn.count : 0,
        checkIns: allCheckIns.map(mapCheckInRecord),
        dailyComments: dailyComments.map(mapCommentRecord)
      }),
      message: '更新成功'
    });
  } catch (error) {
    next(error);
  }
};


// 习惯删除后清理其 pending 干预，避免教练再提及已删习惯（列表层也会过滤，双保险）
const dismissHabitInterventions = async (userId, habitIds) => {
  try {
    const ids = new Set(habitIds.map(Number));
    const events = await InterventionEvent.findAll({ where: { user_id: userId, status: 'pending' } });
    for (const ev of events) {
      const p = ev.payload || {};
      const hit = (p.habitId && ids.has(Number(p.habitId)))
        || (Array.isArray(p.habitIds) && p.habitIds.length && p.habitIds.every((id) => ids.has(Number(id))));
      if (hit) { ev.status = 'dismissed'; await ev.save(); }
    }
  } catch {}
};

// 删除习惯
exports.deleteHabit = async (req, res, next) => {
  try {
    const { id } = req.params;

    const habit = await Habit.findOne({
      where: { id, user_id: req.userId }
    });

    if (!habit) {
      return res.status(404).json({
        success: false,
        error: '习惯不存在',
        code: 404
      });
    }

    // 删除相关的打卡记录和留言
    await HabitCheckIn.destroy({ where: { habit_id: id } });
    await HabitComment.destroy({ where: { habit_id: id } });
    await habit.destroy();
    await dismissHabitInterventions(req.userId, [id]);
    invalidateUserCache(req.userId);

    res.json({
      success: true,
      message: '删除成功'
    });
  } catch (error) {
    next(error);
  }
};

// 批量删除习惯
exports.batchDeleteHabits = async (req, res, next) => {
  try {
    const { ids } = req.body;

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({
        success: false,
        error: '参数错误：ids必须是非空数组',
        code: 400
      });
    }

    const deletedCount = await Habit.destroy({
      where: {
        id: { [Op.in]: ids },
        user_id: req.userId
      }
    });

    // 删除相关的打卡记录和留言
    await HabitCheckIn.destroy({ where: { habit_id: { [Op.in]: ids } } });
    await HabitComment.destroy({ where: { habit_id: { [Op.in]: ids } } });
    await dismissHabitInterventions(req.userId, ids);
    invalidateUserCache(req.userId);

    res.json({
      success: true,
      data: { deletedCount },
      message: '批量删除成功'
    });
  } catch (error) {
    next(error);
  }
};

// 习惯打卡
exports.checkIn = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { comment } = req.body;

    const habit = await Habit.findOne({
      where: { id, user_id: req.userId }
    });

    if (!habit) {
      return res.status(404).json({
        success: false,
        error: '习惯不存在',
        code: 404
      });
    }

    const today = todayKey();
    const now = timeKey();
    const nowDateTime = new Date();
    const target = Math.max(1, Number(habit.target) || 1);

    let checkIn = await HabitCheckIn.findOne({
      where: {
        habit_id: id,
        date: today
      }
    });

    // 打卡上限 = target：已达标再打不计数、不喂宠物，幂等返回 capped
    if (checkIn && Number(checkIn.count) >= target) {
      const allCheckIns = await HabitCheckIn.findAll({
        where: { habit_id: id },
        order: [['date', 'DESC'], ['createdAt', 'DESC']],
        limit: 30
      });
      const dailyComments = await HabitComment.findAll({
        where: { habit_id: id },
        order: [['date', 'DESC']],
        limit: 30
      });
      return res.json({
        success: true,
        message: '今日已达目标',
        data: {
          ...serializeHabit(habit, {
            todayCount: checkIn.count,
            checkIns: allCheckIns.map(mapCheckInRecord),
            dailyComments: dailyComments.map(mapCommentRecord)
          }),
          isCompleted: true,
          isFirstCheckIn: false,
          capped: true
        }
      });
    }

    if (checkIn) {
      checkIn.count += 1;
      checkIn.time = now;
      if (comment) {
        if (comment.title) checkIn.comment_title = comment.title;
        if (comment.content) checkIn.comment_content = comment.content;
      }
      await checkIn.save();
    } else {
      checkIn = await HabitCheckIn.create({
        habit_id: id,
        date: today,
        count: 1,
        time: now,
        comment_title: comment?.title,
        comment_content: comment?.content
      });
      invalidateUserCache(req.userId);
    }

    // 更新连续天数（同一天多次打卡只算一天，不能每次 +1）
    const { streak } = await recomputeStreak(id);
    habit.streak = streak;
    habit.lastCompleted = nowDateTime;
    await habit.save();
    invalidateUserCache(req.userId);

    // 打卡喂宠物：成长值 +10
    try {
      const [ws] = await WorkspaceState.findOrCreate({ where: { user_id: req.userId }, defaults: { summary: {} } });
      const pet = ws.summary?.petGrowth || { xp: 0, feeds: 0, lastFeedDate: null };
      pet.xp = (pet.xp || 0) + 10; pet.feeds = (pet.feeds || 0) + 1; pet.lastFeedDate = today;
      ws.summary = { ...(ws.summary || {}), petGrowth: pet };
      await ws.save();
    } catch {}
    const todayCount = checkIn.count;
    const isCompleted = todayCount >= habit.target;
    const isFirstCheckIn = checkIn.count === 1;

    const allCheckIns = await HabitCheckIn.findAll({
      where: { habit_id: id },
      order: [['date', 'DESC'], ['createdAt', 'DESC']],
      limit: 30
    });

    const dailyComments = await HabitComment.findAll({
      where: { habit_id: id },
      order: [['date', 'DESC']],
      limit: 30
    });

    res.json({
      success: true,
      data: {
        ...serializeHabit(habit, {
          todayCount,
          checkIns: allCheckIns.map(mapCheckInRecord),
          dailyComments: dailyComments.map(mapCommentRecord)
        }),
        isCompleted,
        isFirstCheckIn
      }
    });
  } catch (error) {
    next(error);
  }
};

// 添加/编辑每日留言
exports.addComment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { date, title, content } = req.body;

    const habit = await Habit.findOne({
      where: { id, user_id: req.userId }
    });

    if (!habit) {
      return res.status(404).json({
        success: false,
        error: '习惯不存在',
        code: 404
      });
    }

    const commentDate = date || todayKey();
    if (!isValidDayKey(commentDate)) {
      return res.status(400).json({ success: false, error: 'date 必须是 YYYY-MM-DD 日期', code: 400 });
    }

    let comment = await HabitComment.findOne({
      where: {
        habit_id: id,
        date: commentDate
      }
    });

    const isEmptyComment = !String(title || '').trim() && !String(content || '').trim();
    if (isEmptyComment) {
      // 清空留言：删除当日留言记录，不留空壳
      if (comment) await comment.destroy();
      invalidateUserCache(req.userId);
      return res.json({
        success: true,
        data: { date: commentDate, title: '', content: '', deleted: true }
      });
    }

    if (comment) {
      if (title !== undefined) comment.title = title;
      if (content !== undefined) comment.content = content;
      await comment.save();
    } else {
      comment = await HabitComment.create({
        habit_id: id,
        date: commentDate,
        title,
        content
      });
    }
    invalidateUserCache(req.userId);

    res.json({
      success: true,
      data: {
        date: commentDate,
        title: comment.title,
        content: comment.content
      }
    });
  } catch (error) {
    next(error);
  }
};

// 获取习惯详情
exports.getHabit = async (req, res, next) => {
  try {
    const { id } = req.params;

    const habit = await Habit.findOne({
      where: { id, user_id: req.userId }
    });

    if (!habit) {
      return res.status(404).json({
        success: false,
        error: '习惯不存在'
      });
    }

    const today = todayKey();
    const todayCheckIn = await HabitCheckIn.findOne({
      where: {
        habit_id: id,
        date: today
      }
    });

    const checkIns = await HabitCheckIn.findAll({
      where: { habit_id: id },
      order: [['date', 'DESC'], ['createdAt', 'DESC']],
      limit: 100
    });

    const dailyComments = await HabitComment.findAll({
      where: { habit_id: id },
      order: [['date', 'DESC']],
      limit: 100
    });

    res.json({
      success: true,
      data: serializeHabit(habit, {
        todayCount: todayCheckIn ? todayCheckIn.count : 0,
        checkIns: checkIns.map(mapCheckInRecord),
        dailyComments: dailyComments.map(mapCommentRecord)
      }),
      message: 'ok'
    });
  } catch (error) {
    next(error);
  }
};

// 取消今日打卡
exports.cancelCheckIn = async (req, res, next) => {
  try {
    const { id } = req.params;
    // body 与 query 都可能带 date（DELETE 请求 body 常为空），逐个取，别用 || 整包回退
    const date = req.body?.date || req.query?.date;

    const habit = await Habit.findOne({
      where: { id, user_id: req.userId }
    });

    if (!habit) {
      return res.status(404).json({
        success: false,
        error: '习惯不存在',
        code: 404
      });
    }

    const checkDate = date || todayKey();
    if (!isValidDayKey(checkDate)) {
      return res.status(400).json({ success: false, error: 'date 必须是 YYYY-MM-DD 日期', code: 400 });
    }
    if (checkDate > todayKey()) {
      return res.status(400).json({ success: false, error: '不能撤销未来日期的打卡', code: 400 });
    }

    const checkIn = await HabitCheckIn.findOne({
      where: {
        habit_id: id,
        date: checkDate
      }
    });

    if (!checkIn) {
      return res.json({
        success: true,
        message: '当日无打卡记录'
      });
    }

    // 撤销一次打卡：计数大于 1 时只减 1，归零才删除当日记录
    if (Number(checkIn.count) > 1) {
      checkIn.count -= 1;
      await checkIn.save();
    } else {
      await checkIn.destroy();
    }
    invalidateUserCache(req.userId);

    // 撤销同步扣回打卡喂的宠物 xp（+10），防打卡/撤销刷成长值
    try {
      const [ws] = await WorkspaceState.findOrCreate({ where: { user_id: req.userId }, defaults: { summary: {} } });
      const pet = ws.summary?.petGrowth || { xp: 0, feeds: 0, lastFeedDate: null };
      pet.xp = Math.max(0, (pet.xp || 0) - 10);
      pet.feeds = Math.max(0, (pet.feeds || 0) - 1);
      ws.summary = { ...(ws.summary || {}), petGrowth: pet };
      await ws.save();
    } catch {}

    const { streak, lastCompletedDate } = await recomputeStreak(id);
    habit.streak = streak;
    habit.lastCompleted = lastCompletedDate ? new Date(`${lastCompletedDate}T12:00:00+08:00`) : null;
    await habit.save();
    invalidateUserCache(req.userId);

    const today = todayKey();
    const todayCheckIn = await HabitCheckIn.findOne({ where: { habit_id: id, date: today } });
    const allCheckIns = await HabitCheckIn.findAll({
      where: { habit_id: id },
      order: [['date', 'DESC'], ['createdAt', 'DESC']],
      limit: 30
    });
    const dailyComments = await HabitComment.findAll({
      where: { habit_id: id },
      order: [['date', 'DESC']],
      limit: 30
    });

    res.json({
      success: true,
      message: '打卡已撤销',
      streak: habit.streak,
      data: serializeHabit(habit, {
        todayCount: todayCheckIn ? todayCheckIn.count : 0,
        checkIns: allCheckIns.map(mapCheckInRecord),
        dailyComments: dailyComments.map(mapCommentRecord)
      })
    });
  } catch (error) {
    next(error);
  }
};

// 获取习惯统计数据
exports.getHabitStats = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { days = 30, granularity = 'day' } = req.query;

    const habit = await Habit.findOne({
      where: { id, user_id: req.userId }
    });

    if (!habit) {
      return res.status(404).json({
        success: false,
        error: '习惯不存在',
        code: 404
      });
    }

    const safeDays = Math.min(Math.max(parseInt(days) || 30, 7), 366);
    const endDate = todayKey();
    const startDate = addDays(endDate, -(safeDays - 1));

    // 获取打卡记录
    const checkIns = await HabitCheckIn.findAll({
      where: {
        habit_id: id,
        date: {
          [Op.gte]: startDate,
          [Op.lte]: endDate
        }
      },
      order: [['date', 'ASC']]
    });

    // 按天聚合
    const dailyStats = {};
    checkIns.forEach((checkIn) => {
      const date = checkIn.date;
      if (!dailyStats[date]) {
        dailyStats[date] = {
          date,
          count: 0,
          completed: false
        };
      }
      dailyStats[date].count += checkIn.count;
      dailyStats[date].completed = dailyStats[date].count >= habit.target;
    });

    // 生成完整日期序列
    const stats = [];
    let current = startDate;

    while (current <= endDate) {
      const dateStr = current;
      const dayData = dailyStats[dateStr] || {
        date: dateStr,
        count: 0,
        completed: false
      };

      const prevStreak = stats.length ? stats[stats.length - 1].streak : 0;
      stats.push({
        date: dateStr,
        count: dayData.count,
        target: habit.target,
        completed: dayData.completed,
        streak: dayData.completed ? prevStreak + 1 : 0 // 当日结尾的连续段长度
      });

      current = addDays(current, 1);
    }

    // 计算汇总数据
    const totalCheckIns = stats.reduce((sum, s) => sum + s.count, 0);
    const completedDays = stats.filter(s => s.completed).length;
    const avgDailyCount = totalCheckIns / safeDays;
    // 与全局口径一致：今天未完成时从昨天往前数（不因今天还没打卡就清零）；
    // 连续按有打卡(count>0)判定，与 habit.streak/成长轨迹同一口径；区间外不计
    const currentStreak = (() => {
      let i = stats.length - 1;
      if (i >= 0 && !(stats[i].count > 0)) i -= 1;
      let streak = 0;
      for (; i >= 0; i--) {
        if (stats[i].count > 0) streak++;
        else break;
      }
      return streak;
    })();
    const longestStreak = (() => {
      let maxStreak = 0;
      let currentStreak = 0;
      stats.forEach(s => {
        if (s.count > 0) {
          currentStreak++;
          maxStreak = Math.max(maxStreak, currentStreak);
        } else {
          currentStreak = 0;
        }
      });
      return maxStreak;
    })();

    res.json({
      success: true,
      data: {
        habitId: id,
        habitName: habit.name,
        period: {
          start: startDate,
          end: endDate,
          days: safeDays
        },
        summary: {
          totalCheckIns,
          completedDays,
          completionRate: Number(((completedDays / safeDays) * 100).toFixed(1)),
          avgDailyCount: Number(avgDailyCount.toFixed(2)),
          currentStreak,
          longestStreak
        },
        dailyStats: stats
      },
      message: '习惯统计数据已加载'
    });
  } catch (error) {
    next(error);
  }
};


