// 冲突不丢字（一期）：保存基线比对的纯函数，editor / records / plans 共用。
//
// 合同（兼容旧客户端）：
// - 不带基线（或 force=true）→ 不做冲突检查，行为与旧版一致，绝不误报。
// - 块保存带 expectedVersion（别名 baseVersion）→ 与 WorkspaceBlock.version 比对。
// - 页/计划保存带 baseUpdatedAt（别名 base_updated_at / expectedUpdatedAt）
//   → 与服务端 updatedAt 比对；服务端更新（到秒）则冲突。
// - 记录全量保存带 baseSyncToken（别名 base_sync_token / syncToken，取自
//   GET records 返回的 sync_token）→ 页 updatedAt + 块数/块版本和/块最新
//   updatedAt 的复合指纹，任一端改过正文都会变。
// - 冲突统一返回 HTTP 409，body.data.server 为对方版数据，客户端三选：
//   看对方版 / 保留我的（带对方版基线或 force 重发）/ 合并后带对方版基线重发。
//
// 为什么按秒比对 updatedAt：MySQL DATETIME 默认截断毫秒，保存响应里的
// updatedAt（内存值，带毫秒）与落库后读回的值（整秒）可能差 <1s；按秒
// 取整后「自己刚存的基线」不会误报，代价是同一秒内的标题级并发改动
// 检不出——正文由块 version 兜底，不受此影响。

const toMs = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  const ms = typeof value === 'number' ? value : Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
};

const floorSecond = (ms) => Math.floor(ms / 1000);

// 基线是否已过期：无基线 / 基线不可解析 → false（不误报）；
// 服务端整秒严格大于基线整秒 → true。
const isStaleUpdatedAt = (baseUpdatedAt, currentUpdatedAt) => {
  const base = toMs(baseUpdatedAt);
  const current = toMs(currentUpdatedAt);
  if (base === null || current === null) return false;
  return floorSecond(current) > floorSecond(base);
};

const pickFirst = (body, keys) => {
  for (const key of keys) {
    if (body && body[key] !== undefined && body[key] !== null && body[key] !== '') return body[key];
  }
  return undefined;
};

// 从请求体提取基线；force 表示「保留我的」显式覆盖，跳过检查。
const parseSaveBaseline = (body = {}) => ({
  force: body.force === true || body.force_overwrite === true || body.forceOverwrite === true,
  baseUpdatedAt: pickFirst(body, ['baseUpdatedAt', 'base_updated_at', 'expectedUpdatedAt', 'expected_updated_at']),
  baseSyncToken: pickFirst(body, ['baseSyncToken', 'base_sync_token', 'syncToken', 'sync_token']),
  expectedVersion: pickFirst(body, ['expectedVersion', 'expected_version', 'baseVersion', 'base_version'])
});

const blockVersionOf = (block) => {
  const version = Number(block?.version);
  return Number.isFinite(version) ? version : 1;
};

// 记录同步指纹：页 updatedAt（整秒）+ 块数 + 块 version 之和 + 块最新
// updatedAt（整秒）。块增删改、重排（version+1）都会改变指纹。
const recordSyncToken = (page, blocks = []) => {
  const pageMs = toMs(page?.updatedAt ?? page?.updated_at) || 0;
  const list = Array.isArray(blocks) ? blocks : [];
  const versionSum = list.reduce((sum, block) => sum + blockVersionOf(block), 0);
  const maxBlockMs = list.reduce((max, block) => {
    const ms = toMs(block?.updatedAt ?? block?.updated_at) || 0;
    return Math.max(max, ms);
  }, 0);
  return `v1:${floorSecond(pageMs)}:${list.length}:${versionSum}:${floorSecond(maxBlockMs)}`;
};

// 409 响应体：data.server = 对方版（页面/块/计划），data 里同时回基线信息，
// 客户端「保留我的/合并」时把 server 的 version/updatedAt/sync_token
// 作为新基线重发即可，不必再拉一次。
const conflictBody = ({ code, message, server, baseUpdatedAt, baseSyncToken, expectedVersion }) => ({
  success: false,
  error: message || '内容已被其他设备修改，请选择保留哪一版',
  code: code || 'SAVE_CONFLICT',
  data: {
    conflict: true,
    server,
    ...(baseUpdatedAt !== undefined ? { baseUpdatedAt } : {}),
    ...(baseSyncToken !== undefined ? { baseSyncToken } : {}),
    ...(expectedVersion !== undefined ? { expectedVersion } : {})
  }
});

const sendConflict = (res, options) => res.status(409).json(conflictBody(options));

module.exports = {
  toMs,
  isStaleUpdatedAt,
  parseSaveBaseline,
  recordSyncToken,
  conflictBody,
  sendConflict
};
