#!/usr/bin/env node
// 冲突不丢字（一期）验证：纯函数 + editor/records/plan 三个 controller
// 的冲突路径（mock 模型，不连数据库）。运行：node backend/scripts/test-save-conflict.js
const assert = require('assert');
const path = require('path');

let passed = 0;
const check = (name, fn) => Promise.resolve()
  .then(fn)
  .then(() => { passed += 1; console.log(`ok - ${name}`); })
  .catch((error) => { console.error(`FAIL - ${name}`); throw error; });

// ---------- 纯函数 ----------
const {
  isStaleUpdatedAt,
  parseSaveBaseline,
  recordSyncToken
} = require('../utils/saveConflict');

// ---------- mock 模型（在 require controller 前注入 require cache） ----------
const state = {
  page: null,
  block: null,
  plan: null,
  blocks: [],
  blockUpdateAffected: 1
};
const fakePage = () => ({
  id: 7,
  user_id: 1,
  title: '对方标题',
  icon: null,
  slug: null,
  page_type: 'note',
  pinned: false,
  status: 'active',
  source_plan_id: null,
  properties: {},
  updatedAt: new Date('2026-12-21T10:00:05.000Z'),
  createdAt: new Date('2026-12-20T10:00:00.000Z'),
  async save() { this.updatedAt = new Date('2026-12-21T10:00:09.500Z'); return this; },
  toJSON() { const { save, toJSON, ...rest } = this; return { ...rest }; }
});
const fakeBlock = () => ({
  id: 11,
  page_id: 7,
  legacy_block_id: null,
  parent_id: null,
  type: 'text',
  content: { text: '对方写的', html: '', document: null },
  position: 1,
  version: 3,
  updatedAt: new Date('2026-12-21T10:00:05.000Z'),
  async save() { return this; },
  toJSON() { const { save, toJSON, ...rest } = this; return { ...rest }; }
});

const modelsMock = {
  sequelize: {
    transaction: async (cb) => cb({ LOCK: { UPDATE: 'UPDATE' } }),
    fn: () => {},
    col: () => {}
  },
  Op: undefined,
  Plan: {
    findOne: async () => state.plan,
    update: async () => [1],
    create: async () => ({ id: 99 })
  },
  PlanBlock: { findByPk: async () => null, create: async () => ({ id: 1 }), destroy: async () => 0 },
  QuickCapture: {},
  ReviewCard: {},
  WorkspaceBlock: {
    findOne: async (options) => {
      if (options?.where?.id) return state.block;
      return state.blocks[state.blocks.length - 1] || null;
    },
    findAll: async () => state.blocks,
    create: async (values) => ({ id: 100 + state.blocks.length, ...values, toJSON() { return { ...this }; } }),
    destroy: async () => 1,
    update: async (values) => {
      if (state.blockUpdateAffected) Object.assign(state.block, values);
      return [state.blockUpdateAffected];
    }
  },
  WorkspacePage: {
    findOne: async () => state.page,
    findAll: async () => [],
    update: async () => [1]
  },
  WorkspaceProperty: {},
  WorkspaceDatabaseView: {},
  ScheduleBlock: {}
};

const inject = (relative, exports) => {
  const resolved = require.resolve(path.join(__dirname, relative));
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
};
inject('../models/index.js', modelsMock);
inject('../utils/cache.js', { invalidateUserCache: () => {} });
inject('../utils/aiSupply.js', { generateJson: async () => ({ data: {} }) });
inject('../utils/bootstrapSnapshots.js', { loadBootstrapSnapshot: async ({ loader }) => loader() });

// 无 node_modules 环境下 mock 第三方包（controller 只用 Op / moment 占位）
const Module = require('module');
const originalLoad = Module._load;
Module._load = function (request, ...args) {
  if (request === 'sequelize') return { Op: { in: Symbol('in'), or: Symbol('or') } };
  if (request === 'moment') return () => ({ format: () => '' });
  return originalLoad.call(this, request, ...args);
};

const editorController = require('../controllers/editorController');
const recordsController = require('../controllers/recordsController');
const planController = require('../controllers/planController');

const mockRes = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; }
});
const call = async (handler, { params = {}, body = {}, userId = 1 } = {}) => {
  const res = mockRes();
  let nextError = null;
  await handler({ params, body, userId, query: {} }, res, (error) => { nextError = error; });
  if (nextError) throw nextError;
  return res;
};

