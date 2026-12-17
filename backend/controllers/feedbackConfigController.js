const fs = require('fs');
const path = require('path');
const { success, badRequest } = require('../utils/response');
const { buildAssetUrls } = require('../utils/assetUrls');
const { uploadDir, storedFileUrl } = require('../utils/upload');

const settingsDir = path.join(uploadDir, 'settings');
const configPath = path.join(settingsDir, 'feedback-config.json');
const allowedImageKeys = new Set(['wechatGroupQr', 'officialAccountQr']);

const defaultConfig = {
  hero: {
    title: '加入第一批共创用户，把习知打磨成真正好用的个人工作台。',
    description: '习知目前还是个人开发产品，第一阶段最需要真实用户告诉我：哪里卡、哪里有用、哪里还不够刚需。'
  },
  wechatGroup: {
    title: '加入共创用户群',
    description: '适合反馈 Bug、讨论功能优先级、提出真实使用场景。二维码过期时可以先关注公众号或联系开发者。',
    qrPath: ''
  },
  officialAccount: {
    title: '关注产品更新',
    description: '公众号用于发布版本更新、使用教程和重要通知。早期共创用户的建议会在迭代记录中持续回应。',
    qrPath: '',
    url: ''
  },
  updatedAt: null
};

const ensureSettingsDir = () => {
  if (!fs.existsSync(settingsDir)) {
    fs.mkdirSync(settingsDir, { recursive: true });
  }
};

const safeReadConfig = () => {
  ensureSettingsDir();
  if (!fs.existsSync(configPath)) {
    return { ...defaultConfig };
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return mergeConfig(parsed);
  } catch (error) {
    return { ...defaultConfig };
  }
};

const mergeSection = (base, value) => ({
  ...base,
  ...(value && typeof value === 'object' && !Array.isArray(value) ? value : {})
});

const mergeConfig = (value = {}) => ({
  hero: mergeSection(defaultConfig.hero, value.hero),
  wechatGroup: mergeSection(defaultConfig.wechatGroup, value.wechatGroup),
  officialAccount: mergeSection(defaultConfig.officialAccount, value.officialAccount),
  updatedAt: value.updatedAt || null
});

const writeConfig = (config) => {
  ensureSettingsDir();
  const payload = mergeConfig({ ...config, updatedAt: new Date().toISOString() });
  fs.writeFileSync(configPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return payload;
};

const sanitizeText = (value, fallback = '', maxLength = 500) => {
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  return text.slice(0, maxLength);
};

const sanitizeUrl = (value) => {
  const text = String(value ?? '').trim();
  if (!text) return '';
  try {
    const parsed = new URL(text);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    return parsed.toString();
  } catch (error) {
    return '';
  }
};

const toImageMeta = (req, pathValue) => {
  if (!pathValue) {
    return { path: '', absoluteUrl: '', publicUrl: '', displayUrl: '', isPublic: false };
  }
  const urls = buildAssetUrls(req, pathValue);
  return {
    ...urls,
    displayUrl: urls.publicUrl || urls.absoluteUrl || urls.path
  };
};

const buildPublicConfig = (req, config = safeReadConfig()) => ({
  hero: config.hero,
  wechatGroup: {
    title: config.wechatGroup.title,
    description: config.wechatGroup.description,
    qr: toImageMeta(req, config.wechatGroup.qrPath)
  },
  officialAccount: {
    title: config.officialAccount.title,
    description: config.officialAccount.description,
    url: config.officialAccount.url || '',
    qr: toImageMeta(req, config.officialAccount.qrPath)
  },
  updatedAt: config.updatedAt
});

exports.getPublicConfig = async (req, res, next) => {
  try {
    return success(res, buildPublicConfig(req), '反馈入口配置已加载');
  } catch (error) {
    return next(error);
  }
};

exports.getAdminConfig = async (req, res, next) => {
  try {
    const config = safeReadConfig();
    return success(res, {
      ...buildPublicConfig(req, config),
      storage: {
        configPath,
        uploadPath: path.join(uploadDir, 'feedback')
      }
    }, '反馈入口配置已加载');
  } catch (error) {
    return next(error);
  }
};

exports.updateAdminConfig = async (req, res, next) => {
  try {
    const current = safeReadConfig();
    const body = req.body || {};
    const nextConfig = mergeConfig({
      ...current,
      hero: {
        title: sanitizeText(body.hero?.title, current.hero.title, 120),
        description: sanitizeText(body.hero?.description, current.hero.description, 500)
      },
      wechatGroup: {
        ...current.wechatGroup,
        title: sanitizeText(body.wechatGroup?.title, current.wechatGroup.title, 80),
        description: sanitizeText(body.wechatGroup?.description, current.wechatGroup.description, 500)
      },
      officialAccount: {
        ...current.officialAccount,
        title: sanitizeText(body.officialAccount?.title, current.officialAccount.title, 80),
        description: sanitizeText(body.officialAccount?.description, current.officialAccount.description, 500),
        url: sanitizeUrl(body.officialAccount?.url) || current.officialAccount.url || ''
      }
    });

    const saved = writeConfig(nextConfig);
    return success(res, buildPublicConfig(req, saved), '反馈入口配置已保存');
  } catch (error) {
    return next(error);
  }
};

exports.uploadAdminImage = async (req, res, next) => {
  try {
    const key = String(req.body?.key || req.params?.key || '').trim();
    if (!allowedImageKeys.has(key)) {
      return badRequest(res, '图片类型不正确');
    }

    if (!req.file) {
      return badRequest(res, '请选择要上传的图片');
    }

    const relativePath = storedFileUrl(req.file, 'feedback');
    const config = safeReadConfig();
    if (key === 'wechatGroupQr') {
      config.wechatGroup.qrPath = relativePath;
    } else if (key === 'officialAccountQr') {
      config.officialAccount.qrPath = relativePath;
    }

    const saved = writeConfig(config);
    return success(res, {
      key,
      image: toImageMeta(req, relativePath),
      config: buildPublicConfig(req, saved)
    }, '反馈图片已上传');
  } catch (error) {
    return next(error);
  }
};
