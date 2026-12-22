// 对外只读 API + MCP：令牌鉴权，写操作只生成提案（用户确认闸）
const express = require('express');
const router = express.Router();
const p2 = require('../controllers/p2Controller');
const mcpController = require('../controllers/mcpController');

router.use(p2.authApiToken);
router.get('/open/v1/search', p2.openSearch);
router.get('/open/v1/habits', p2.openList('habits'));
router.get('/open/v1/captures', p2.openList('captures'));
router.get('/open/v1/records', p2.openList('records'));
router.get('/open/v1/review-cards/due', p2.openList('review-cards/due'));
router.post('/open/v1/captures/propose', p2.openProposeCapture);
router.post('/mcp', mcpController.mcp);

module.exports = router;
