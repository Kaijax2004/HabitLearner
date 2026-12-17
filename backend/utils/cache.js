const Logger = require('./logger');

const DEFAULT_TTL_MS = Math.max(0, Number(process.env.CACHE_TTL_MS || 30000));
const MAX_ITEMS = Math.max(50, Number(process.env.CACHE_MAX_ITEMS || 500));
const store = new Map();
const pending = new Map();

const now = () => Date.now();

const get = (key) => {
  const item = store.get(key);
  if (!item) return null;
  if (item.expiresAt <= now()) {
    store.delete(key);
    return null;
  }
  return item.value;
};

const set = (key, value, ttlMs = DEFAULT_TTL_MS) => {
  if (!ttlMs) return value;
  if (store.size >= MAX_ITEMS) store.delete(store.keys().next().value);
  store.set(key, { value, expiresAt: now() + ttlMs });
  return value;
};

const delPrefix = (prefix) => {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
};

const userPrefix = (userId) => `u:${userId}:`;

const invalidateUserCache = (userId) => {
  if (!userId) return;
  delPrefix(userPrefix(userId));
  try {
    const { invalidateBootstrapSnapshots } = require('./bootstrapSnapshots');
    void invalidateBootstrapSnapshots(userId).catch(() => {});
  } catch (_error) {
    // Bootstrap snapshot invalidation is best-effort and must never block writes.
  }
};

const remember = async (key, loader, ttlMs = DEFAULT_TTL_MS) => {
  const cached = get(key);
  if (cached !== null) return cached;
  if (pending.has(key)) return pending.get(key);

  const promise = Promise.resolve()
    .then(loader)
    .then((value) => set(key, value, ttlMs))
    .finally(() => pending.delete(key));

  pending.set(key, promise);
  return promise;
};

const describeCache = () => ({
  type: 'memory',
  ttlMs: DEFAULT_TTL_MS,
  items: store.size,
  pending: pending.size
});

if (process.env.REDIS_URL) {
  Logger.warn('REDIS_URL is configured but no Redis client is installed; using in-process cache until redis dependency is added.');
}

module.exports = {
  get,
  set,
  delPrefix,
  userPrefix,
  invalidateUserCache,
  remember,
  describeCache
};
