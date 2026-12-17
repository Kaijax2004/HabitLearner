// Node 18+ ships a global fetch; keep this wrapper so callers share one import site.
const fetchCompat = async (...args) => {
  if (typeof globalThis.fetch !== 'function') {
    throw new Error('Global fetch is unavailable. HabitLearner API requires Node.js 18 or newer.');
  }
  return globalThis.fetch(...args);
};

module.exports = fetchCompat;
