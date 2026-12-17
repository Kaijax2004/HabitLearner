// AI base_url SSRF 防护：只允许公网 http/https，禁内网/回环/链路本地/云元数据地址。
// 两道关：保存时同步校验（协议/主机名/IP 字面量）；真正发请求前再做 DNS 解析校验
// 并手动跟随重定向逐跳校验，防 DNS rebinding 与 302 跳内网。
// 本地自建模型（Ollama 等）确需内网时，显式设 AI_ALLOW_PRIVATE_BASE_URL=true 放行（默认关）。
const dns = require('dns').promises;
const net = require('net');

const allowPrivate = () => process.env.AI_ALLOW_PRIVATE_BASE_URL === 'true';

const ipv4ToInt = (ip) => ip.split('.').reduce((acc, part) => ((acc << 8) + Number(part)) >>> 0, 0);
const inV4Range = (ipInt, base, bits) => {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ipInt & mask) === (ipv4ToInt(base) & mask);
};
const PRIVATE_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], // 含云元数据 169.254.169.254
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4]
];

const isPrivateIp = (rawIp) => {
  let ip = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;
  // IPv4-mapped IPv6：::ffff:127.0.0.1 或 URL 规范化后的 ::ffff:7f00:1
  if (ip.startsWith('::ffff:')) {
    const rest = ip.slice(7);
    if (net.isIPv4(rest)) ip = rest;
    else if (/^[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(rest)) {
      const [hi, lo] = rest.split(':').map((h) => parseInt(h, 16));
      ip = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
    }
  }
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => inV4Range(n, base, bits));
  }
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    const head = ip.split(':')[0];
    const first = head === '' ? 0 : parseInt(head, 16);
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 链路本地
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 唯一本地
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8 组播
    if (ip.startsWith('2001:db8:') || ip === '2001:db8::') return true; // 文档段
    if (ip.startsWith('64:ff9b:')) return true; // NAT64 可映射内网
    return false;
  }
  return true; // 无法识别的地址形态一律按危险处理
};

const BLOCKED_HOSTNAMES = new Set([
  'localhost', 'metadata.google.internal', 'metadata.google', 'instance-data'
]);
const isBlockedHostname = (hostname) => {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.intranet') || host.endsWith('.home.arpa')) return true;
  return false;
};

const ssrfError = (message) => {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'AI_BASE_URL_BLOCKED';
  return error;
};

// 同步校验：保存供应商配置时调用（不做 DNS，避免离线配置被误杀；请求前另有异步校验）
const validatePublicHttpUrl = (rawUrl) => {
  let url;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    throw ssrfError('Base URL 格式不正确，请填写完整的 http(s) 地址。');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw ssrfError('Base URL 只允许 http/https 协议。');
  }
  if (url.username || url.password) {
    throw ssrfError('Base URL 不能包含用户名/密码。');
  }
  if (allowPrivate()) return url;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(hostname)) {
    throw ssrfError('Base URL 不能指向本机或内网地址。');
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    throw ssrfError('Base URL 不能指向内网、回环或云元数据地址。');
  }
  return url;
};

// 异步校验：发请求前调用，解析 DNS 并检查全部结果（任一为内网即拦截）
const assertPublicUrlForFetch = async (rawUrl) => {
  const url = validatePublicHttpUrl(rawUrl);
  if (allowPrivate()) return url;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(hostname)) return url; // 字面量已在同步校验拦截内网
  let records;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    const error = new Error('Base URL 域名解析失败，请检查地址。');
    error.statusCode = 502;
    error.code = 'AI_BASE_URL_DNS_FAILED';
    throw error;
  }
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw ssrfError('Base URL 解析到了内网地址，已拦截。');
  }
  return url;
};

// 带 SSRF 校验的 fetch：逐跳校验重定向（最多 3 跳），其余透传 options（含 signal）
const safeFetch = async (rawUrl, options = {}) => {
  let current = String(rawUrl);
  let method = options.method || 'GET';
  let body = options.body;
  for (let hop = 0; hop <= 3; hop += 1) {
    await assertPublicUrlForFetch(current);
    const response = await globalThis.fetch(current, { ...options, method, body, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    if (!location) return response;
    if (hop === 3) throw ssrfError('上游重定向次数过多，已拦截。');
    current = new URL(location, current).toString();
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
      method = 'GET';
      body = undefined;
    }
    // 丢弃重定向响应体，避免连接挂起
    try { await response.text(); } catch { /* ignore */ }
  }
  throw ssrfError('上游重定向次数过多，已拦截。');
};

module.exports = { isPrivateIp, isBlockedHostname, validatePublicHttpUrl, assertPublicUrlForFetch, safeFetch };
