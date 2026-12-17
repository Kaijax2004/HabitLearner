// 对象存储：Cloudflare R2（S3 兼容）真实现，手写 AWS SigV4 签名。
// 零新增依赖：只用 Node 内置 crypto + 全局 fetch（Node 18+）。
//
// 配置（环境变量，见 backend/.env.example）：
//   STORAGE_DRIVER=local|s3            默认 local；s3（或 r2）才启用对象存储
//   STORAGE_S3_ENDPOINT                如 https://<ACCOUNT_ID>.r2.cloudflarestorage.com
//   STORAGE_S3_BUCKET                  公开媒体桶（图片/头像/音视频），建议 habitlearner-media
//   STORAGE_S3_PRIVATE_BUCKET          私有文档桶（用户文件/附件），建议 habitlearner-private
//   STORAGE_S3_REGION=auto             R2 固定 auto
//   STORAGE_S3_ACCESS_KEY_ID / STORAGE_S3_SECRET_ACCESS_KEY   R2 API Token（只给上面两个桶）
//   STORAGE_PUBLIC_BASE_URL            公开桶自定义域名，如 https://media.example.com
//   STORAGE_PRESIGN_EXPIRES_SECONDS    私有签名 URL 有效期，默认 3600，最大 604800（7 天）
//   STORAGE_FALLBACK_LOCAL=true        R2 上传失败时回退本地磁盘（upload.js 使用）
//   STORAGE_KEY_PREFIX                 可选 key 前缀，如 prod/
//   STORAGE_S3_TIMEOUT_MS              单次请求超时，默认 30000
//
// 安全约定：
//   - 禁止使用博客公开桶 yianji（tc.kaijax.cn），配置了会直接报错，避免混桶公开用户文件。
//   - visibility='private' 的对象只走私有桶 + presigned GET，不拼公开直链；
//     若未配私有桶且公开桶配了自定义域名，拒绝把私有对象写进公开桶。
//   - Secret 只从环境变量读，不落日志、不进错误信息。
const crypto = require('crypto');

const FORBIDDEN_BUCKETS = new Set(['yianji']); // 博客公开桶，禁止混用
const MAX_PRESIGN_EXPIRES = 7 * 24 * 3600;

let fetchImpl = null; // 测试注入用
const _setFetchForTest = (fn) => { fetchImpl = fn; };
const doFetch = (...args) => {
  if (fetchImpl) return fetchImpl(...args);
  if (typeof globalThis.fetch !== 'function') {
    throw new Error('Global fetch is unavailable. HabitLearner API requires Node.js 18 or newer.');
  }
  return globalThis.fetch(...args);
};

const sha256Hex = (data) => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data, 'utf8').digest();

