'use strict';
/**
 * 手机端微信 / QQ 原生 SDK 登录的服务端校验。
 *
 * 为什么不能复用聚合登录：聚合平台 act=callback 只认它自己网页跳转签发的 code，
 * 且返回的 social_uid 是聚合体系内的哈希；原生 SDK 的 code 是发给我们在
 * 微信开放平台 / QQ互联申请的移动应用 AppID 的，必须用该应用 Secret 向官方换。
 * 两套标识对不上，所以身份表用 source 区分（juhe / native），同一习知账号
 * 可同时绑定网页聚合身份与手机原生身份，互不覆盖（见 UserSocialIdentity）。
 *
 * 配置（后端 .env，Secret 只放服务器，绝不进 App / 聊天）：
 *   WECHAT_OPEN_APPID / WECHAT_OPEN_SECRET   微信开放平台移动应用
 *   QQ_CONNECT_APPID  / QQ_CONNECT_APPKEY    QQ互联移动应用
 * AppID 是公开值，可经 GET /auth/social/native/config 下发给 App 初始化 SDK。
 */
const fetchCompat = require('./fetchCompat');

const NATIVE_PROVIDERS = new Set(['wx', 'qq']);

const getNativeConfig = (provider) => {
  if (provider === 'wx') {
    return {
      appId: process.env.WECHAT_OPEN_APPID || process.env.WX_NATIVE_APPID || '',
      secret: process.env.WECHAT_OPEN_SECRET || process.env.WX_NATIVE_SECRET || ''
    };
  }
  if (provider === 'qq') {
    return {
      appId: process.env.QQ_CONNECT_APPID || process.env.QQ_NATIVE_APPID || '',
      secret: process.env.QQ_CONNECT_APPKEY || process.env.QQ_NATIVE_APPKEY || ''
    };
  }
  return { appId: '', secret: '' };
};

const nativeConfigStatus = () => Object.fromEntries(
  [...NATIVE_PROVIDERS].map((provider) => {
    const { appId, secret } = getNativeConfig(provider);
    return [provider, { configured: Boolean(appId && secret), appId: appId || null }];
  })
);

const httpError = (message, statusCode = 401) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const fetchJson = async (fetchImpl, url, fallbackMessage) => {
  let response;
  try {
    response = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' } });
  } catch (_e) {
    throw httpError(fallbackMessage, 502);
  }
  const text = await response.text().catch(() => '');
  // QQ 的 /oauth2.0/me 返回 JSONP: callback( {...} );
  const jsonText = text.trim().replace(/^callback\(\s*/, '').replace(/\s*\);?$/, '');
  try {
    return JSON.parse(jsonText);
  } catch (_e) {
    throw httpError(fallbackMessage, 502);
  }
};

/**
 * 微信：App 内 SendAuth 拉起微信，拿到 code 交后端。
 * code -> access_token/openid/unionid -> userinfo。
 * social_uid 优先 unionid（同一开放平台账号下跨应用一致），无 unionid 退 openid。
 */
const exchangeWechatCode = async (code, fetchImpl = fetchCompat) => {
  const { appId, secret } = getNativeConfig('wx');
  if (!appId || !secret) throw httpError('微信原生登录尚未配置（缺 WECHAT_OPEN_APPID/SECRET）', 503);
  if (!code) throw httpError('缺少微信授权 code', 400);

  const tokenUrl = 'https://api.weixin.qq.com/sns/oauth2/access_token'
    + `?appid=${encodeURIComponent(appId)}&secret=${encodeURIComponent(secret)}`
    + `&code=${encodeURIComponent(code)}&grant_type=authorization_code`;
  const token = await fetchJson(fetchImpl, tokenUrl, '微信授权校验失败，请重试');
  if (!token.access_token || !token.openid) {
    // 40029 invalid code / 40163 code been used / 40030 invalid refresh_token
    throw httpError(`微信授权已失效，请重新登录${token.errcode ? `（${token.errcode}）` : ''}`);
  }

  const infoUrl = 'https://api.weixin.qq.com/sns/userinfo'
    + `?access_token=${encodeURIComponent(token.access_token)}`
    + `&openid=${encodeURIComponent(token.openid)}&lang=zh_CN`;
  const info = await fetchJson(fetchImpl, infoUrl, '微信用户信息获取失败，请重试').catch(() => ({}));
  const unionid = String(info.unionid || token.unionid || '').trim();
  const openid = String(token.openid).trim();

  return {
    social_uid: unionid || openid,
    nickname: String(info.nickname || '').trim(),
    faceimg: String(info.headimgurl || '').trim(),
    gender: info.sex === 1 ? 'male' : info.sex === 2 ? 'female' : null,
    location: [info.province, info.city].filter(Boolean).join(' ') || null,
    raw: { source: 'native', openid, unionid: unionid || null }
  };
};

