const { DataTypes } = require('sequelize');

const addColumnIfMissing = async (queryInterface, table, column, definition, columns) => {
  if (columns[column]) return;
  await queryInterface.addColumn(table, column, definition);
};

const tableExists = async (queryInterface, table) => {
  try {
    await queryInterface.describeTable(table);
    return true;
  } catch (_error) {
    return false;
  }
};

const indexFieldsSignature = (index) => (index?.fields || [])
  .map((field) => field.attribute || field.name || field.column)
  .filter(Boolean)
  .join(',');

const ensureIndexIfMissing = async (queryInterface, table, fields, options = {}) => {
  const indexes = await queryInterface.showIndex(table);
  const signature = Array.isArray(fields) ? fields.join(',') : String(fields || '');
  if (indexes.some((index) => indexFieldsSignature(index) === signature)) return;
  await queryInterface.addIndex(table, fields, options);
};

const isMysqlLike = (sequelize) => ['mysql', 'mariadb'].includes(sequelize.getDialect());

const dropIndexIfExists = async (sequelize, table, indexName) => {
  const escapedTable = table.replace(/`/g, '``');
  const escapedIndex = indexName.replace(/`/g, '``');
  await sequelize.query(`ALTER TABLE \`${escapedTable}\` DROP INDEX \`${escapedIndex}\``);
};

const repairDuplicateUserIdentityIndexes = async (sequelize) => {
  if (!isMysqlLike(sequelize)) return;

  const queryInterface = sequelize.getQueryInterface();
  if (!(await tableExists(queryInterface, 'users'))) return;

  const indexes = await queryInterface.showIndex('users');
  const identityColumns = ['email', 'username'];

  for (const column of identityColumns) {
    const duplicates = indexes
      .filter((index) => {
        if (index.name === 'PRIMARY') return false;
        const fields = indexFieldsSignature(index);
        return fields === column && index.unique === true;
      })
      .sort((a, b) => {
        if (a.name === column) return -1;
        if (b.name === column) return 1;
        return a.name.localeCompare(b.name, undefined, { numeric: true });
      });

    if (duplicates.length <= 1) continue;

    const [, ...extraIndexes] = duplicates;
    for (const index of extraIndexes) {
      await dropIndexIfExists(sequelize, 'users', index.name);
    }
  }
};

