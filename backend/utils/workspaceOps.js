const {
  WorkspaceState,
  WorkspaceEvent
} = require('../models');
const { invalidateUserCache } = require('./cache');

const serialize = (record) => (typeof record?.toJSON === 'function' ? record.toJSON() : record);

const createMutationId = (prefix = 'server') => (
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
);

const ensureWorkspaceState = async (userId, options = {}) => {
  const [state] = await WorkspaceState.findOrCreate({
    where: { user_id: userId },
    defaults: {
      user_id: userId,
      version: 1,
      summary: options.summary || {}
    }
  });
  return state;
};

const getWorkspaceStateSnapshot = async (userId) => {
  const state = await ensureWorkspaceState(userId);
  return serialize(state);
};

const recordWorkspaceEvent = async ({
  userId,
  clientMutationId,
  expectedVersion,
  eventType = 'workspace.mutation',
  entityType = 'workspace',
  entityId = null,
  action = 'update',
  riskLevel = 'low',
  before = null,
  after = null,
  payload = {},
  status = 'applied',
  metadata = {}
}) => {
  const state = await ensureWorkspaceState(userId);
  const mutationId = String(clientMutationId || createMutationId(action)).slice(0, 120);

  const existing = await WorkspaceEvent.findOne({
    where: {
      user_id: userId,
      client_mutation_id: mutationId
    }
  });
  if (existing) {
    return {
      state,
      event: existing,
      duplicate: true,
      version: state.version
    };
  }

  if (
    expectedVersion !== undefined &&
    expectedVersion !== null &&
    Number(expectedVersion) !== Number(state.version)
  ) {
    const error = new Error('工作台状态已更新，请刷新后重试。');
    error.statusCode = 409;
    error.code = 'workspace_version_conflict';
    error.currentVersion = state.version;
    throw error;
  }

  const nextVersion = Number(state.version || 1) + 1;
  const event = await WorkspaceEvent.create({
    user_id: userId,
    version: nextVersion,
    client_mutation_id: mutationId,
    event_type: eventType,
    entity_type: entityType,
    entity_id: entityId,
    action,
    risk_level: ['low', 'medium', 'high'].includes(riskLevel) ? riskLevel : 'low',
    before_snapshot: before ? serialize(before) : null,
    after_snapshot: after ? serialize(after) : null,
    payload: payload && typeof payload === 'object' ? payload : {},
    status: ['applied', 'rolled_back', 'failed'].includes(status) ? status : 'applied',
    metadata: metadata && typeof metadata === 'object' ? metadata : {}
  });

  state.version = nextVersion;
  state.last_event_id = event.id;
  state.summary = {
    ...(state.summary || {}),
    lastAction: action,
    lastEntityType: entityType,
    lastEntityId: entityId,
    lastMutationAt: new Date().toISOString()
  };
  await state.save();
  invalidateUserCache(userId);

  return {
    state,
    event,
    duplicate: false,
    version: nextVersion
  };
};

module.exports = {
  createMutationId,
  ensureWorkspaceState,
  getWorkspaceStateSnapshot,
  recordWorkspaceEvent,
  serialize
};