// RFC3986 编码（SigV4 要求，encodeURIComponent 之外再补 !'()*）
const uriEncode = (value, encodeSlash = true) => {
  let encoded = encodeURIComponent(String(value)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  if (!encodeSlash) encoded = encoded.replace(/%2F/g, '/');
  return encoded;
};

const normalizeKey = (key) => String(key || '').replace(/^\/+/, '').replace(/\/{2,}/g, '/');

const getStorageConfig = () => {
  const driverRaw = (process.env.STORAGE_DRIVER || 'local').toLowerCase();
  const presign = parseInt(process.env.STORAGE_PRESIGN_EXPIRES_SECONDS, 10);
  const timeout = parseInt(process.env.STORAGE_S3_TIMEOUT_MS, 10);
  return {
    driver: driverRaw === 'r2' ? 's3' : driverRaw,
    endpoint: (process.env.STORAGE_S3_ENDPOINT || '').replace(/\/+$/, ''),
    bucket: process.env.STORAGE_S3_BUCKET || '',
    privateBucket: process.env.STORAGE_S3_PRIVATE_BUCKET || '',
    region: process.env.STORAGE_S3_REGION || 'auto',
    accessKeyId: process.env.STORAGE_S3_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.STORAGE_S3_SECRET_ACCESS_KEY || '',
    publicBaseUrl: (process.env.STORAGE_PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
    keyPrefix: normalizeKey(process.env.STORAGE_KEY_PREFIX || ''),
    presignExpiresSeconds: Number.isFinite(presign) && presign > 0
      ? Math.min(Math.max(presign, 60), MAX_PRESIGN_EXPIRES)
      : 3600,
    fallbackLocal: String(process.env.STORAGE_FALLBACK_LOCAL ?? 'true').toLowerCase() !== 'false',
    timeoutMs: timeout > 0 ? timeout : 30000,
    hasCredentials: Boolean(process.env.STORAGE_S3_ACCESS_KEY_ID && process.env.STORAGE_S3_SECRET_ACCESS_KEY)
  };
};

const assertBucketAllowed = (bucket) => {
  if (bucket && FORBIDDEN_BUCKETS.has(String(bucket).toLowerCase())) {
    throw new Error(`对象存储桶 "${bucket}" 是博客公开桶，禁止混用；请为习知新建独立桶（如 habitlearner-media / habitlearner-private）`);
  }
};

const isObjectStorageEnabled = () => {
  const cfg = getStorageConfig();
  return cfg.driver === 's3' && Boolean(cfg.endpoint && cfg.bucket && cfg.hasCredentials);
};

// 解析目标桶：private 优先私有桶；没配私有桶时仅当公开桶没有公开域名才允许同桶 private/ 前缀兜底
const resolveBucket = (cfg, visibility) => {
  if (visibility === 'private') {
    if (cfg.privateBucket) {
      assertBucketAllowed(cfg.privateBucket);
      return { bucket: cfg.privateBucket, keyPrefix: '' };
    }
    if (cfg.publicBaseUrl) {
      throw new Error('私有文档需要独立私有桶：请配置 STORAGE_S3_PRIVATE_BUCKET（公开桶已绑自定义域名，私有文件写进去会被公开直链访问）');
    }
    assertBucketAllowed(cfg.bucket);
    return { bucket: cfg.bucket, keyPrefix: 'private/' };
  }
  assertBucketAllowed(cfg.bucket);
  return { bucket: cfg.bucket, keyPrefix: '' };
};

const applyPrefix = (cfg, extraPrefix, key) => {
  const parts = [cfg.keyPrefix, extraPrefix, normalizeKey(key)].filter(Boolean);
  return normalizeKey(parts.join('/'));
};

const assertEnabled = (cfg) => {
  if (cfg.driver !== 's3') throw new Error('对象存储未启用：STORAGE_DRIVER 不是 s3，当前使用本地 uploads 存储');
  const missing = [];
  if (!cfg.endpoint) missing.push('STORAGE_S3_ENDPOINT');
  if (!cfg.bucket) missing.push('STORAGE_S3_BUCKET');
  if (!cfg.accessKeyId) missing.push('STORAGE_S3_ACCESS_KEY_ID');
  if (!cfg.secretAccessKey) missing.push('STORAGE_S3_SECRET_ACCESS_KEY');
  if (missing.length) throw new Error(`对象存储配置不完整，缺少: ${missing.join(', ')}`);
};

const amzDates = (date = new Date()) => {
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
};

const signingKey = (cfg, dateStamp) => {
  const kDate = hmac(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, cfg.region);
  const kService = hmac(kRegion, 's3');
  return hmac(kService, 'aws4_request');
};

// path-style 地址：<endpoint>/<bucket>/<key>（R2 支持）
const objectUrl = (cfg, bucket, key) => {
  const url = new URL(cfg.endpoint);
  url.pathname = `/${uriEncode(bucket)}/${normalizeKey(key).split('/').map((s) => uriEncode(s)).join('/')}`;
  return url;
};

const canonicalQueryString = (params) => Object.keys(params)
  .sort()
  .map((k) => `${uriEncode(k)}=${uriEncode(params[k])}`)
  .join('&');

/**
 * SigV4 Authorization 头签名。headers 为小写键名对象（不含 host，内部补）。
 */
const signRequest = ({ cfg, method, url, headers = {}, payloadHash, date = new Date() }) => {
  const { amzDate, dateStamp } = amzDates(date);
  const allHeaders = { ...headers, host: url.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  const signedHeaderNames = Object.keys(allHeaders).sort();
  const canonicalHeaders = signedHeaderNames.map((n) => `${n}:${String(allHeaders[n]).trim()}\n`).join('');
  const queryParams = {};
  url.searchParams.forEach((v, k) => { queryParams[k] = v; });
  const canonicalRequest = [
    method.toUpperCase(),
    url.pathname,
    canonicalQueryString(queryParams),
    canonicalHeaders,
    signedHeaderNames.join(';'),
    payloadHash
  ].join('\n');
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signature = crypto.createHmac('sha256', signingKey(cfg, dateStamp)).update(stringToSign, 'utf8').digest('hex');
  return {
    amzDate,
    canonicalRequest,
    signedHeaders: signedHeaderNames.join(';'),
    authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaderNames.join(';')}, Signature=${signature}`
  };
};

const requestObject = async ({ method, key, visibility = 'public', body, headers = {} }) => {
  const cfg = getStorageConfig();
  assertEnabled(cfg);
  const { bucket, keyPrefix } = resolveBucket(cfg, visibility);
  const fullKey = applyPrefix(cfg, keyPrefix, key);
  const url = objectUrl(cfg, bucket, fullKey);
  const payload = body == null ? Buffer.alloc(0) : (Buffer.isBuffer(body) ? body : Buffer.from(body));
  const payloadHash = sha256Hex(payload);
  const signed = signRequest({ cfg, method, url, headers, payloadHash });

  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    try {
      const response = await doFetch(url.toString(), {
        method,
        headers: {
          ...headers,
          'x-amz-content-sha256': payloadHash,
          'x-amz-date': signed.amzDate,
          Authorization: signed.authorization
        },
        body: method === 'GET' || method === 'HEAD' || method === 'DELETE' ? undefined : payload,
        signal: controller.signal
      });
      if (response.ok || response.status === 404) {
        return { response, cfg, bucket, key: fullKey };
      }
      const text = await response.text().catch(() => '');
      const error = new Error(`对象存储 ${method} ${fullKey} 失败: HTTP ${response.status}${text ? ` ${text.slice(0, 300)}` : ''}`);
      error.status = response.status;
      if (response.status < 500) throw error; // 4xx 不重试
      lastError = error;
    } catch (error) {
      if (error.status && error.status < 500) throw error;
      lastError = error.name === 'AbortError'
        ? new Error(`对象存储 ${method} ${fullKey} 超时（${cfg.timeoutMs}ms）`)
        : error;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
};

/**
 * 上传对象。
 * public: url = 公开直链（配了 STORAGE_PUBLIC_BASE_URL 时）；没配公开域名时 url 回退为 7 天签名 URL，publicUrl 为 null。
 * private: url = presigned GET（默认 1 小时），publicUrl 恒为 null。
 */
const putObject = async ({ key, body, contentType, visibility = 'public', cacheControl, contentDisposition } = {}) => {
  if (!key) throw new Error('putObject 缺少 key');
  if (body == null) throw new Error('putObject 缺少 body');
  const headers = {};
  if (contentType) headers['content-type'] = contentType;
  headers['cache-control'] = cacheControl || (visibility === 'private'
    ? 'private, no-store'
    : 'public, max-age=31536000, immutable');
  if (contentDisposition) headers['content-disposition'] = contentDisposition;

  const { response, cfg, bucket, key: fullKey } = await requestObject({
    method: 'PUT', key, visibility, body, headers
  });
  await response.arrayBuffer().catch(() => null);
  const etag = response.headers.get('etag');

  if (visibility === 'private') {
    const presignedUrl = getPresignedUrl(key, { visibility, expiresIn: cfg.presignExpiresSeconds });
    return { driver: 's3', bucket, key: fullKey, visibility, etag, url: presignedUrl, publicUrl: null, presignedUrl };
  }
  const publicUrl = getPublicUrl(fullKey);
  if (publicUrl) {
    return { driver: 's3', bucket, key: fullKey, visibility, etag, url: publicUrl, publicUrl, presignedUrl: null };
  }
  console.warn('[objectStorage] 未配置 STORAGE_PUBLIC_BASE_URL，公开媒体 URL 回退为 7 天签名 URL；上线前请给公开桶绑自定义域名');
  const presignedUrl = getPresignedUrl(key, { visibility, expiresIn: MAX_PRESIGN_EXPIRES });
  return { driver: 's3', bucket, key: fullKey, visibility, etag, url: presignedUrl, publicUrl: null, presignedUrl };
};

const getObject = async (key, { visibility = 'public' } = {}) => {
  const { response, bucket, key: fullKey } = await requestObject({ method: 'GET', key, visibility });
  if (response.status === 404) return null;
  const body = Buffer.from(await response.arrayBuffer());
  return {
    bucket,
    key: fullKey,
    body,
    contentType: response.headers.get('content-type'),
    etag: response.headers.get('etag'),
    size: body.length
  };
};

// key 可以是完整 key（含前缀），也可以是当初传入的相对 key；已带前缀时不重复叠加
const stripKnownPrefixes = (cfg, visibility, key) => {
  let normalized = normalizeKey(key);
  const prefixes = [cfg.keyPrefix, visibility === 'private' && !cfg.privateBucket ? 'private' : ''].filter(Boolean);
  for (const prefix of prefixes) {
    if (normalized === prefix) normalized = '';
    else if (normalized.startsWith(`${prefix}/`)) normalized = normalized.slice(prefix.length + 1);
  }
  return normalized;
};

const deleteObject = async (key, { visibility = 'public' } = {}) => {
  const cfg = getStorageConfig();
  const relativeKey = stripKnownPrefixes(cfg, visibility, key);
  const { response, bucket, key: fullKey } = await requestObject({ method: 'DELETE', key: relativeKey, visibility });
  await response.arrayBuffer().catch(() => null);
  return { driver: 's3', bucket, key: fullKey, deleted: response.status !== 404 };
};

const getPublicUrl = (key) => {
  const cfg = getStorageConfig();
  if (!cfg.publicBaseUrl) return null;
  const encoded = normalizeKey(key).split('/').map((s) => uriEncode(s)).join('/');
  return `${cfg.publicBaseUrl}/${encoded}`;
};

/**
 * presigned URL（默认 GET，私有文档下载用）。
 * key 可传相对 key 或完整 key；downloadFilename 会签进 response-content-disposition。
 */
const getPresignedUrl = (key, { visibility = 'private', expiresIn, method = 'GET', downloadFilename } = {}) => {
  const cfg = getStorageConfig();
  assertEnabled(cfg);
  const { bucket, keyPrefix } = resolveBucket(cfg, visibility);
  const relativeKey = stripKnownPrefixes(cfg, visibility, key);
  const fullKey = applyPrefix(cfg, keyPrefix, relativeKey);
  const url = objectUrl(cfg, bucket, fullKey);
  const { amzDate, dateStamp } = amzDates();
  const expires = Math.min(Math.max(parseInt(expiresIn, 10) || cfg.presignExpiresSeconds, 1), MAX_PRESIGN_EXPIRES);
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const params = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${cfg.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host'
  };
  if (downloadFilename) {
    params['response-content-disposition'] = `attachment; filename*=UTF-8''${uriEncode(downloadFilename)}`;
  }
  const canonicalRequest = [
    method.toUpperCase(),
    url.pathname,
    canonicalQueryString(params),
    `host:${url.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD'
  ].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signature = crypto.createHmac('sha256', signingKey(cfg, dateStamp)).update(stringToSign, 'utf8').digest('hex');
  return `${url.toString()}?${canonicalQueryString(params)}&X-Amz-Signature=${signature}`;
};

// 从已存的 URL（公开直链 / endpoint 直链）反解 key，供删除/重签使用；解不出返回 null
const keyFromUrl = (value) => {
  const cfg = getStorageConfig();
  const text = String(value || '').trim();
  if (!text) return null;
  if (cfg.publicBaseUrl && text.startsWith(`${cfg.publicBaseUrl}/`)) {
    return decodeURIComponent(text.slice(cfg.publicBaseUrl.length + 1).split('?')[0]);
  }
  try {
    const parsed = new URL(text);
    const parts = parsed.pathname.replace(/^\/+/, '').split('/');
    if (cfg.endpoint && parsed.origin === new URL(cfg.endpoint).origin && parts.length > 1) {
      return parts.slice(1).map((s) => decodeURIComponent(s)).join('/');
    }
    return null;
  } catch (error) {
    return null;
  }
};

module.exports = {
  getStorageConfig,
  isObjectStorageEnabled,
  putObject,
  getObject,
  deleteObject,
  getPublicUrl,
  getPresignedUrl,
  getSignedUrl: getPresignedUrl,
  keyFromUrl,
  _internals: { signRequest, uriEncode, canonicalQueryString, sha256Hex, _setFetchForTest }
};
