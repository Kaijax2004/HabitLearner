const { Op } = require('sequelize');
const { WorkspaceBootstrapSnapshot } = require('../models');
const { remember, userPrefix } = require('./cache');

const DEFAULT_BOOTSTRAP_TTL_MS = Math.max(15000, Number(process.env.BOOTSTRAP_SNAPSHOT_TTL_MS || 120000));

const serialize = (record) => (typeof record?.toJSON === 'function' ? record.toJSON() : record);

const normalizeScope = (scope) => String(scope || '').trim().slice(0, 64);
const normalizeScopeKey = (scopeKey) => String(scopeKey || 'default').trim().slice(0, 191) || 'default';

const bootstrapCacheKey = (userId, scope, scopeKey) => `${userPrefix(userId)}bootstrap:${scope}:${scopeKey}`;

const isSnapshotValid = (snapshot) => {
  if (!snapshot) return false;
  if (!snapshot.expires_at) return true;
  const expiresAt = new Date(snapshot.expires_at);
  if (Number.isNaN(expiresAt.getTime())) return false;
  return expiresAt.getTime() > Date.now();
};

const loadBootstrapSnapshot = async ({
  userId,
  scope,
  scopeKey = 'default',
  loader,
  ttlMs = DEFAULT_BOOTSTRAP_TTL_MS
}) => {
  const normalizedScope = normalizeScope(scope);
  if (!normalizedScope) {
    throw new Error('bootstrap scope is required');
  }

  const normalizedScopeKey = normalizeScopeKey(scopeKey);
  const cacheKey = bootstrapCacheKey(userId, normalizedScope, normalizedScopeKey);

  return remember(cacheKey, async () => {
    const existing = await WorkspaceBootstrapSnapshot.findOne({
      where: {
        user_id: userId,
        scope: normalizedScope,
        scope_key: normalizedScopeKey
      }
    });

    if (isSnapshotValid(existing)) {
      return serialize(existing.payload);
    }

    const payload = await loader();
    const expiresAt = new Date(Date.now() + ttlMs);
    const defaults = {
      user_id: userId,
      scope: normalizedScope,
      scope_key: normalizedScopeKey,
      version: 1,
      payload,
      expires_at: expiresAt
    };

    const [record, created] = await WorkspaceBootstrapSnapshot.findOrCreate({
      where: {
        user_id: userId,
        scope: normalizedScope,
        scope_key: normalizedScopeKey
      },
      defaults
    });

    if (created) {
      return payload;
    }

    record.version = Number(record.version || 0) + 1;
    record.payload = payload;
    record.expires_at = expiresAt;
    await record.save();
    return payload;
  }, ttlMs);
};

const invalidateBootstrapSnapshots = async (userId, scopes = null) => {
  if (!userId) return;

  const where = { user_id: userId };
  if (Array.isArray(scopes) && scopes.length) {
    where.scope = { [Op.in]: scopes.map(normalizeScope).filter(Boolean) };
  }

  await WorkspaceBootstrapSnapshot.update(
    { expires_at: new Date(0) },
    { where }
  );
};

module.exports = {
  DEFAULT_BOOTSTRAP_TTL_MS,
  bootstrapCacheKey,
  loadBootstrapSnapshot,
  invalidateBootstrapSnapshots
};
