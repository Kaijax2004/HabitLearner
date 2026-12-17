const { buildAssetUrls } = require('../utils/assetUrls');
const { storedFileUrl } = require('../utils/upload');
const objectStorage = require('../utils/objectStorage');

// 上传结果统一形状：
// - R2 公开媒体：url/path/absoluteUrl/publicUrl = CDN 直链，另带 key + storageDriver:'s3'
// - R2 私有文档（/file）：url = presigned GET（会过期），publicUrl 为空，
//   调用方应存 key，过期后用 objectStorage.getPresignedUrl(key) 重新签发
// - 本地/回退：url/path = /uploads/<category>/<filename>（与旧行为一致）
const buildUploadResponse = (req, file, category) => {
  const storedUrl = storedFileUrl(file, category);
  const assetUrls = buildAssetUrls(req, storedUrl);
  const isPrivate = file.visibility === 'private';
  // 私有文档重新签发带下载文件名的 presigned URL（本地回退时无 key，保持本地路径）
  let downloadUrl = storedUrl;
  if (isPrivate && file.storageDriver === 's3' && file.key) {
    try {
      downloadUrl = objectStorage.getPresignedUrl(file.key, {
        visibility: 'private',
        downloadFilename: file.originalname
      });
    } catch (error) {
      downloadUrl = storedUrl;
    }
  }
  return {
    success: true,
    data: {
      url: isPrivate ? downloadUrl : assetUrls.path,
      path: assetUrls.path,
      absoluteUrl: isPrivate ? downloadUrl : assetUrls.absoluteUrl,
      publicUrl: isPrivate ? '' : assetUrls.publicUrl,
      isPublic: isPrivate ? false : assetUrls.isPublic,
      key: file.key || null,
      storageDriver: file.storageDriver || 'local',
      visibility: file.visibility || 'public',
      filename: file.originalname,
      size: file.size,
      mimeType: file.mimetype,
      uploadedAt: new Date().toISOString()
    },
    message: '上传成功'
  };
};

const missingFile = (res, label) => res.status(400).json({
  success: false,
  error: `请选择要上传的${label}。`,
  code: 400
});

exports.uploadImage = async (req, res, next) => {
  try {
    if (!req.file) return missingFile(res, '图片');
    return res.json(buildUploadResponse(req, req.file, 'images'));
  } catch (error) {
    return next(error);
  }
};

exports.uploadVideo = async (req, res, next) => {
  try {
    if (!req.file) return missingFile(res, '视频');
    const payload = buildUploadResponse(req, req.file, 'videos');
    payload.data.duration = 0;
    return res.json(payload);
  } catch (error) {
    return next(error);
  }
};

exports.uploadAudio = async (req, res, next) => {
  try {
    if (!req.file) return missingFile(res, '音频');
    const payload = buildUploadResponse(req, req.file, 'audios');
    payload.data.duration = 0;
    return res.json(payload);
  } catch (error) {
    return next(error);
  }
};

exports.uploadFile = async (req, res, next) => {
  try {
    if (!req.file) return missingFile(res, '文件');
    return res.json(buildUploadResponse(req, req.file, 'files'));
  } catch (error) {
    return next(error);
  }
};