const modifyEnumColumn = async (sequelize, table, column, values, defaultValue = null, nullable = false) => {
  const nullSql = nullable ? 'NULL' : 'NOT NULL';
  const defaultSql = defaultValue === null ? '' : ` DEFAULT '${defaultValue}'`;
  await sequelize.query(
    `ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` ENUM(${values.map((value) => `'${value}'`).join(',')}) ${nullSql}${defaultSql}`
  );
};

const ensurePlanSchema = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  let columns;

  try {
    columns = await queryInterface.describeTable('plans');
  } catch (_error) {
    return;
  }

  await addColumnIfMissing(queryInterface, 'plans', 'priority', {
    type: DataTypes.ENUM('low', 'medium', 'high'),
    allowNull: false,
    defaultValue: 'medium'
  }, columns);

  await addColumnIfMissing(queryInterface, 'plans', 'type', {
    type: DataTypes.ENUM('project', 'task', 'goal', 'custom'),
    allowNull: false,
    defaultValue: 'project'
  }, columns);

  await addColumnIfMissing(queryInterface, 'plans', 'archived_at', {
    type: DataTypes.DATE,
    allowNull: true
  }, columns);

  await addColumnIfMissing(queryInterface, 'plans', 'custom_type_name', {
    type: DataTypes.STRING(50),
    allowNull: true
  }, columns);

  await addColumnIfMissing(queryInterface, 'plans', 'archive_category', {
    type: DataTypes.STRING(100),
    allowNull: true
  }, columns);

  if (isMysqlLike(sequelize)) {
    await sequelize.query("ALTER TABLE `plans` MODIFY COLUMN `status` ENUM('not_started','in_progress','completed','done','archived') NOT NULL DEFAULT 'not_started'");
    await sequelize.query("ALTER TABLE `plans` MODIFY COLUMN `type` ENUM('project','task','goal','custom') NOT NULL DEFAULT 'project'");
  }

  await ensureIndexIfMissing(queryInterface, 'plans', ['user_id', 'createdAt']);
  await ensureIndexIfMissing(queryInterface, 'plans', ['user_id', 'updatedAt']);
  await ensureIndexIfMissing(queryInterface, 'plans', ['user_id', 'status']);
  await ensureIndexIfMissing(queryInterface, 'plans', ['user_id', 'due_date']);
  if (await tableExists(queryInterface, 'plan_blocks')) {
    await ensureIndexIfMissing(queryInterface, 'plan_blocks', ['plan_id', 'order']);
  }
};

const ensureHabitSchema = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  let columns;

  try {
    columns = await queryInterface.describeTable('habits');
  } catch (_error) {
    return;
  }

  await addColumnIfMissing(queryInterface, 'habits', 'enableComments', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  }, columns);

  await addColumnIfMissing(queryInterface, 'habits', 'reminderEnabled', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  }, columns);

  await addColumnIfMissing(queryInterface, 'habits', 'reminderTime', {
    type: DataTypes.STRING(5),
    allowNull: true
  }, columns);

  await addColumnIfMissing(queryInterface, 'habits', 'reminderTimes', {
    type: DataTypes.TEXT,
    allowNull: true
  }, columns);

  await ensureIndexIfMissing(queryInterface, 'habits', ['user_id', 'createdAt']);
  await ensureIndexIfMissing(queryInterface, 'habits', ['user_id', 'updatedAt']);
};

const ensureNotificationSchema = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  let columns;

  try {
    columns = await queryInterface.describeTable('notification_settings');
  } catch (_error) {
    return;
  }

  await addColumnIfMissing(queryInterface, 'notification_settings', 'soundEnabled', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  }, columns);

  await addColumnIfMissing(queryInterface, 'notification_settings', 'soundVolume', {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 36
  }, columns);

  await addColumnIfMissing(queryInterface, 'notification_settings', 'soundTheme', {
    type: DataTypes.STRING(40),
    allowNull: false,
    defaultValue: 'atelier'
  }, columns);

  await addColumnIfMissing(queryInterface, 'notification_settings', 'soundEvents', {
    type: DataTypes.JSON,
    allowNull: true
  }, columns);

  await addColumnIfMissing(queryInterface, 'notification_settings', 'eveningReviewEnabled', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  }, columns);

  await addColumnIfMissing(queryInterface, 'notification_settings', 'eveningReviewTime', {
    type: DataTypes.STRING(5),
    allowNull: false,
    defaultValue: '21:30'
  }, columns);
};

const ensureAuthSchema = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  let userColumns;
  let verifyCodeColumns;

  try {
    userColumns = await queryInterface.describeTable('users');
  } catch (_error) {
    userColumns = null;
  }

  if (userColumns) {
    await addColumnIfMissing(queryInterface, 'users', 'username', {
      type: DataTypes.STRING(100),
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'nickname', {
      type: DataTypes.STRING(120),
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'signature', {
      type: DataTypes.STRING(120),
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'email_verified_at', {
      type: DataTypes.DATE,
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'email_bound_at', {
      type: DataTypes.DATE,
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'username_locked_at', {
      type: DataTypes.DATE,
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'status', {
      type: DataTypes.ENUM('active', 'pending_profile', 'deletion_pending', 'deleted'),
      allowNull: false,
      defaultValue: 'active'
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'deletion_requested_at', {
      type: DataTypes.DATE,
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'deletion_scheduled_at', {
      type: DataTypes.DATE,
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'deleted_at', {
      type: DataTypes.DATE,
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'last_login_at', {
      type: DataTypes.DATE,
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'last_login_ip', {
      type: DataTypes.STRING(80),
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'last_login_location', {
      type: DataTypes.STRING(120),
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'last_login_provider', {
      type: DataTypes.STRING(40),
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'profile_completed_at', {
      type: DataTypes.DATE,
      allowNull: true
    }, userColumns);

    await addColumnIfMissing(queryInterface, 'users', 'privacy_policy_accepted_at', {
      type: DataTypes.DATE,
      allowNull: true
    }, userColumns);

    if (isMysqlLike(sequelize)) {
      await sequelize.query('ALTER TABLE `users` MODIFY COLUMN `password` VARCHAR(255) NULL');
      await sequelize.query('ALTER TABLE `users` MODIFY COLUMN `username` VARCHAR(100) NULL');
      await sequelize.query('ALTER TABLE `users` MODIFY COLUMN `email` VARCHAR(255) NULL');
      await sequelize.query("ALTER TABLE `users` MODIFY COLUMN `status` ENUM('active','pending_profile','deletion_pending','deleted') NOT NULL DEFAULT 'active'");
      await sequelize.query("UPDATE `users` SET `email_bound_at` = COALESCE(`email_bound_at`, `email_verified_at`, `createdAt`) WHERE `email` IS NOT NULL AND `email` <> ''");
      await sequelize.query("UPDATE `users` SET `username_locked_at` = COALESCE(`username_locked_at`, `profile_completed_at`) WHERE `username` IS NOT NULL AND `username` <> '' AND `profile_completed_at` IS NOT NULL");
      await sequelize.query("UPDATE `users` SET `email` = NULL, `email_bound_at` = NULL, `email_verified_at` = NULL WHERE `email` LIKE 'social+%@social.habitlearner.cn'");
      // 老账号修复:字段上线前已注册用户有 username 但时间戳为空,回填而非降级待补资料
      await sequelize.query("UPDATE `users` SET `profile_completed_at` = COALESCE(`profile_completed_at`, `username_locked_at`, `createdAt`), `privacy_policy_accepted_at` = COALESCE(`privacy_policy_accepted_at`, `profile_completed_at`, `username_locked_at`, `createdAt`), `status` = 'active' WHERE `username` IS NOT NULL AND `username` <> '' AND `status` IN ('active','pending_profile')");
      await sequelize.query("UPDATE `users` SET `status` = 'pending_profile' WHERE (`username` IS NULL OR `username` = '') AND `status` = 'active'");
    }

    await addColumnIfMissing(queryInterface, 'users', 'role', { type: DataTypes.ENUM('user','admin'), allowNull: false, defaultValue: 'user' }, userColumns);
    await addColumnIfMissing(queryInterface, 'users', 'token_version', { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, userColumns);
    await addColumnIfMissing(queryInterface, 'users', 'phone', { type: DataTypes.STRING(32), allowNull: true }, userColumns);
    await addColumnIfMissing(queryInterface, 'users', 'phone_verified_at', { type: DataTypes.DATE, allowNull: true }, userColumns);
    await ensureIndexIfMissing(queryInterface, 'users', ['username'], { unique: true });
    await ensureIndexIfMissing(queryInterface, 'users', ['email'], { unique: true });
  }

  try {
    verifyCodeColumns = await queryInterface.describeTable('verify_codes');
  } catch (_error) {
    verifyCodeColumns = null;
  }

  if (verifyCodeColumns) {
    await addColumnIfMissing(queryInterface, 'verify_codes', 'attempts', {
      type: DataTypes.INTEGER, allowNull: false, defaultValue: 0
    }, verifyCodeColumns);
    await addColumnIfMissing(queryInterface, 'verify_codes', 'locked_until', {
      type: DataTypes.DATE, allowNull: true
    }, verifyCodeColumns);
  }

  if (verifyCodeColumns && isMysqlLike(sequelize)) {
    await sequelize.query("ALTER TABLE `verify_codes` MODIFY COLUMN `type` ENUM('password_change','password_reset','email_verify','email_login','email_bind','email_unbind','account_delete','other') NOT NULL");
    // 验证码改存哈希后列宽需容纳 64 位十六进制摘要
    await sequelize.query('ALTER TABLE `verify_codes` MODIFY COLUMN `code` VARCHAR(128) NOT NULL');
  }
};

const ensureSocialIdentityTables = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  const now = {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  };

  if (await tableExists(queryInterface, 'user_social_identities')) return;

  await queryInterface.createTable('user_social_identities', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    provider: { type: DataTypes.ENUM('qq', 'wx', 'google', 'github'), allowNull: false },
    source: { type: DataTypes.ENUM('juhe', 'native'), allowNull: false, defaultValue: 'juhe' },
    social_uid: { type: DataTypes.STRING(191), allowNull: false },
    access_token: { type: DataTypes.TEXT, allowNull: true },
    nickname: { type: DataTypes.STRING(120), allowNull: true },
    avatar: { type: DataTypes.STRING(500), allowNull: true },
    gender: { type: DataTypes.STRING(20), allowNull: true },
    location: { type: DataTypes.STRING(120), allowNull: true },
    ip: { type: DataTypes.STRING(80), allowNull: true },
    raw_profile: { type: DataTypes.JSON, allowNull: false },
    last_login_at: { type: DataTypes.DATE, allowNull: true },
    createdAt: now,
    updatedAt: now
  });
  await queryInterface.addIndex('user_social_identities', ['provider', 'source', 'social_uid'], { unique: true });
  await queryInterface.addIndex('user_social_identities', ['user_id', 'provider', 'source'], { unique: true });
};

const ensureSocialIdentitySchema = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  let columns;

  try {
    columns = await queryInterface.describeTable('user_social_identities');
  } catch (_error) {
    return;
  }

  await addColumnIfMissing(queryInterface, 'user_social_identities', 'nickname', {
    type: DataTypes.STRING(120),
    allowNull: true
  }, columns);

  // 原生 SDK 身份与聚合身份分开存：加 source 列并把唯一键扩到含 source，
  // 否则同一账号绑了网页微信就绑不了手机微信（user_id+provider 唯一冲突）。
  await addColumnIfMissing(queryInterface, 'user_social_identities', 'source', {
    type: DataTypes.ENUM('juhe', 'native'),
    allowNull: false,
    defaultValue: 'juhe'
  }, columns);
  if (isMysqlLike(sequelize)) {
    const [indexRows] = await sequelize.query(
      "SELECT INDEX_NAME AS name, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_social_identities' AND INDEX_NAME <> 'PRIMARY' GROUP BY INDEX_NAME"
    );
    const dropIf = async (cols) => {
      const hit = (indexRows || []).find((row) => String(row.cols) === cols);
      if (hit) await sequelize.query(`ALTER TABLE \`user_social_identities\` DROP INDEX \`${hit.name}\``);
    };
    const hasCols = (cols) => (indexRows || []).some((row) => String(row.cols) === cols);
    if (!hasCols('provider,source,social_uid')) {
      await dropIf('provider,social_uid');
      await sequelize.query('ALTER TABLE `user_social_identities` ADD UNIQUE INDEX `uniq_social_provider_source_uid` (`provider`, `source`, `social_uid`)');
    }
    if (!hasCols('user_id,provider,source')) {
      await dropIf('user_id,provider');
      await sequelize.query('ALTER TABLE `user_social_identities` ADD UNIQUE INDEX `uniq_social_user_provider_source` (`user_id`, `provider`, `source`)');
    }
  }

  if (isMysqlLike(sequelize)) {
    // 快捷登录只保留 QQ/微信/GitHub/谷歌；存量其它 provider 行存在时不强行收窄枚举，避免截断数据，清理后再迁移。
    const [rows] = await sequelize.query("SELECT COUNT(*) AS c FROM `user_social_identities` WHERE `provider` NOT IN ('qq','wx','google','github')");
    if (Number(rows?.[0]?.c || 0) === 0) {
      await sequelize.query("ALTER TABLE `user_social_identities` MODIFY COLUMN `provider` ENUM('qq','wx','google','github') NOT NULL");
    } else {
      console.warn('[ensureSchema] user_social_identities 存在已下线 provider 存量行，跳过枚举收窄，请先清理/迁移这些绑定');
    }
  }
};

