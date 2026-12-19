// 社交 UGC 内容过滤（合规四件套之「过滤」）：敏感词 + 联系方式引流模式。
// 所有自由文本（房间名/习惯名/申请附言/评论/分享标题正文/自述）发布前过这里。
// 命中返回拦截原因（只给类别，不回显命中词，避免被用来试探词表）。

const BANNED_WORDS = [
// 广告引流 / 诈骗
{ category: '广告引流', words: ['刷单', '刷流水', '兼职日结', '日结兼职', '稳赚不赔', '带你赚钱', '私聊赚钱', '跑分', '洗钱', '套现', '代刷', '刷信誉', '加我微信', '加微信', '加我好友赚钱', '扫码领钱', '免费领取现金', '博彩', '赌场', '彩票代购', '代开发票', '办证', '刻章']},
// 违规内容
{ category: '违规内容', words: ['色情', '裸聊', '约炮', '成人视频', '色情直播', '枪支', '毒品', '冰毒', '海洛因', '代孕', '出售账号', '卖号']},
// 辱骂
{ category: '辱骂内容', words: ['傻逼', '操你妈', '去死吧', '贱人']}
];

// 联系方式 / 外链引流模式（在原文上匹配，保留数字结构）
const PATTERNS = [
{ category: '联系方式引流', re: /(微信号|微信|vx|v信|薇信|威信)\s*[:：]?\s*[a-zA-Z][a-zA-Z0-9_-]{4,}/i},
{ category: '联系方式引流', re: /(qq号?|扣扣)\s*[:：]?\s*\d{5,}/i},
{ category: '联系方式引流', re: /1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}/},
{ category: '联系方式引流', re: /(手机号|电话|联系方式)\s*[:：]?\s*1[3-9]\d{9}/},
{ category: '外链引流', re: /(https?:\/\/|www\.)[^\s]+/i},
{ category: '外链引流', re: /[a-zA-Z0-9-]+\.(com|cn|net|top|xyz|vip|cc|io|me)\b/i}
];

// 去掉分隔符后匹配，防「刷 单」「s h u a」式绕过（中文词为主）
const normalize = (text) => String(text || '').toLowerCase().replace(/[\s\-_.*·•|/\\~～!！?？,，。、:：;；'"“”‘’()（）[\]{}<>《》]/g, '');

/**
* @returns {{ok:true}|{ok:false, reason:string, category:string}}
*/
const checkContent = (text) => {
const raw = String(text == null? '': text);
if (!raw.trim()) return { ok: true};
for (const { category, re} of PATTERNS) {
if (re.test(raw)) {
return { ok: false, category, reason: `内容包含${category}信息，已被拦截`};
}
}
const flat = normalize(raw);
for (const { category, words} of BANNED_WORDS) {
for (const word of words) {
if (flat.includes(normalize(word))) {
return { ok: false, category, reason: `内容包含${category}，已被拦截`};
}
}
}
return { ok: true};
};

// 便捷版：命中返回原因字符串，通过返回 null
const filterReason = (text) => {
const r = checkContent(text);
return r.ok? null: r.reason;
};

module.exports = { checkContent, filterReason, BANNED_WORDS, PATTERNS};
