const multer = require('multer');
const path = require('path');
const fs = require('fs');
const objectStorage = require('./objectStorage');

// 上传链路：STORAGE_DRIVER=s3 且 R2 配置齐全时走对象存储（utils/objectStorage.js），
// 否则（或 R2 上传失败且 STORAGE_FALLBACK_LOCAL!=false 时）回退本地磁盘 uploads/。
// 分类可见性：images/videos/audios/icons/feedback = 公开媒体桶；
// files = 私有文档桶（返回 presigned URL）；pets 导入包需要本地文件处理，恒本地。
// 注意：R2 模式下文件先缓冲进内存再 PUT（上限即各分类 fileSize，视频/文件 100MB），
// 并发大文件上传时注意内存；本地模式仍是 multer diskStorage 流式落盘，行为不变。
// Keep uploads anchored to the API project by default, regardless of the
// directory used to start node/pm2/systemd.
const uploadDir = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.resolve(__dirname, '..', 'uploads');
const imageDir = path.join(uploadDir, 'images');
const videoDir = path.join(uploadDir, 'videos');
const audioDir = path.join(uploadDir, 'audios');
const fileDir = path.join(uploadDir, 'files');
const iconDir = path.join(uploadDir, 'icons');
const petDir = path.join(uploadDir, 'pets');
const feedbackDir = path.join(uploadDir, 'feedback');
const petImportDir = path.join(process.cwd(), '.pet-imports');

[uploadDir, imageDir, videoDir, audioDir, fileDir, iconDir, petDir, feedbackDir, petImportDir].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

const makeFilename = (file) => {
  const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
  const ext = path.extname(file.originalname).toLowerCase();
  return file.fieldname + '-' + uniqueSuffix + ext;
};

// 本地磁盘存储（原行为）
const createDiskStorage = (targetDir) => multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, targetDir);
  },
  filename: (req, file, cb) => {
    cb(null, makeFilename(file));
  }
});

/**
 * 混合存储引擎：R2 启用时缓冲 -> putObject，req.file 额外带
 * { key, url, publicUrl, presignedUrl, storageDriver:'s3', visibility, bucket }；
 * 本地/回退时 req.file 带 { url:'/uploads/<category>/<filename>', storageDriver:'local'|'local-fallback' }。
 * filename 两种模式下都存在，旧控制器拼 /uploads/... 的逻辑由 storedFileUrl() 统一接管。
 */
const createHybridStorage = ({ category, targetDir, visibility = 'public', localOnly = false }) => {
  const diskStorage = createDiskStorage(targetDir);
  return {
    _handleFile(req, file, cb) {
      if (localOnly || !objectStorage.isObjectStorageEnabled()) {
        return diskStorage._handleFile(req, file, (err, info) => {
          if (err) return cb(err);
          cb(null, {
            ...info,
            url: `/uploads/${category}/${info.filename}`,
            storageDriver: 'local',
            visibility
          });
        });
      }
      const chunks = [];
      file.stream.on('data', (chunk) => chunks.push(chunk));
      file.stream.on('error', cb);
      file.stream.on('end', async () => {
        const body = Buffer.concat(chunks);
        const filename = makeFilename(file);
        const now = new Date();
        const yyyy = now.getUTCFullYear();
        const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
        const key = `${category}/${yyyy}/${mm}/${filename}`;
        try {
          const stored = await objectStorage.putObject({
            key,
            body,
            contentType: file.mimetype,
            visibility
          });
          cb(null, {
            filename,
            size: body.length,
            key: stored.key,
            bucket: stored.bucket,
            url: stored.url,
            publicUrl: stored.publicUrl,
            presignedUrl: stored.presignedUrl,
            path: stored.url,
            storageDriver: 's3',
            visibility
          });
        } catch (error) {
          if (!objectStorage.getStorageConfig().fallbackLocal) return cb(error);
          console.warn(`[upload] R2 上传失败，回退本地磁盘 (${category}/${filename}): ${error.message}`);
          try {
            const localPath = path.join(targetDir, filename);
            await fs.promises.writeFile(localPath, body);
            cb(null, {
              filename,
              size: body.length,
              destination: targetDir,
              path: localPath,
              url: `/uploads/${category}/${filename}`,
              storageDriver: 'local-fallback',
              storageError: error.message,
              visibility
            });
          } catch (writeError) {
            cb(writeError);
          }
        }
      });
    },
    _removeFile(req, file, cb) {
      // multer 出错清理时调用；尽力删除，不阻塞
      if (file.storageDriver === 's3' && file.key) {
        objectStorage.deleteObject(file.key, { visibility: file.visibility || visibility })
          .then(() => cb(null))
          .catch(() => cb(null));
        return;
      }
      if (file.path && !/^https?:\/\//i.test(file.path)) {
        fs.unlink(file.path, () => cb(null));
        return;
      }
      cb(null);
    }
  };
};

// 控制器统一取已存文件对外 URL：R2 直链/签名 URL 优先，其次本地 /uploads 路径
const storedFileUrl = (file, category) => {
  if (!file) return '';
  if (file.url) return file.url;
  if (file.filename && category) return `/uploads/${category}/${file.filename}`;
  return '';
};