const ensurePlanAiTaskTables = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  const now = {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  };

  if (!(await tableExists(queryInterface, 'plan_ai_image_tasks'))) {
    await queryInterface.createTable('plan_ai_image_tasks', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      plan_id: { type: DataTypes.INTEGER, allowNull: true },
      provider: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'provider' },
      task_id: { type: DataTypes.STRING(191), allowNull: false, unique: true },
      model: { type: DataTypes.STRING(100), allowNull: false },
      mode: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'text_to_image' },
      prompt: { type: DataTypes.TEXT, allowNull: false },
      negative_prompt: { type: DataTypes.TEXT, allowNull: true },
      size: { type: DataTypes.STRING(32), allowNull: true },
      ratio: { type: DataTypes.STRING(20), allowNull: true },
      source_images: { type: DataTypes.JSON, allowNull: false },
      status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'queued' },
      progress: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      items: { type: DataTypes.JSON, allowNull: false },
      error_message: { type: DataTypes.TEXT, allowNull: true },
      timeline: { type: DataTypes.JSON, allowNull: false },
      metadata: { type: DataTypes.JSON, allowNull: false },
      last_checked_at: { type: DataTypes.DATE, allowNull: true },
      completed_at: { type: DataTypes.DATE, allowNull: true },
      failed_at: { type: DataTypes.DATE, allowNull: true },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('plan_ai_image_tasks', ['user_id', 'createdAt']);
    await queryInterface.addIndex('plan_ai_image_tasks', ['plan_id', 'updatedAt']);
  }

  if (!(await tableExists(queryInterface, 'plan_ai_video_tasks'))) {
    await queryInterface.createTable('plan_ai_video_tasks', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      plan_id: { type: DataTypes.INTEGER, allowNull: true },
      provider: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'provider' },
      task_id: { type: DataTypes.STRING(191), allowNull: false, unique: true },
      video_id: { type: DataTypes.STRING(191), allowNull: false, unique: true },
      model: { type: DataTypes.STRING(100), allowNull: false },
      mode: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'text_to_video' },
      prompt: { type: DataTypes.TEXT, allowNull: false },
      negative_prompt: { type: DataTypes.TEXT, allowNull: true },
      width: { type: DataTypes.INTEGER, allowNull: true },
      height: { type: DataTypes.INTEGER, allowNull: true },
      num_frames: { type: DataTypes.INTEGER, allowNull: true },
      frame_rate: { type: DataTypes.INTEGER, allowNull: true },
      source_images: { type: DataTypes.JSON, allowNull: false },
      status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'queued' },
      progress: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      output_url: { type: DataTypes.TEXT, allowNull: true },
      cover_url: { type: DataTypes.TEXT, allowNull: true },
      error_message: { type: DataTypes.TEXT, allowNull: true },
      timeline: { type: DataTypes.JSON, allowNull: false },
      metadata: { type: DataTypes.JSON, allowNull: false },
      last_checked_at: { type: DataTypes.DATE, allowNull: true },
      completed_at: { type: DataTypes.DATE, allowNull: true },
      failed_at: { type: DataTypes.DATE, allowNull: true },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('plan_ai_video_tasks', ['user_id', 'createdAt']);
    await queryInterface.addIndex('plan_ai_video_tasks', ['plan_id', 'updatedAt']);
  }
};