(async () => {
  await check('isStaleUpdatedAt: 无基线/坏基线不误报', () => {
    assert.strictEqual(isStaleUpdatedAt(undefined, '2026-12-21T10:00:05Z'), false);
    assert.strictEqual(isStaleUpdatedAt('not-a-date', '2026-12-21T10:00:05Z'), false);
  });
  await check('isStaleUpdatedAt: 同秒毫秒差不误报，跨秒判过期', () => {
    assert.strictEqual(isStaleUpdatedAt('2026-12-21T10:00:05.500Z', '2026-12-21T10:00:05.000Z'), false);
    assert.strictEqual(isStaleUpdatedAt('2026-12-21T10:00:05.000Z', '2026-12-21T10:00:06.000Z'), true);
  });
  await check('parseSaveBaseline: 别名与 force', () => {
    const parsed = parseSaveBaseline({ base_updated_at: 'x', sync_token: 'y', baseVersion: 2, force: true });
    assert.deepStrictEqual(parsed, { force: true, baseUpdatedAt: 'x', baseSyncToken: 'y', expectedVersion: 2 });
  });
  await check('recordSyncToken: 块版本变化指纹变化', () => {
    const page = { updatedAt: '2026-12-21T10:00:05Z' };
    const a = recordSyncToken(page, [{ version: 1, updatedAt: '2026-12-21T10:00:05Z' }]);
    const b = recordSyncToken(page, [{ version: 2, updatedAt: '2026-12-21T10:00:05Z' }]);
    assert.notStrictEqual(a, b);
  });

  // ---------- editor 块 ----------
  await check('块保存: expectedVersion 过期 → 409 + 对方版', async () => {
    state.block = fakeBlock();
    const res = await call(editorController.updateBlock, {
      params: { id: 11 },
      body: { content: { text: '我写的' }, expectedVersion: 2 }
    });
    assert.strictEqual(res.statusCode, 409);
    assert.strictEqual(res.body.code, 'EDITOR_VERSION_CONFLICT');
    assert.strictEqual(res.body.data.server.content.text, '对方写的');
    assert.strictEqual(res.body.data.server.version, 3);
  });
  await check('块保存: 不带基线旧客户端直接成功（不误报）', async () => {
    state.block = fakeBlock();
    const res = await call(editorController.updateBlock, {
      params: { id: 11 },
      body: { content: { text: '旧客户端写的' } }
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(state.block.version, 4);
  });
  await check('块保存: 基线匹配走原子更新 version+1', async () => {
    state.block = fakeBlock();
    state.blockUpdateAffected = 1;
    const res = await call(editorController.updateBlock, {
      params: { id: 11 },
      body: { content: { text: '我写的' }, expectedVersion: 3 }
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.data.version, 4);
  });
  await check('块保存: 原子更新 0 行（并发抢先）→ 409', async () => {
    state.block = fakeBlock();
    state.blockUpdateAffected = 0;
    const res = await call(editorController.updateBlock, {
      params: { id: 11 },
      body: { content: { text: '我写的' }, expectedVersion: 3 }
    });
    assert.strictEqual(res.statusCode, 409);
    state.blockUpdateAffected = 1;
  });
  await check('块保存: 内容与服务端一致不误报', async () => {
    state.block = fakeBlock();
    const res = await call(editorController.updateBlock, {
      params: { id: 11 },
      body: { content: { text: '对方写的', html: '', document: null }, expectedVersion: 2 }
    });
    assert.strictEqual(res.statusCode, 200);
  });
  await check('块保存: force 保留我的覆盖', async () => {
    state.block = fakeBlock();
    const res = await call(editorController.updateBlock, {
      params: { id: 11 },
      body: { content: { text: '保留我的' }, expectedVersion: 2, force: true }
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(state.block.content.text, '保留我的');
  });

  // ---------- editor 页标题 ----------
  await check('页标题: baseUpdatedAt 过期 → 409 + 对方版', async () => {
    state.page = fakePage();
    const res = await call(editorController.updatePage, {
      params: { id: 7 },
      body: { title: '我的标题', baseUpdatedAt: '2026-12-21T10:00:01.000Z' }
    });
    assert.strictEqual(res.statusCode, 409);
    assert.strictEqual(res.body.code, 'EDITOR_PAGE_CONFLICT');
    assert.strictEqual(res.body.data.server.title, '对方标题');
  });
  await check('页标题: 不带基线旧客户端成功', async () => {
    state.page = fakePage();
    const res = await call(editorController.updatePage, {
      params: { id: 7 },
      body: { title: '旧客户端标题' }
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(state.page.title, '旧客户端标题');
  });

  // ---------- records 全量 ----------
  await check('记录全量: baseSyncToken 不一致 → 409 + 对方版 blocks/sync_token', async () => {
    state.page = fakePage();
    state.blocks = [fakeBlock()];
    const res = await call(recordsController.updateRecord, {
      params: { id: 7 },
      body: { title: '我的标题', blocks: [{ type: 'text', content: { text: '我写的' } }], baseSyncToken: 'v1:0:1:1:0' }
    });
    assert.strictEqual(res.statusCode, 409);
    assert.strictEqual(res.body.code, 'RECORD_CONFLICT');
    assert.strictEqual(res.body.data.server.blocks[0].content.text, '对方写的');
    assert.ok(res.body.data.server.sync_token.startsWith('v1:'));
  });
  await check('记录全量: 不带基线旧客户端成功', async () => {
    state.page = fakePage();
    state.blocks = [fakeBlock()];
    const res = await call(recordsController.updateRecord, {
      params: { id: 7 },
      body: { title: '旧客户端标题' }
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(state.page.title, '旧客户端标题');
    assert.ok(res.body.data.sync_token);
  });
  await check('记录: 只改 pinned 带旧基线也不冲突', async () => {
    state.page = fakePage();
    state.blocks = [fakeBlock()];
    const res = await call(recordsController.updateRecord, {
      params: { id: 7 },
      body: { pinned: true, baseSyncToken: 'v1:0:0:0:0' }
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(state.page.pinned, true);
  });
  await check('记录全量: 带对方 sync_token 重发（保留我的）成功', async () => {
    state.page = fakePage();
    state.blocks = [fakeBlock()];
    const token = recordSyncToken(state.page, state.blocks);
    const res = await call(recordsController.updateRecord, {
      params: { id: 7 },
      body: { title: '保留我的', baseSyncToken: token }
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(state.page.title, '保留我的');
  });

  // ---------- plan 元信息 ----------
  await check('计划信息: baseUpdatedAt 过期 → 409 + 对方版', async () => {
    state.plan = {
      id: 5, user_id: 1, title: '对方计划', status: 'in_progress', priority: 'high',
      type: 'project', custom_type_name: null, due_date: null,
      updatedAt: new Date('2026-12-21T10:00:05.000Z'),
      toJSON() { const { toJSON, ...rest } = this; return { ...rest }; }
    };
    const res = await call(planController.updatePlan, {
      params: { id: 5 },
      body: { title: '我的计划', status: 'in_progress', priority: 'high', baseUpdatedAt: '2026-12-21T10:00:01.000Z' }
    });
    assert.strictEqual(res.statusCode, 409);
    assert.strictEqual(res.body.code, 'PLAN_CONFLICT');
    assert.strictEqual(res.body.data.server.title, '对方计划');
  });

  // ---------- 前端合并/文案（ESM 纯函数） ----------
  const frontend = await import(path.join(__dirname, '../../frontend/src/utils/saveConflict.js'));
  await check('前端文案: 已保存 HH:mm / 保存中… / 离线，联网自动同步', () => {
    assert.strictEqual(frontend.saveStatusText('saved', new Date(2026, 11, 21, 14, 5)), '已保存 14:05');
    assert.strictEqual(frontend.saveStatusText('saving'), '保存中…');
    assert.strictEqual(frontend.saveStatusText('offline'), '离线，联网自动同步');
    assert.strictEqual(frontend.saveStatusText('conflict'), '有冲突，待选择');
  });
  await check('前端合并: 单块两边行都不丢', () => {
    const merged = frontend.mergeBlockContent({ text: '共同行\n我的行' }, { text: '共同行\n对方行' });
    assert.strictEqual(merged.text, '共同行\n对方行\n我的行');
  });
  await check('前端合并: 整页按块取新+只在一边的块保留', () => {
    const server = [
      { id: 1, type: 'text', content: { text: '对方改的' }, version: 3, updatedAt: '2026-12-21T10:00:05Z' },
      { id: 2, type: 'text', content: { text: '对方新增' }, version: 1, updatedAt: '2026-12-21T10:00:05Z' }
    ];
    const mine = [
      { id: 1, type: 'text', content: { text: '我改的' }, version: 2, updatedAt: '2026-12-21T10:00:01Z' },
      { id: 3, type: 'text', content: { text: '我新增' }, version: 1, updatedAt: '2026-12-21T10:00:01Z' }
    ];
    const texts = frontend.mergeBlocksByNewer(mine, server).map((b) => frontend.blockTextOf(b));
    assert.ok(texts.some((t) => t.includes('对方改的') && t.includes('我改的')));
    assert.ok(texts.includes('对方新增'));
    assert.ok(texts.includes('我新增'));
  });
  await check('前端解析: 409 details.data.server', () => {
    const server = frontend.conflictServerOf({
      success: false, code: 'EDITOR_VERSION_CONFLICT',
      details: { data: { conflict: true, server: { id: 11, version: 3 } } }
    });
    assert.strictEqual(server.version, 3);
    assert.strictEqual(frontend.conflictServerOf({ success: true }), null);
  });

  console.log(`\n全部通过：${passed} 项`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
