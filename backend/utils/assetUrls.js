const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/i
];

const normalizePath = (value = '') => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
};

const isPublicHost = (hostname = '') => {
  const normalized = String(hostname || '').trim().toLowerCase();
  if (!normalized) return false;
  return !PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(normalized));
};

const buildUrlFromBase = (base, pathname) => {
  if (!base || !pathname) return '';
  try {
    return new URL(pathname, base.endsWith('/') ? base : `${base}/`).toString();
  } catch (error) {
    return '';
  }
};

const getRequestBaseUrl = (req) => {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const protocol = forwardedProto || req.protocol || 'http';
  const host = req.get('host') || '';
  return host ? `${protocol}://${host}` : '';
};

const buildAssetUrls = (req, relativePath) => {
  // R2 公开直链 / presigned URL 已是绝对地址，原样透传，不再拼本地路径
  const raw = String(relativePath || '').trim();
  if (/^https?:\/\//i.test(raw)) {
    let isPublic = false;
    try {
      isPublic = isPublicHost(new URL(raw).hostname) && !/[?&]X-Amz-Signature=/.test(raw);
    } catch (error) {
      isPublic = false;
    }
    return { path: raw, absoluteUrl: raw, publicUrl: isPublic ? raw : '', isPublic };
  }
  const normalizedPath = normalizePath(relativePath);
  const requestBaseUrl = getRequestBaseUrl(req);
  const absoluteUrl = buildUrlFromBase(process.env.ASSET_BASE_URL || requestBaseUrl, normalizedPath);
  const publicBaseUrl = process.env.PUBLIC_MEDIA_BASE_URL || process.env.PUBLIC_SITE_URL || '';

  let publicUrl = buildUrlFromBase(publicBaseUrl, normalizedPath);

  if (!publicUrl && absoluteUrl) {
    try {
      const parsed = new URL(absoluteUrl);
      if (isPublicHost(parsed.hostname)) {
        publicUrl = absoluteUrl;
      }
    } catch (error) {
      publicUrl = '';
    }
  }

  return {
    path: normalizedPath,
    absoluteUrl,
    publicUrl,
    isPublic: !!publicUrl
  };
};

module.exports = {
  buildAssetUrls,
  isPublicHost
};