const ensureWorkspaceTables = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  const now = {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  };

  if (!(await tableExists(queryInterface, 'quick_captures'))) {
    await queryInterface.createTable('quick_captures', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      type: { type: DataTypes.ENUM('idea', 'task', 'learning', 'plan', 'habit'), allowNull: false, defaultValue: 'idea' },
      content: { type: DataTypes.TEXT, allowNull: false },
      status: { type: DataTypes.ENUM('pending', 'linked', 'archived'), allowNull: false, defaultValue: 'pending' },
      linked_type: { type: DataTypes.STRING(50), allowNull: true },
      linked_id: { type: DataTypes.INTEGER, allowNull: true },
      metadata: { type: DataTypes.JSON, allowNull: false },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('quick_captures', ['user_id', 'status']);
    await queryInterface.addIndex('quick_captures', ['user_id', 'type']);
    await queryInterface.addIndex('quick_captures', ['user_id', 'createdAt']);
  }

  if (!(await tableExists(queryInterface, 'review_cards'))) {
    await queryInterface.createTable('review_cards', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      capture_id: { type: DataTypes.INTEGER, allowNull: true },
      source_page_id: { type: DataTypes.INTEGER, allowNull: true },
      title: { type: DataTypes.STRING(255), allowNull: false },
      points: { type: DataTypes.JSON, allowNull: false },
      question: { type: DataTypes.TEXT, allowNull: false },
      answer: { type: DataTypes.TEXT, allowNull: false },
      interval_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      ease: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 2.5 },
      review_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      correct_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      next_review_date: { type: DataTypes.DATEONLY, allowNull: false },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('review_cards', ['user_id', 'next_review_date']);
  }
  if (await tableExists(queryInterface, 'review_cards')) {
    const reviewCardColumns = await queryInterface.describeTable('review_cards');
    await addColumnIfMissing(queryInterface, 'review_cards', 'source_page_id', {
      type: DataTypes.INTEGER,
      allowNull: true
    }, reviewCardColumns);
    await addColumnIfMissing(queryInterface, 'review_cards', 'generation_source', {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'rule'
    }, reviewCardColumns);
    await ensureIndexIfMissing(queryInterface, 'review_cards', ['source_page_id']);
    await addColumnIfMissing(queryInterface, 'review_cards', 'stability', { type: DataTypes.FLOAT, allowNull: true }, reviewCardColumns);
    await addColumnIfMissing(queryInterface, 'review_cards', 'difficulty', { type: DataTypes.FLOAT, allowNull: true }, reviewCardColumns);
    await addColumnIfMissing(queryInterface, 'review_cards', 'lapses', { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }, reviewCardColumns);
    await addColumnIfMissing(queryInterface, 'review_cards', 'last_review_date', { type: DataTypes.DATEONLY, allowNull: true }, reviewCardColumns);
    await addColumnIfMissing(queryInterface, 'review_cards', 'review_history', { type: DataTypes.JSON, allowNull: false, defaultValue: [] }, reviewCardColumns);
  }

  // AI 常驻混合制：干预事件队列 / 托管额度 / 生成缓存
  if (!(await tableExists(queryInterface, 'intervention_events'))) {
    await queryInterface.createTable('intervention_events', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      type: { type: DataTypes.STRING(40), allowNull: false },
      title: { type: DataTypes.STRING(255), allowNull: false },
      suggestion: { type: DataTypes.TEXT, allowNull: true },
      action: { type: DataTypes.STRING(40), allowNull: true },
      payload: { type: DataTypes.JSON, allowNull: false },
      source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'rule' },
      status: { type: DataTypes.ENUM('pending', 'acked', 'dismissed', 'done'), allowNull: false, defaultValue: 'pending' },
      dedupe_key: { type: DataTypes.STRING(160), allowNull: false },
      event_date: { type: DataTypes.DATEONLY, allowNull: false },
      expires_at: { type: DataTypes.DATE, allowNull: true },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('intervention_events', ['user_id', 'status', 'event_date']);
    await queryInterface.addIndex('intervention_events', ['user_id', 'dedupe_key'], { unique: true });
  }

  if (!(await tableExists(queryInterface, 'ai_quotas'))) {
    await queryInterface.createTable('ai_quotas', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      managed_enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      monthly_cap: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 100 },
      period_key: { type: DataTypes.STRING(7), allowNull: false, defaultValue: '' },
      used_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      daily_cap: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 20 },
      daily_key: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '' },
      daily_used: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      small_model_first: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      batch_only: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      cache_enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      createdAt: now,
      updatedAt: now
    });
  }

  if (!(await tableExists(queryInterface, 'ai_generation_cache'))) {
    await queryInterface.createTable('ai_generation_cache', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      purpose: { type: DataTypes.STRING(40), allowNull: false },
      cache_key: { type: DataTypes.STRING(80), allowNull: false },
      result: { type: DataTypes.JSON, allowNull: false },
      source: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'byok' },
      hit_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      expires_at: { type: DataTypes.DATE, allowNull: true },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('ai_generation_cache', ['user_id', 'purpose', 'cache_key'], { unique: true });
  }

  if (!(await tableExists(queryInterface, 'schedule_blocks'))) {
    await queryInterface.createTable('schedule_blocks', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      source_type: { type: DataTypes.ENUM('plan_block', 'quick_capture', 'manual'), allowNull: false, defaultValue: 'manual' },
      plan_id: { type: DataTypes.INTEGER, allowNull: true },
      plan_block_id: { type: DataTypes.INTEGER, allowNull: true },
      title: { type: DataTypes.STRING(255), allowNull: false },
      scheduled_date: { type: DataTypes.DATEONLY, allowNull: false },
      start_time: { type: DataTypes.STRING(5), allowNull: true },
      duration_minutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 60 },
      status: { type: DataTypes.ENUM('scheduled', 'in_progress', 'completed', 'skipped'), allowNull: false, defaultValue: 'scheduled' },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('schedule_blocks', ['user_id', 'scheduled_date']);
    await queryInterface.addIndex('schedule_blocks', ['user_id', 'status']);
    await queryInterface.addIndex('schedule_blocks', ['plan_id']);
    await queryInterface.addIndex('schedule_blocks', ['plan_block_id']);
  }

  await ensureIndexIfMissing(queryInterface, 'schedule_blocks', ['user_id', 'scheduled_date']);
  await ensureIndexIfMissing(queryInterface, 'schedule_blocks', ['user_id', 'status']);
  await ensureIndexIfMissing(queryInterface, 'schedule_blocks', ['plan_id']);
  await ensureIndexIfMissing(queryInterface, 'schedule_blocks', ['plan_block_id']);

  if (!(await tableExists(queryInterface, 'review_entries'))) {
    await queryInterface.createTable('review_entries', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      review_date: { type: DataTypes.DATEONLY, allowNull: false },
      type: { type: DataTypes.ENUM('daily', 'weekly'), allowNull: false, defaultValue: 'daily' },
      completed: { type: DataTypes.TEXT, allowNull: true },
      blocked: { type: DataTypes.TEXT, allowNull: true },
      next_step: { type: DataTypes.TEXT, allowNull: true },
      mood: { type: DataTypes.STRING(50), allowNull: true },
      summary_snapshot: { type: DataTypes.JSON, allowNull: false },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('review_entries', ['user_id', 'review_date']);
    await queryInterface.addIndex('review_entries', ['user_id', 'type']);
  }

  if (!(await tableExists(queryInterface, 'workspace_states'))) {
    await queryInterface.createTable('workspace_states', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      last_event_id: { type: DataTypes.INTEGER, allowNull: true },
      summary: { type: DataTypes.JSON, allowNull: false },
      createdAt: now,
      updatedAt: now
    });
  }

  if (!(await tableExists(queryInterface, 'workspace_events'))) {
    await queryInterface.createTable('workspace_events', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      version: { type: DataTypes.INTEGER, allowNull: false },
      client_mutation_id: { type: DataTypes.STRING(120), allowNull: false },
      event_type: { type: DataTypes.STRING(80), allowNull: false },
      entity_type: { type: DataTypes.STRING(80), allowNull: false },
      entity_id: { type: DataTypes.INTEGER, allowNull: true },
      action: { type: DataTypes.STRING(80), allowNull: false },
      risk_level: { type: DataTypes.ENUM('low', 'medium', 'high'), allowNull: false, defaultValue: 'low' },
      before_snapshot: { type: DataTypes.JSON, allowNull: true },
      after_snapshot: { type: DataTypes.JSON, allowNull: true },
      payload: { type: DataTypes.JSON, allowNull: false },
      status: { type: DataTypes.ENUM('applied', 'rolled_back', 'failed'), allowNull: false, defaultValue: 'applied' },
      rollback_event_id: { type: DataTypes.INTEGER, allowNull: true },
      metadata: { type: DataTypes.JSON, allowNull: false },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_events', ['user_id', 'version']);
    await queryInterface.addIndex('workspace_events', ['user_id', 'entity_type', 'entity_id']);
    await queryInterface.addIndex('workspace_events', ['user_id', 'client_mutation_id'], { unique: true });
  }

  await ensureIndexIfMissing(queryInterface, 'workspace_events', ['user_id', 'version']);
  await ensureIndexIfMissing(queryInterface, 'workspace_events', ['user_id', 'entity_type', 'entity_id']);
  await ensureIndexIfMissing(queryInterface, 'workspace_events', ['user_id', 'client_mutation_id'], { unique: true });

  if (!(await tableExists(queryInterface, 'workspace_memories'))) {
    await queryInterface.createTable('workspace_memories', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      type: { type: DataTypes.ENUM('preference', 'pattern', 'risk', 'assistant_style', 'custom'), allowNull: false, defaultValue: 'custom' },
      title: { type: DataTypes.STRING(160), allowNull: false },
      content: { type: DataTypes.TEXT, allowNull: false },
      confidence: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0.6 },
      source_type: { type: DataTypes.STRING(80), allowNull: true },
      evidence: { type: DataTypes.JSON, allowNull: false },
      status: { type: DataTypes.ENUM('active', 'corrected', 'archived'), allowNull: false, defaultValue: 'active' },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_memories', ['user_id', 'status']);
    await queryInterface.addIndex('workspace_memories', ['user_id', 'type']);
  }

  await ensureIndexIfMissing(queryInterface, 'workspace_memories', ['user_id', 'status']);
  await ensureIndexIfMissing(queryInterface, 'workspace_memories', ['user_id', 'type']);

  if (!(await tableExists(queryInterface, 'workspace_decisions'))) {
    await queryInterface.createTable('workspace_decisions', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      title: { type: DataTypes.STRING(180), allowNull: false },
      decision: { type: DataTypes.TEXT, allowNull: false },
      reason: { type: DataTypes.TEXT, allowNull: true },
      outcome: { type: DataTypes.TEXT, allowNull: true },
      status: { type: DataTypes.ENUM('active', 'reviewing', 'resolved', 'archived'), allowNull: false, defaultValue: 'active' },
      decided_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      review_at: { type: DataTypes.DATE, allowNull: true },
      evidence: { type: DataTypes.JSON, allowNull: false },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_decisions', ['user_id', 'status']);
    await queryInterface.addIndex('workspace_decisions', ['user_id', 'decided_at']);
  }

  await ensureIndexIfMissing(queryInterface, 'workspace_decisions', ['user_id', 'status']);
  await ensureIndexIfMissing(queryInterface, 'workspace_decisions', ['user_id', 'decided_at']);

  if (!(await tableExists(queryInterface, 'workspace_ai_providers'))) {
    await queryInterface.createTable('workspace_ai_providers', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      name: { type: DataTypes.STRING(100), allowNull: false },
      provider: { type: DataTypes.ENUM('agnes', 'openai_compatible', 'custom'), allowNull: false, defaultValue: 'custom' },
      protocol: { type: DataTypes.ENUM('openai_responses', 'openai_chat', 'agnes_chat'), allowNull: false, defaultValue: 'openai_chat' },
      base_url: { type: DataTypes.STRING(255), allowNull: false },
      model: { type: DataTypes.STRING(120), allowNull: false },
      encrypted_api_key: { type: DataTypes.TEXT, allowNull: true },
      config: { type: DataTypes.JSON, allowNull: false },
      is_default: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      status: { type: DataTypes.ENUM('active', 'disabled'), allowNull: false, defaultValue: 'active' },
      last_tested_at: { type: DataTypes.DATE, allowNull: true },
      last_error: { type: DataTypes.TEXT, allowNull: true },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_ai_providers', ['user_id', 'status']);
    await queryInterface.addIndex('workspace_ai_providers', ['user_id', 'is_default']);
    await queryInterface.addIndex('workspace_ai_providers', ['user_id', 'provider']);
  }

  await ensureIndexIfMissing(queryInterface, 'workspace_ai_providers', ['user_id', 'status']);
  await ensureIndexIfMissing(queryInterface, 'workspace_ai_providers', ['user_id', 'is_default']);
  await ensureIndexIfMissing(queryInterface, 'workspace_ai_providers', ['user_id', 'provider']);

  if (!(await tableExists(queryInterface, 'workspace_pets'))) {
    await queryInterface.createTable('workspace_pets', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      name: { type: DataTypes.STRING(120), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      folder_name: { type: DataTypes.STRING(160), allowNull: true },
      asset_dir: { type: DataTypes.STRING(500), allowNull: false },
      spritesheet_path: { type: DataTypes.STRING(500), allowNull: false },
      preview_path: { type: DataTypes.STRING(500), allowNull: true },
      source_sheet_path: { type: DataTypes.STRING(500), allowNull: true },
      pet_json_path: { type: DataTypes.STRING(500), allowNull: true },
      validation_path: { type: DataTypes.STRING(500), allowNull: true },
      state_map: { type: DataTypes.JSON, allowNull: false },
      config: { type: DataTypes.JSON, allowNull: false },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_pets', ['user_id', 'createdAt']);
    await queryInterface.addIndex('workspace_pets', ['user_id', 'name']);
  }

  if (!(await tableExists(queryInterface, 'workspace_pet_settings'))) {
    await queryInterface.createTable('workspace_pet_settings', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      active_pet_id: { type: DataTypes.INTEGER, allowNull: true },
      size: { type: DataTypes.ENUM('large', 'medium', 'small'), allowNull: false, defaultValue: 'large' },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_pet_settings', ['user_id'], { unique: true });
    await queryInterface.addIndex('workspace_pet_settings', ['active_pet_id']);
  }

  await ensureIndexIfMissing(queryInterface, 'workspace_pet_settings', ['user_id'], { unique: true });
  await ensureIndexIfMissing(queryInterface, 'workspace_pet_settings', ['active_pet_id']);

  if (isMysqlLike(sequelize)) {
    if (await tableExists(queryInterface, 'quick_captures')) {
      await modifyEnumColumn(sequelize, 'quick_captures', 'type', ['idea', 'task', 'learning', 'plan', 'habit'], 'idea');
      await modifyEnumColumn(sequelize, 'quick_captures', 'status', ['pending', 'linked', 'archived'], 'pending');
    }
    if (await tableExists(queryInterface, 'plan_blocks')) {
      await modifyEnumColumn(sequelize, 'plan_blocks', 'type', [
        'text', 'heading', 'todo', 'page', 'toggle', 'collapse', 'divider', 'link_page',
        'video', 'image', 'audio', 'code', 'file', 'bookmark', 'quote', 'callout',
        'table', 'list', 'database', 'toc', 'button', 'breadcrumb', 'equation', 'formula',
        'template_button', 'synced_block', 'embed', 'columns'
      ]);
    }
    if (await tableExists(queryInterface, 'review_entries')) {
      await modifyEnumColumn(sequelize, 'review_entries', 'type', ['daily', 'weekly'], 'daily');
    }
    if (await tableExists(queryInterface, 'schedule_blocks')) {
      await modifyEnumColumn(sequelize, 'schedule_blocks', 'source_type', ['plan_block', 'quick_capture', 'manual'], 'manual');
      await modifyEnumColumn(sequelize, 'schedule_blocks', 'status', ['scheduled', 'in_progress', 'completed', 'skipped'], 'scheduled');
    }
    if (await tableExists(queryInterface, 'workspace_ai_providers')) {
      await modifyEnumColumn(sequelize, 'workspace_ai_providers', 'protocol', ['openai_responses', 'openai_chat', 'agnes_chat'], 'openai_chat');
      await modifyEnumColumn(sequelize, 'workspace_ai_providers', 'provider', ['agnes', 'openai_compatible', 'custom'], 'custom');
      await modifyEnumColumn(sequelize, 'workspace_ai_providers', 'status', ['active', 'disabled'], 'active');
    }
    if (await tableExists(queryInterface, 'plan_ai_image_tasks')) {
      await sequelize.query("ALTER TABLE `plan_ai_image_tasks` MODIFY COLUMN `provider` VARCHAR(32) NOT NULL DEFAULT 'provider'");
    }
    if (await tableExists(queryInterface, 'plan_ai_video_tasks')) {
      await sequelize.query("ALTER TABLE `plan_ai_video_tasks` MODIFY COLUMN `provider` VARCHAR(32) NOT NULL DEFAULT 'provider'");
    }
  }
};

const ensureEditorTables = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  const now = {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  };

  if (!(await tableExists(queryInterface, 'workspace_pages'))) {
    await queryInterface.createTable('workspace_pages', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      parent_id: { type: DataTypes.INTEGER, allowNull: true },
      title: { type: DataTypes.STRING(255), allowNull: false, defaultValue: '无标题' },
      icon: { type: DataTypes.STRING(32), allowNull: true },
      slug: { type: DataTypes.STRING(191), allowNull: true },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      status: { type: DataTypes.ENUM('active', 'archived'), allowNull: false, defaultValue: 'active' },
      source_plan_id: { type: DataTypes.INTEGER, allowNull: true },
      page_type: { type: DataTypes.ENUM('plan', 'note', 'memo'), allowNull: false, defaultValue: 'plan' },
      pinned: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      properties: { type: DataTypes.JSON, allowNull: false },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_pages', ['user_id', 'parent_id', 'position']);
    await queryInterface.addIndex('workspace_pages', ['user_id', 'status']);
    await queryInterface.addIndex('workspace_pages', ['user_id', 'source_plan_id']);
  }
  await ensureIndexIfMissing(queryInterface, 'workspace_pages', ['user_id', 'parent_id', 'position']);
  await ensureIndexIfMissing(queryInterface, 'workspace_pages', ['user_id', 'status']);
  await ensureIndexIfMissing(queryInterface, 'workspace_pages', ['user_id', 'source_plan_id']);
  // 记录体系增量：page_type（存量默认 plan）/ pinned，幂等加列兼容 MySQL 线上 + sqlite 沙箱
  if (await tableExists(queryInterface, 'workspace_pages')) {
    const pageColumns = await queryInterface.describeTable('workspace_pages');
    await addColumnIfMissing(queryInterface, 'workspace_pages', 'page_type', {
      type: DataTypes.ENUM('plan', 'note', 'memo'),
      allowNull: false,
      defaultValue: 'plan'
    }, pageColumns);
    await addColumnIfMissing(queryInterface, 'workspace_pages', 'pinned', {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    }, pageColumns);
    await ensureIndexIfMissing(queryInterface, 'workspace_pages', ['user_id', 'page_type', 'updatedAt']);
  }

  if (!(await tableExists(queryInterface, 'workspace_blocks'))) {
    await queryInterface.createTable('workspace_blocks', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      page_id: { type: DataTypes.INTEGER, allowNull: false },
      legacy_block_id: { type: DataTypes.INTEGER, allowNull: true },
      parent_id: { type: DataTypes.INTEGER, allowNull: true },
      type: { type: DataTypes.STRING(50), allowNull: false, defaultValue: 'text' },
      content: { type: DataTypes.JSON, allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_blocks', ['page_id', 'position']);
    await queryInterface.addIndex('workspace_blocks', ['page_id', 'parent_id']);
    await queryInterface.addIndex('workspace_blocks', ['legacy_block_id']);
  } else {
    const blockColumns = await queryInterface.describeTable('workspace_blocks');
    await addColumnIfMissing(queryInterface, 'workspace_blocks', 'legacy_block_id', {
      type: DataTypes.INTEGER,
      allowNull: true
    }, blockColumns);
  }
  await ensureIndexIfMissing(queryInterface, 'workspace_blocks', ['page_id', 'position']);
  await ensureIndexIfMissing(queryInterface, 'workspace_blocks', ['page_id', 'parent_id']);
  await ensureIndexIfMissing(queryInterface, 'workspace_blocks', ['legacy_block_id']);

  if (!(await tableExists(queryInterface, 'workspace_properties'))) {
    await queryInterface.createTable('workspace_properties', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      page_id: { type: DataTypes.INTEGER, allowNull: false },
      key: { type: DataTypes.STRING(100), allowNull: false },
      type: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'text' },
      value: { type: DataTypes.JSON, allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_properties', ['page_id', 'key'], { unique: true });
    await queryInterface.addIndex('workspace_properties', ['page_id', 'position']);
  }
  await ensureIndexIfMissing(queryInterface, 'workspace_properties', ['page_id', 'key'], { unique: true });
  await ensureIndexIfMissing(queryInterface, 'workspace_properties', ['page_id', 'position']);

  if (!(await tableExists(queryInterface, 'workspace_database_views'))) {
    await queryInterface.createTable('workspace_database_views', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      page_id: { type: DataTypes.INTEGER, allowNull: false },
      block_id: { type: DataTypes.INTEGER, allowNull: true },
      view_type: { type: DataTypes.ENUM('table', 'list', 'board'), allowNull: false, defaultValue: 'table' },
      config: { type: DataTypes.JSON, allowNull: false },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_database_views', ['page_id', 'block_id']);
  }
  await ensureIndexIfMissing(queryInterface, 'workspace_database_views', ['page_id', 'block_id']);
};

const ensureAiConversationTables = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  const now = {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  };

  if (!(await tableExists(queryInterface, 'workspace_ai_conversations'))) {
    await queryInterface.createTable('workspace_ai_conversations', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      scope: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'plan' },
      plan_id: { type: DataTypes.INTEGER, allowNull: true },
      title: { type: DataTypes.STRING(160), allowNull: false, defaultValue: '新对话' },
      messages: { type: DataTypes.JSON, allowNull: false },
      context_snapshot: { type: DataTypes.JSON, allowNull: false },
      provider_id: { type: DataTypes.INTEGER, allowNull: true },
      model: { type: DataTypes.STRING(120), allowNull: true },
      status: { type: DataTypes.ENUM('active', 'archived'), allowNull: false, defaultValue: 'active' },
      last_message_at: { type: DataTypes.DATE, allowNull: true },
      metadata: { type: DataTypes.JSON, allowNull: false },
      createdAt: now,
      updatedAt: now
    });
  }
  await ensureIndexIfMissing(queryInterface, 'workspace_ai_conversations', ['user_id', 'scope', 'status']);
  await ensureIndexIfMissing(queryInterface, 'workspace_ai_conversations', ['user_id', 'plan_id', 'updatedAt']);
};

const ensureBootstrapSnapshotTables = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  const now = {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  };

  if (!(await tableExists(queryInterface, 'workspace_bootstrap_snapshots'))) {
    await queryInterface.createTable('workspace_bootstrap_snapshots', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      scope: { type: DataTypes.STRING(64), allowNull: false },
      scope_key: { type: DataTypes.STRING(191), allowNull: false },
      version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      payload: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
      expires_at: { type: DataTypes.DATE, allowNull: true },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_bootstrap_snapshots', ['user_id', 'scope', 'scope_key'], { unique: true });
    await queryInterface.addIndex('workspace_bootstrap_snapshots', ['user_id', 'scope', 'updatedAt']);
    await queryInterface.addIndex('workspace_bootstrap_snapshots', ['expires_at']);
  }

  await ensureIndexIfMissing(queryInterface, 'workspace_bootstrap_snapshots', ['user_id', 'scope', 'scope_key'], { unique: true });
  await ensureIndexIfMissing(queryInterface, 'workspace_bootstrap_snapshots', ['user_id', 'scope', 'updatedAt']);
  await ensureIndexIfMissing(queryInterface, 'workspace_bootstrap_snapshots', ['expires_at']);
};

const ensureArchiveTables = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  const now = {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  };

  if (!(await tableExists(queryInterface, 'workspace_archive_records'))) {
    await queryInterface.createTable('workspace_archive_records', {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false },
      archive_scope: { type: DataTypes.STRING(80), allowNull: false },
      source_table: { type: DataTypes.STRING(80), allowNull: false },
      source_id: { type: DataTypes.INTEGER, allowNull: false },
      archive_reason: { type: DataTypes.STRING(120), allowNull: true },
      archived_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      retention_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 180 },
      payload: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
      createdAt: now,
      updatedAt: now
    });
    await queryInterface.addIndex('workspace_archive_records', ['user_id', 'archive_scope', 'archived_at']);
    await queryInterface.addIndex('workspace_archive_records', ['source_table', 'source_id'], { unique: true });
    await queryInterface.addIndex('workspace_archive_records', ['archived_at']);
  }

  await ensureIndexIfMissing(queryInterface, 'workspace_archive_records', ['user_id', 'archive_scope', 'archived_at']);
  await ensureIndexIfMissing(queryInterface, 'workspace_archive_records', ['source_table', 'source_id'], { unique: true });
  await ensureIndexIfMissing(queryInterface, 'workspace_archive_records', ['archived_at']);
};

const ensurePerformanceIndexes = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();

  if (await tableExists(queryInterface, 'users')) {
    await repairDuplicateUserIdentityIndexes(sequelize);
    await ensureIndexIfMissing(queryInterface, 'users', ['last_login_at']);
    await ensureIndexIfMissing(queryInterface, 'users', ['last_login_provider']);
    await ensureIndexIfMissing(queryInterface, 'users', ['createdAt']);
    await ensureIndexIfMissing(queryInterface, 'users', ['status']);
    await ensureIndexIfMissing(queryInterface, 'users', ['deletion_scheduled_at']);
  }

  if (await tableExists(queryInterface, 'plans')) {
    await ensureIndexIfMissing(queryInterface, 'plans', ['user_id', 'status', 'due_date']);
    await ensureIndexIfMissing(queryInterface, 'plans', ['user_id', 'archived_at']);
  }

  if (await tableExists(queryInterface, 'plan_blocks')) {
    await ensureIndexIfMissing(queryInterface, 'plan_blocks', ['plan_id', 'updatedAt']);
  }

  if (await tableExists(queryInterface, 'schedule_blocks')) {
    await ensureIndexIfMissing(queryInterface, 'schedule_blocks', ['user_id', 'scheduled_date', 'status']);
    await ensureIndexIfMissing(queryInterface, 'schedule_blocks', ['user_id', 'plan_id', 'scheduled_date']);
    await ensureIndexIfMissing(queryInterface, 'schedule_blocks', ['user_id', 'plan_block_id']);
  }

  if (await tableExists(queryInterface, 'quick_captures')) {
    await ensureIndexIfMissing(queryInterface, 'quick_captures', ['user_id', 'status', 'createdAt']);
    await ensureIndexIfMissing(queryInterface, 'quick_captures', ['user_id', 'linked_type', 'linked_id']);
  }

  if (await tableExists(queryInterface, 'review_entries')) {
    await ensureIndexIfMissing(queryInterface, 'review_entries', ['user_id', 'review_date', 'type']);
  }

  if (await tableExists(queryInterface, 'workspace_pages')) {
    await ensureIndexIfMissing(queryInterface, 'workspace_pages', ['user_id', 'status', 'createdAt']);
    await ensureIndexIfMissing(queryInterface, 'workspace_pages', ['user_id', 'parent_id', 'position']);
  }

  if (await tableExists(queryInterface, 'workspace_blocks')) {
    await ensureIndexIfMissing(queryInterface, 'workspace_blocks', ['page_id', 'createdAt']);
  }

  if (await tableExists(queryInterface, 'workspace_events')) {
    await ensureIndexIfMissing(queryInterface, 'workspace_events', ['user_id', 'createdAt']);
    await ensureIndexIfMissing(queryInterface, 'workspace_events', ['user_id', 'status', 'createdAt']);
  }

  if (await tableExists(queryInterface, 'workspace_ai_conversations')) {
    await ensureIndexIfMissing(queryInterface, 'workspace_ai_conversations', ['user_id', 'status', 'last_message_at']);
  }

  if (await tableExists(queryInterface, 'pomodoro_sessions')) {
    const pomoColumns = await queryInterface.describeTable('pomodoro_sessions');
    await addColumnIfMissing(queryInterface, 'pomodoro_sessions', 'schedule_block_id', {
      type: DataTypes.INTEGER,
      allowNull: true
    }, pomoColumns);
    await ensureIndexIfMissing(queryInterface, 'pomodoro_sessions', ['user_id', 'started_at']);
    await ensureIndexIfMissing(queryInterface, 'pomodoro_sessions', ['user_id', 'updatedAt']);
  }

  if (await tableExists(queryInterface, 'habit_checkins')) {
    await ensureIndexIfMissing(queryInterface, 'habit_checkins', ['habit_id', 'date']);
    await ensureIndexIfMissing(queryInterface, 'habit_checkins', ['habit_id', 'createdAt']);
  }

  if (await tableExists(queryInterface, 'user_social_identities')) {
    await ensureIndexIfMissing(queryInterface, 'user_social_identities', ['user_id', 'provider', 'last_login_at']);
  }
};


const ensureLoginLogTable = async (sequelize) => {
  const queryInterface = sequelize.getQueryInterface();
  if (await tableExists(queryInterface, 'login_logs')) {
    const columns = await queryInterface.describeTable('login_logs').catch(() => ({}));
    await addColumnIfMissing(queryInterface, 'login_logs', 'reason', {
      type: DataTypes.STRING(120), allowNull: true
    }, columns);
    return;
  }
  await queryInterface.createTable('login_logs', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER, allowNull: true },
    provider: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'password' },
    success: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    ip: { type: DataTypes.STRING(80), allowNull: true },
    user_agent: { type: DataTypes.STRING(500), allowNull: true },
    location: { type: DataTypes.STRING(120), allowNull: true },
    reason: { type: DataTypes.STRING(120), allowNull: true },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
  });
  await queryInterface.addIndex('login_logs', ['user_id', 'createdAt']);
};

