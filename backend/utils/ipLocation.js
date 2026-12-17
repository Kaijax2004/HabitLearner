const fetchCompat = require('./fetchCompat');

const DEFAULT_PROVIDER_URL = 'http://ip-api.com/json/{ip}?lang=zh-CN&fields=status,message,country,regionName,city,query';
const REQUEST_TIMEOUT_MS = Number(process.env.IP_GEOLOCATION_TIMEOUT_MS || 1200);

const PROVINCE_ALIASES = [
  ['北京', ['北京', '北京市', 'beijing']],
  ['天津', ['天津', '天津市', 'tianjin']],
  ['河北', ['河北', '河北省', 'hebei']],
  ['山西', ['山西', '山西省', 'shanxi']],
  ['内蒙古', ['内蒙古', '内蒙古自治区', 'neimenggu', 'inner mongolia']],
  ['辽宁', ['辽宁', '辽宁省', 'liaoning']],
  ['吉林', ['吉林', '吉林省', 'jilin']],
  ['黑龙江', ['黑龙江', '黑龙江省', 'heilongjiang']],
  ['上海', ['上海', '上海市', 'shanghai']],
  ['江苏', ['江苏', '江苏省', 'jiangsu']],
  ['浙江', ['浙江', '浙江省', 'zhejiang']],
  ['安徽', ['安徽', '安徽省', 'anhui']],
  ['福建', ['福建', '福建省', 'fujian']],
  ['江西', ['江西', '江西省', 'jiangxi']],
  ['山东', ['山东', '山东省', 'shandong']],
  ['河南', ['河南', '河南省', 'henan']],
  ['湖北', ['湖北', '湖北省', 'hubei']],
  ['湖南', ['湖南', '湖南省', 'hunan']],
  ['广东', ['广东', '广东省', 'guangdong']],
  ['广西', ['广西', '广西壮族自治区', 'guangxi']],
  ['海南', ['海南', '海南省', 'hainan']],
  ['重庆', ['重庆', '重庆市', 'chongqing']],
  ['四川', ['四川', '四川省', 'sichuan']],
  ['贵州', ['贵州', '贵州省', 'guizhou']],
  ['云南', ['云南', '云南省', 'yunnan']],
  ['西藏', ['西藏', '西藏自治区', 'xizang', 'tibet']],
  ['陕西', ['陕西', '陕西省', 'shaanxi', 'shanxi sheng']],
  ['甘肃', ['甘肃', '甘肃省', 'gansu']],
  ['青海', ['青海', '青海省', 'qinghai']],
  ['宁夏', ['宁夏', '宁夏回族自治区', 'ningxia']],
  ['新疆', ['新疆', '新疆维吾尔自治区', 'xinjiang']],
  ['台湾', ['台湾', '台湾省', 'taiwan']],
  ['香港', ['香港', '香港特别行政区', 'hong kong', 'hongkong']],
  ['澳门', ['澳门', '澳门特别行政区', 'macau', 'macao']]
];

const normalizeIp = (value) => String(value || '')
  .trim()
  .replace(/^::ffff:/, '')
  .replace(/^::1$/, '127.0.0.1');

const getRequestIp = (req) => {
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return normalizeIp(forwarded || req?.headers?.['x-real-ip'] || req?.ip || req?.socket?.remoteAddress || '');
};

const isPrivateIp = (ip) => {
  const value = normalizeIp(ip);
  return !value
    || value === '127.0.0.1'
    || value === 'localhost'
    || value === '::1'
    || value.startsWith('10.')
    || value.startsWith('192.168.')
    || /^172\.(1[6-9]|2\d|3[0-1])\./.test(value)
    || value.startsWith('169.254.')
    || value.startsWith('fc')
    || value.startsWith('fd');
};

const getHeader = (req, key) => String(req?.headers?.[key] || '').trim();

const getRequestLocationHint = (req) => {
  const city = getHeader(req, 'cf-ipcity') || getHeader(req, 'x-city') || getHeader(req, 'x-vercel-ip-city');
  const region = getHeader(req, 'cf-region') || getHeader(req, 'x-region') || getHeader(req, 'x-vercel-ip-country-region');
  const country = getHeader(req, 'cf-ipcountry') || getHeader(req, 'x-country') || getHeader(req, 'x-vercel-ip-country');
  return [country, region, city].filter(Boolean).join(' / ');
};

const normalizeLocationLabel = (value) => String(value || '')
  .trim()
  .replace(/%20/g, ' ')
  .replace(/\s+/g, ' ')
  .slice(0, 120);

const getChinaProvinceFromLocation = (value) => {
  const text = normalizeLocationLabel(value).toLowerCase();
  if (!text) return '';

  const match = PROVINCE_ALIASES.find(([, aliases]) => aliases.some((alias) => text.includes(alias.toLowerCase())));
  return match?.[0] || '';
};

const resolveRequestLocation = async (req, fallback = '') => {
  const hint = normalizeLocationLabel(getRequestLocationHint(req));
  if (hint && hint !== 'XX') return hint;

  const currentFallback = normalizeLocationLabel(fallback);
  const ip = getRequestIp(req);
  if (process.env.IP_GEOLOCATION_ENABLED === 'false' || isPrivateIp(ip)) {
    return currentFallback || hint || '';
  }

  const providerUrl = process.env.IP_GEOLOCATION_API_URL || DEFAULT_PROVIDER_URL;
  if (!providerUrl) return currentFallback || '';

  try {
    const url = providerUrl.includes('{ip}')
      ? providerUrl.replace('{ip}', encodeURIComponent(ip))
      : `${providerUrl.replace(/\/+$/, '')}/${encodeURIComponent(ip)}`;
    const response = await fetchCompat(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || data.status === 'fail') {
      return currentFallback || '';
    }

    const location = [data.country, data.regionName || data.region, data.city]
      .filter(Boolean)
      .join(' / ');
    return normalizeLocationLabel(location) || currentFallback || '';
  } catch (_error) {
    return currentFallback || '';
  }
};

module.exports = {
  PROVINCE_ALIASES,
  getRequestIp,
  getRequestLocationHint,
  getChinaProvinceFromLocation,
  normalizeLocationLabel,
  resolveRequestLocation
};