// 删除已存文件：传 req.file、或已存 URL（公开直链/本地路径），尽力而为不抛错
const removeStoredFile = async (fileOrUrl, { category, visibility = 'public' } = {}) => {
  try {
    if (fileOrUrl && typeof fileOrUrl === 'object') {
      if (fileOrUrl.storageDriver === 's3' && fileOrUrl.key) {
        await objectStorage.deleteObject(fileOrUrl.key, { visibility: fileOrUrl.visibility || visibility });
      } else if (fileOrUrl.path && !/^https?:\/\//i.test(fileOrUrl.path) && fs.existsSync(fileOrUrl.path)) {
        fs.unlinkSync(fileOrUrl.path);
      } else if (fileOrUrl.filename && category) {
        const localPath = path.join(uploadDir, category, fileOrUrl.filename);
        if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
      }
      return;
    }
    const value = String(fileOrUrl || '');
    if (!value) return;
    const key = objectStorage.keyFromUrl(value);
    if (key && objectStorage.isObjectStorageEnabled()) {
      await objectStorage.deleteObject(key, { visibility });
      return;
    }
    if (value.startsWith('/uploads/') || value.startsWith('uploads/')) {
      const localPath = path.join(uploadDir, value.replace(/^\/?uploads\/?/i, ''));
      if (localPath.startsWith(uploadDir) && fs.existsSync(localPath)) fs.unlinkSync(localPath);
    }
  } catch (error) {
    console.warn(`[upload] 删除已存文件失败（忽略）: ${error.message}`);
  }
};

// 文件过滤器
// SVG 可内嵌脚本（存储型 XSS），全站禁传；改扩展名也拦（看 mimetype）
const isSvgUpload = (file) => path.extname(file.originalname).toLowerCase() === '.svg'
  || String(file.mimetype || '').toLowerCase() === 'image/svg+xml';

const fileFilter = (allowedTypes) => (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (isSvgUpload(file)) {
    const error = new Error('不支持 SVG 文件，请改用 PNG/JPG/WebP');
    error.status = 400;
    error.code = 'SVG_NOT_ALLOWED';
    cb(error, false);
  } else if (allowedTypes.includes(ext)) {
    cb(null, true);
  } else {
    const error = new Error(`不支持的文件类型，仅支持: ${allowedTypes.join(', ')}`);
    error.status = 400;
    error.code = 'INVALID_FILE_TYPE';
    cb(error, false);
  }
};

// 图片上传配置
const imageUpload = multer({
  storage: createHybridStorage({ category: 'images', targetDir: imageDir }),
  fileFilter: fileFilter(['.jpg', '.jpeg', '.png', '.gif', '.webp']),
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB
  }
});

// 视频上传配置
const videoUpload = multer({
  storage: createHybridStorage({ category: 'videos', targetDir: videoDir }),
  fileFilter: fileFilter(['.mp4', '.webm', '.ogg']),
  limits: {
    fileSize: 100 * 1024 * 1024 // 100MB
  }
});

// 音频上传配置
const audioUpload = multer({
  storage: createHybridStorage({ category: 'audios', targetDir: audioDir }),
  fileFilter: fileFilter(['.mp3', '.wav', '.ogg', '.m4a']),
  limits: {
    fileSize: 50 * 1024 * 1024 // 50MB
  }
});

// 通用文件/文档：私有桶 + presigned URL，不公开直链
const fileUpload = multer({
  storage: createHybridStorage({ category: 'files', targetDir: fileDir, visibility: 'private' }),
  fileFilter: fileFilter([
    '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
    '.txt', '.md', '.csv', '.json', '.zip', '.rar', '.7z',
    '.jpg', '.jpeg', '.png', '.gif', '.webp',
    '.mp3', '.wav', '.ogg', '.m4a', '.mp4', '.webm'
  ]),
  limits: {
    fileSize: 100 * 1024 * 1024
  }
});

// 图标上传配置
const iconUpload = multer({
  storage: createHybridStorage({ category: 'icons', targetDir: iconDir }),
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
    const allowedExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();

    if (allowedTypes.includes(file.mimetype) && allowedExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('不支持的文件类型，仅支持 JPG、PNG、GIF、WebP 格式（SVG 已禁用）'), false);
    }
  },
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
    files: 1
  }
});

// 宠物导入包要在本地解包处理，恒本地
const petPackUpload = multer({
  storage: createHybridStorage({ category: 'pets', targetDir: petImportDir, localOnly: true }),
  fileFilter: fileFilter([
    '.json', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.txt', '.md'
  ]),
  limits: {
    fileSize: 20 * 1024 * 1024,
    files: 20
  }
});

const feedbackUpload = multer({
  storage: createHybridStorage({ category: 'feedback', targetDir: feedbackDir }),
  fileFilter: fileFilter(['.jpg', '.jpeg', '.png', '.gif', '.webp']),
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 1
  }
});
module.exports = {
  imageUpload,
  videoUpload,
  audioUpload,
  fileUpload,
  iconUpload,
  petPackUpload,
  feedbackUpload,
  uploadDir,
  storedFileUrl,
  removeStoredFile
};