// 社交新表（S-P1）：生产 sync 只 validate 不建表，这里 force:false 只建缺失表、不 alter 存量
const ensureSocialTables = async () => {
  const socialModels = require('../models/social');
  for (const model of Object.values(socialModels)) {
    await model.sync({ force: false });
  }
};

// sqlite 存量表 ENUM 是 CHECK 约束，扩值需重建表（MySQL 走 MODIFY COLUMN）
const rebuildSqliteTableIfCheckLacks = async (sequelize, table, needle) => {
  if (sequelize.getDialect() !== 'sqlite') return;
  const [rows] = await sequelize.query(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name = ?", { replacements: [table] }
  );
  const ddl = rows?.[0]?.sql || '';
  if (!ddl || ddl.includes(needle)) return;
  const qi = sequelize.getQueryInterface();
  const columns = await qi.describeTable(table);
  const colNames = Object.keys(columns);
  const colList = colNames.map((c) => `\`${c}\``).join(', ');
  // 去掉旧 CHECK 的 DDL：把 CHECK(...) 段整体移除后建新表再搬数据
  const stripped = ddl
    .replace(/CHECK\s*\([^)]*\)/gi, '')
    .replace(new RegExp(`CREATE TABLE (IF NOT EXISTS )?[\`"]?${table}[\`"]?`, 'i'), `CREATE TABLE \`${table}__gp0\``)
    .replace(/,\s*,/g, ',').replace(/,\s*\)/g, ')');
  await sequelize.query(stripped);
  await sequelize.query(`INSERT INTO \`${table}__gp0\` (${colList}) SELECT ${colList} FROM \`${table}\``);
  await sequelize.query(`DROP TABLE \`${table}\``);
  await sequelize.query(`ALTER TABLE \`${table}__gp0\` RENAME TO \`${table}\``);
};