/**
 * QQ：移动 SDK 登录直接返回 access_token + openid（无 code 交换步骤）。
 * 不能信任客户端自报 openid：用 /oauth2.0/me 向官方核验，
 * 且返回 client_id 必须等于我们的 AppID，防止拿别家应用的 token 冒登。
 * 也兼容传 code 的情况（graph.qq.com/oauth2.0/token 交换）。
 */
const exchangeQqCredential = async ({ code = '', accessToken = '', openid = '' } = {}, fetchImpl = fetchCompat) => {
  const { appId, secret } = getNativeConfig('qq');
  if (!appId || !secret) throw httpError('QQ 原生登录尚未配置（缺 QQ_CONNECT_APPID/APPKEY）', 503);

  let token = String(accessToken || '').trim();
  if (!token && code) {
    const tokenUrl = 'https://graph.qq.com/oauth2.0/token'
      + '?grant_type=authorization_code'
      + `&client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(secret)}`
      + `&code=${encodeURIComponent(code)}&redirect_uri=${encodeURIComponent(process.env.QQ_CONNECT_REDIRECT_URI || 'https://habitlearner.cn/')}&fmt=json`;
    const data = await fetchJson(fetchImpl, tokenUrl, 'QQ 授权校验失败，请重试');
    token = String(data.access_token || '').trim();
    if (!token) throw httpError('QQ 授权已失效，请重新登录');
  }
  if (!token) throw httpError('缺少 QQ 授权凭证', 400);

  const me = await fetchJson(
    fetchImpl,
    `https://graph.qq.com/oauth2.0/me?access_token=${encodeURIComponent(token)}&unionid=1&fmt=json`,
    'QQ 授权校验失败，请重试'
  );
  const verifiedOpenid = String(me.openid || '').trim();
  if (!verifiedOpenid) throw httpError('QQ 授权已失效，请重新登录');
  if (me.client_id && String(me.client_id) !== String(appId)) {
    throw httpError('QQ 授权与本应用不匹配，已拒绝登录');
  }
  if (openid && String(openid).trim() !== verifiedOpenid) {
    throw httpError('QQ 身份校验不一致，已拒绝登录');
  }
  const unionid = String(me.unionid || '').trim();

  const info = await fetchJson(
    fetchImpl,
    'https://graph.qq.com/user/get_user_info'
      + `?access_token=${encodeURIComponent(token)}&oauth_consumer_key=${encodeURIComponent(appId)}`
      + `&openid=${encodeURIComponent(verifiedOpenid)}`,
    'QQ 用户信息获取失败，请重试'
  ).catch(() => ({}));
  const ok = Number(info.ret) === 0;

  return {
    social_uid: unionid || verifiedOpenid,
    nickname: ok ? String(info.nickname || '').trim() : '',
    faceimg: ok ? String(info.figureurl_qq_2 || info.figureurl_qq_1 || info.figureurl_2 || '').trim() : '',
    gender: ok && info.gender ? String(info.gender) : null,
    location: ok ? [info.province, info.city].filter(Boolean).join(' ') || null : null,
    raw: { source: 'native', openid: verifiedOpenid, unionid: unionid || null }
  };
};

const exchangeNativeCredential = async (provider, credential = {}, fetchImpl = fetchCompat) => {
  if (provider === 'wx') return exchangeWechatCode(String(credential.code || '').trim(), fetchImpl);
  if (provider === 'qq') return exchangeQqCredential(credential, fetchImpl);
  throw httpError('原生登录仅支持微信 / QQ', 400);
};

module.exports = {
  NATIVE_PROVIDERS,
  getNativeConfig,
  nativeConfigStatus,
  exchangeWechatCode,
  exchangeQqCredential,
  exchangeNativeCredential
};
