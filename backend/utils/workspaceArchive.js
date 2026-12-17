const { Op } = require('sequelize');
const {
  sequelize,
  WorkspaceEvent,
  WorkspaceAiConversation,
  WorkspaceArchiveRecord
} = require('../models');

const DEFAULT_RETENTION_DAYS = Math.max(30, Number(process.env.WORKSPACE_ARCHIVE_RETENTION_DAYS || 180));

const serialize = (record) => (typeof record?.toJSON === 'function' ? record.toJSON() : record);

const daysToMs = (days) => Math.max(1, Number(days) || DEFAULT_RETENTION_DAYS) * 24 * 60 * 60 * 1000;

const buildCutoff = (before, retentionDays) => {
  if (before) {
    const date = new Date(before);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return new Date(Date.now() - daysToMs(retentionDays));
};

const archiveWorkspaceHistory = async ({
  userId = null,
  before = null,
  retentionDays = DEFAULT_RETENTION_DAYS,
  reason = 'retention_policy',
  dryRun = false
} = {}) => {
  const cutoff = buildCutoff(before, retentionDays);
  const eventWhere = { createdAt: { [Op.lt]: cutoff } };
  const conversationWhere = {
    createdAt: { [Op.lt]: cutoff },
    status: 'archived'
  };

  if (userId) {
    eventWhere.user_id = userId;
    conversationWhere.user_id = userId;
  }

  const [events, conversations] = await Promise.all([
    WorkspaceEvent.findAll({
      where: eventWhere,
      order: [['createdAt', 'ASC']],
      limit: 500
    }),
    WorkspaceAiConversation.findAll({
      where: conversationWhere,
      order: [['createdAt', 'ASC']],
      limit: 200
    })
  ]);

  const archiveRows = [
    ...events.map((item) => ({
      user_id: item.user_id,
      archive_scope: 'workspace_event',
      source_table: 'workspace_events',
      source_id: item.id,
      archive_reason: reason,
      retention_days: Number(retentionDays) || DEFAULT_RETENTION_DAYS,
      payload: serialize(item)
    })),
    ...conversations.map((item) => ({
      user_id: item.user_id,
      archive_scope: 'workspace_ai_conversation',
      source_table: 'workspace_ai_conversations',
      source_id: item.id,
      archive_reason: reason,
      retention_days: Number(retentionDays) || DEFAULT_RETENTION_DAYS,
      payload: serialize(item)
    }))
  ];

  if (dryRun) {
    return {
      cutoff,
      retentionDays: Number(retentionDays) || DEFAULT_RETENTION_DAYS,
      archivedCount: archiveRows.length,
      sample: archiveRows.slice(0, 5)
    };
  }

  if (!archiveRows.length) {
    return {
      cutoff,
      retentionDays: Number(retentionDays) || DEFAULT_RETENTION_DAYS,
      archivedCount: 0
    };
  }

  return sequelize.transaction(async (transaction) => {
    await WorkspaceArchiveRecord.bulkCreate(archiveRows, { transaction, ignoreDuplicates: true });

    if (events.length) {
      await WorkspaceEvent.destroy({
        where: { id: { [Op.in]: events.map((item) => item.id) } },
        transaction
      });
    }

    if (conversations.length) {
      await WorkspaceAiConversation.destroy({
        where: { id: { [Op.in]: conversations.map((item) => item.id) } },
        transaction
      });
    }

    return {
      cutoff,
      retentionDays: Number(retentionDays) || DEFAULT_RETENTION_DAYS,
      archivedCount: archiveRows.length
    };
  });
};

module.exports = {
  DEFAULT_RETENTION_DAYS,
  archiveWorkspaceHistory
};