// G-P0 关注模型迁移：加列/扩枚举 + 存量好友→双向关注、待处理申请→单向关注。
// migrated_at 标记保证幂等：迁移后取关不会在重启时被复活；旧表只读保留作回滚。
const ensureSocialFollowSchema = async (sequelize) => {
  const qi = sequelize.getQueryInterface();
  if (await tableExists(qi, 'social_settings')) {
    const cols = await qi.describeTable('social_settings');
    await addColumnIfMissing(qi, 'social_settings', 'privateAccount', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, cols);
    await addColumnIfMissing(qi, 'social_settings', 'followNotifyMuted', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, cols);
    await addColumnIfMissing(qi, 'social_settings', 'profileStreakAudience', { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'mutual' }, cols);
    await addColumnIfMissing(qi, 'social_settings', 'profileWeeklyAudience', { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none' }, cols);
    // G-P2 雷达/成就墙授权列（新表 user_achievements/life_list_items/share_favorites 由 ensureSocialTables sync 建）
    await addColumnIfMissing(qi, 'social_settings', 'profileRadarAudience', { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none' }, cols);
    await addColumnIfMissing(qi, 'social_settings', 'profileAchievementsAudience', { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none' }, cols);
  }
  for (const table of ['friendships', 'friend_requests']) {
    if (await tableExists(qi, table)) {
      const cols = await qi.describeTable(table);
      await addColumnIfMissing(qi, table, 'migrated_at', { type: DataTypes.DATE, allowNull: true }, cols);
    }
  }
  if (isMysqlLike(sequelize)) {
    if (await tableExists(qi, 'habit_visibility')) {
      await sequelize.query("ALTER TABLE `habit_visibility` MODIFY COLUMN `audience` ENUM('friend','room','follower') NOT NULL");
    }
    if (await tableExists(qi, 'share_audiences')) {
      await sequelize.query("ALTER TABLE `share_audiences` MODIFY COLUMN `audience_type` ENUM('friend_all','follower_all','room','user') NOT NULL");
    }
  } else {
    await rebuildSqliteTableIfCheckLacks(sequelize, 'habit_visibility', 'follower');
    await rebuildSqliteTableIfCheckLacks(sequelize, 'share_audiences', 'follower_all');
    if (await tableExists(qi, 'habit_visibility')) {
      await ensureIndexIfMissing(qi, 'habit_visibility', ['habit_id', 'audience'], { unique: true });
      await ensureIndexIfMissing(qi, 'habit_visibility', ['user_id', 'audience']);
    }
    if (await tableExists(qi, 'share_audiences')) {
      await ensureIndexIfMissing(qi, 'share_audiences', ['share_id']);
      await ensureIndexIfMissing(qi, 'share_audiences', ['audience_type', 'audience_id']);
    }
  }

  // G-P1：模板导入 source 标记列（habits/schedule_blocks/shares）+ reports 扩 template/message
  for (const table of ['habits', 'schedule_blocks', 'shares']) {
    if (await tableExists(qi, table)) {
      const cols = await qi.describeTable(table);
      await addColumnIfMissing(qi, table, 'source_template_id', { type: DataTypes.INTEGER, allowNull: true }, cols);
      await addColumnIfMissing(qi, table, 'source_author_id', { type: DataTypes.INTEGER, allowNull: true }, cols);
    }
  }
  if (isMysqlLike(sequelize)) {
    if (await tableExists(qi, 'reports')) {
      await sequelize.query("ALTER TABLE `reports` MODIFY COLUMN `target_type` ENUM('share','comment','room','user','template','message') NOT NULL");
    }
  } else {
    await rebuildSqliteTableIfCheckLacks(sequelize, 'reports', 'template');
    if (await tableExists(qi, 'reports')) {
      await ensureIndexIfMissing(qi, 'reports', ['status', 'createdAt']);
      await ensureIndexIfMissing(qi, 'reports', ['reporter_id', 'target_type', 'target_id']);
    }
  }

  const { Follow, Friendship, FriendRequest, UserBlock } = require('../models/social');
  const { Op } = require('sequelize');
  const blocked = new Set(
    (await UserBlock.findAll({ attributes: ['blocker_id', 'blocked_id'] }))
      .flatMap((b) => [`${b.blocker_id}:${b.blocked_id}`, `${b.blocked_id}:${b.blocker_id}`])
  );
  const ensureFollowRow = async (followerId, followeeId, source) => {
    if (!followerId || !followeeId || followerId === followeeId) return;
    if (blocked.has(`${followerId}:${followeeId}`)) return;
    const [row] = await Follow.findOrCreate({
      where: { follower_id: followerId, followee_id: followeeId },
      defaults: { follower_id: followerId, followee_id: followeeId, status: 'active', source }
    });
    if (row.status !== 'active' && !row.cooldown_until) { row.status = 'active'; row.source = source; await row.save(); }
  };
  const legacyFriends = await Friendship.findAll({ where: { status: 'active', migrated_at: null } });
  for (const f of legacyFriends) {
    await ensureFollowRow(f.user_low_id, f.user_high_id, 'migrated_friend');
    await ensureFollowRow(f.user_high_id, f.user_low_id, 'migrated_friend');
    f.migrated_at = new Date(); await f.save();
  }
  const legacyRequests = await FriendRequest.findAll({
    where: { status: 'pending', migrated_at: null, [Op.or]: [{ expire_at: null }, { expire_at: { [Op.gt]: new Date() } }] }
  });
  for (const r of legacyRequests) {
    await ensureFollowRow(r.from_id, r.to_id, 'migrated_request');
    r.migrated_at = new Date(); await r.save();
  }
  // 已过期/已处理但未标记的旧申请也打标记，避免以后被误迁移
  await FriendRequest.update({ migrated_at: new Date() }, { where: { migrated_at: null, status: { [Op.ne]: 'pending' } } });
  await Friendship.update({ migrated_at: new Date() }, { where: { migrated_at: null, status: { [Op.ne]: 'active' } } });
};

// v1.8.5 私聊语音消息：messages 存量表加音频/转写缓存列（新装由 model sync 建全）
const ensureMessageVoiceSchema = async (sequelize) => {
  const qi = sequelize.getQueryInterface();
  if (!(await tableExists(qi, 'messages'))) return;
  const cols = await qi.describeTable('messages');
  await addColumnIfMissing(qi, 'messages', 'audio_storage', { type: DataTypes.STRING(20), allowNull: true }, cols);
  await addColumnIfMissing(qi, 'messages', 'audio_key', { type: DataTypes.STRING(500), allowNull: true }, cols);
  await addColumnIfMissing(qi, 'messages', 'audio_mime', { type: DataTypes.STRING(80), allowNull: true }, cols);
  await addColumnIfMissing(qi, 'messages', 'audio_size', { type: DataTypes.INTEGER, allowNull: true }, cols);
  await addColumnIfMissing(qi, 'messages', 'duration_sec', { type: DataTypes.INTEGER, allowNull: true }, cols);
  await addColumnIfMissing(qi, 'messages', 'transcript', { type: DataTypes.TEXT, allowNull: true }, cols);
  await addColumnIfMissing(qi, 'messages', 'transcript_status', { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'none' }, cols);
  await addColumnIfMissing(qi, 'messages', 'transcript_at', { type: DataTypes.DATE, allowNull: true }, cols);
};

const ensureSchema = async (sequelize) => {
  await ensurePlanSchema(sequelize);
  await ensureHabitSchema(sequelize);
  await ensureNotificationSchema(sequelize);
  await ensureAuthSchema(sequelize);
  await ensureSocialIdentityTables(sequelize);
  await ensureLoginLogTable(sequelize);
  await ensureSocialIdentitySchema(sequelize);
  await ensurePlanAiTaskTables(sequelize);
  await ensureWorkspaceTables(sequelize);
  await ensureEditorTables(sequelize);
  await ensureAiConversationTables(sequelize);
  await ensureBootstrapSnapshotTables(sequelize);
  await ensureArchiveTables(sequelize);
  await ensureSocialTables();
  await ensureMessageVoiceSchema(sequelize);
  await ensureSocialFollowSchema(sequelize);
  await ensurePerformanceIndexes(sequelize);
};

module.exports = { ensureSchema };