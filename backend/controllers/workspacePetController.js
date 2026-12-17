const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { buildAssetUrls } = require('../utils/assetUrls');
const { uploadDir } = require('../utils/upload');
const { WorkspacePet, WorkspacePetSetting } = require('../models');

const BUILTIN_PET = {
  id: 'builtin-baie',
  name: '默认像素宠物',
  description: 'HabitLearner 内置宠物。',
  sourceType: 'builtin',
  spritesheetUrl: '/assets/pet/baie/spritesheet.webp',
  previewUrl: '/assets/pet/baie/spritesheet.webp',
  stateMap: {
    idle: { row: 0, frames: 6, duration: 6400 },
    working: { row: 1, frames: 8, duration: 1250 },
    thinking: { row: 2, frames: 8, duration: 1250 },
    waiting: { row: 3, frames: 4, duration: 1050 },
    done: { row: 4, frames: 5, duration: 900 },
    sleeping: { row: 5, frames: 6, duration: 4200 }
  },
  config: {}
};

const DEFAULT_STATE_MAP = BUILTIN_PET.stateMap;
const VALID_SIZES = new Set(['large', 'medium', 'small']);
const UPLOADS_ROOT = uploadDir;
const PETS_ROOT = path.join(UPLOADS_ROOT, 'pets');

const ensureDir = async (dir) => {
  await fsp.mkdir(dir, { recursive: true });
};

const safeJsonParse = (value, fallback = {}) => {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch (_error) {
    return fallback;
  }
};

const sanitizeName = (value, fallback = 'pet') => {
  const text = String(value || '').trim();
  const normalized = text
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return normalized || fallback;
};

const normalizeRelativePath = (value) => {
  const normalized = String(value || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = normalized.split('/').filter((part) => part && part !== '.' && part !== '..');
  return segments.join(path.sep);
};

const readTextFile = async (filePath) => {
  try {
    return await fsp.readFile(filePath, 'utf8');
  } catch (_error) {
    return '';
  }
};

const findFile = (files, predicate) => files.find(predicate);

const resolveImportedRelativePath = (files, candidate, fallbackPredicate) => {
  const cleanCandidate = normalizeRelativePath(candidate || '').replace(/\\/g, '/');
  if (cleanCandidate) {
    const exact = files.find((file) => file.relativePath === cleanCandidate);
    if (exact) return exact.relativePath;

    const baseName = path.basename(cleanCandidate).toLowerCase();
    const byBaseName = files.find((file) => path.basename(file.relativePath || '').toLowerCase() === baseName);
    if (byBaseName) return byBaseName.relativePath;
  }

  return findFile(files, fallbackPredicate)?.relativePath || '';
};

const getBasePetStateMap = (pack = {}) => {
  const candidate = pack.stateMap || pack.states || pack.animationMap;
  if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
    const keys = ['idle', 'working', 'thinking', 'waiting', 'done', 'sleeping'];
    const normalized = {};
    keys.forEach((key) => {
      if (candidate[key] && typeof candidate[key] === 'object') {
        normalized[key] = {
          row: Number(candidate[key].row ?? candidate[key].line ?? candidate[key].index ?? 0),
          frames: Number(candidate[key].frames ?? candidate[key].frameCount ?? candidate[key].count ?? 1) || 1,
          duration: Number(candidate[key].duration ?? candidate[key].ms ?? candidate[key].interval ?? 1200) || 1200
        };
      }
    });
    if (Object.keys(normalized).length) {
      return { ...DEFAULT_STATE_MAP, ...normalized };
    }
  }

  return { ...DEFAULT_STATE_MAP };
};

const buildPetAssetUrls = (req, petRecord) => {
  const build = (relativePath) => {
    if (!relativePath) return null;
    const urls = buildAssetUrls(req, relativePath);
    return {
      path: urls.path,
      absoluteUrl: urls.absoluteUrl,
      publicUrl: urls.publicUrl,
      url: urls.publicUrl || urls.absoluteUrl || urls.path
    };
  };

  return {
    spritesheet: build(petRecord.spritesheet_path),
    preview: build(petRecord.preview_path),
    sourceSheet: build(petRecord.source_sheet_path),
    petJson: build(petRecord.pet_json_path),
    validation: build(petRecord.validation_path)
  };
};

const serializePet = (req, petRecord) => {
  const assetUrls = buildPetAssetUrls(req, petRecord);
  const config = petRecord.config && typeof petRecord.config === 'object' ? petRecord.config : {};
  return {
    id: petRecord.id,
    name: petRecord.name,
    description: petRecord.description || '',
    folderName: petRecord.folder_name || '',
    sourceType: 'uploaded',
    assetDir: petRecord.asset_dir,
    spritesheetPath: petRecord.spritesheet_path,
    previewPath: petRecord.preview_path || '',
    sourceSheetPath: petRecord.source_sheet_path || '',
    petJsonPath: petRecord.pet_json_path || '',
    validationPath: petRecord.validation_path || '',
    spritesheetUrl: assetUrls.spritesheet?.url || '',
    previewUrl: assetUrls.preview?.url || assetUrls.spritesheet?.url || '',
    sourceSheetUrl: assetUrls.sourceSheet?.url || '',
    petJsonUrl: assetUrls.petJson?.url || '',
    validationUrl: assetUrls.validation?.url || '',
    stateMap: petRecord.state_map && typeof petRecord.state_map === 'object' ? petRecord.state_map : getBasePetStateMap(config),
    config,
    createdAt: petRecord.createdAt,
    updatedAt: petRecord.updatedAt
  };
};

const ensurePetSetting = async (userId) => {
  const [setting] = await WorkspacePetSetting.findOrCreate({
    where: { user_id: userId },
    defaults: {
      user_id: userId,
      active_pet_id: null,
      size: 'large'
    }
  });
  return setting;
};

const listPets = async (req, res, next) => {
  try {
    const [setting, pets] = await Promise.all([
      ensurePetSetting(req.userId),
      WorkspacePet.findAll({
        where: { user_id: req.userId },
        order: [['createdAt', 'DESC']]
      })
    ]);

    res.json({
      success: true,
      data: {
        builtinPet: BUILTIN_PET,
        setting: {
          activePetId: setting.active_pet_id,
          size: setting.size
        },
        pets: pets.map((pet) => serializePet(req, pet))
      },
      message: '获取成功',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

const importPetPack = async (req, res, next) => {
  try {
    const files = Array.isArray(req.files) ? req.files : [];
    if (!files.length) {
      return res.status(400).json({ success: false, error: '请上传宠物文件夹中的文件', code: 400 });
    }

    const rootFolderName = sanitizeName(req.body.folderName || files[0].originalname.split(/[\\/]/)[0] || 'pet');
    const importId = `pet-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const assetDirRelative = `/uploads/pets/${req.userId}/${importId}`;
    const assetDirAbsolute = path.join(UPLOADS_ROOT, 'pets', String(req.userId), importId);

    await ensureDir(assetDirAbsolute);

    const importedFiles = [];
    for (const file of files) {
      const relativeFromFolder = normalizeRelativePath(file.originalname || file.filename || file.fieldname);
      const safeRelative = relativeFromFolder || path.basename(file.filename || file.originalname || 'asset');
      const targetPath = path.join(assetDirAbsolute, safeRelative);
      const normalizedTarget = path.normalize(targetPath);
      if (!normalizedTarget.startsWith(assetDirAbsolute)) {
        continue;
      }

      await ensureDir(path.dirname(normalizedTarget));
      await fsp.copyFile(file.path, normalizedTarget);
      importedFiles.push({
        ...file,
        savedPath: normalizedTarget,
        relativePath: safeRelative.replace(/\\/g, '/')
      });
    }

    const petJsonFile = findFile(importedFiles, (file) => path.basename(file.relativePath || '').toLowerCase() === 'pet.json');
    const petJson = petJsonFile ? safeJsonParse(await readTextFile(petJsonFile.savedPath), {}) : {};

    const spritesheetCandidate = resolveImportedRelativePath(
      importedFiles,
      petJson.spritesheetPath || petJson.spriteSheetPath || petJson.sheetPath,
      (file) => /spritesheet\.(png|webp|jpg|jpeg|gif|bmp)$/i.test(path.basename(file.relativePath || ''))
        || /sheet\.(png|webp|jpg|jpeg|gif|bmp)$/i.test(path.basename(file.relativePath || ''))
    );

    const previewCandidate = resolveImportedRelativePath(
      importedFiles,
      petJson.previewPath,
      (file) => /^preview\.(png|webp|jpg|jpeg|gif|bmp)$/i.test(path.basename(file.relativePath || ''))
    );

    const sourceSheetCandidate = resolveImportedRelativePath(
      importedFiles,
      petJson.sourceSheetPath,
      (file) => /^source-sheet\.(png|webp|jpg|jpeg|gif|bmp)$/i.test(path.basename(file.relativePath || ''))
    );

    const validationCandidate = resolveImportedRelativePath(
      importedFiles,
      petJson.validationPath,
      (file) => /^validation\.json$/i.test(path.basename(file.relativePath || ''))
    );

    const spritesheetRelativePath = spritesheetCandidate ? `${assetDirRelative}/${spritesheetCandidate}` : '';
    if (!spritesheetRelativePath) {
      return res.status(400).json({ success: false, error: '宠物文件夹中未找到 spritesheet 图片', code: 400 });
    }

    const petName = String(req.body.name || petJson.displayName || rootFolderName || '未命名宠物').trim().slice(0, 120);
    const description = String(req.body.description || petJson.description || '').trim();
    const stateMap = getBasePetStateMap(petJson);
    const config = {
      ...safeJsonParse(JSON.stringify(petJson), {}),
      folderName: rootFolderName,
      importedFrom: 'folder-upload'
    };

    const pet = await WorkspacePet.create({
      user_id: req.userId,
      name: petName,
      description,
      folder_name: rootFolderName,
      asset_dir: assetDirRelative,
      spritesheet_path: spritesheetRelativePath,
      preview_path: previewCandidate ? `${assetDirRelative}/${previewCandidate}` : null,
      source_sheet_path: sourceSheetCandidate ? `${assetDirRelative}/${sourceSheetCandidate}` : null,
      pet_json_path: petJsonFile ? `${assetDirRelative}/${petJsonFile.relativePath}` : null,
      validation_path: validationCandidate ? `${assetDirRelative}/${validationCandidate}` : null,
      state_map: stateMap,
      config
    });

    for (const file of importedFiles) {
      try {
        await fsp.unlink(file.path);
      } catch (_error) {
        // Ignore temp file cleanup failures.
      }
    }

    const setting = await ensurePetSetting(req.userId);
    setting.active_pet_id = pet.id;
    if (!VALID_SIZES.has(setting.size)) setting.size = 'large';
    await setting.save();

    res.status(201).json({
      success: true,
      data: {
        pet: serializePet(req, pet),
        setting: {
          activePetId: setting.active_pet_id,
          size: setting.size
        }
      },
      message: '宠物文件夹已导入',
      code: 201
    });
  } catch (error) {
    next(error);
  }
};

const updateSetting = async (req, res, next) => {
  try {
    const setting = await ensurePetSetting(req.userId);
    const activePetId = req.body.activePetId === null || req.body.activePetId === ''
      ? null
      : Number(req.body.activePetId);
    const size = VALID_SIZES.has(req.body.size) ? req.body.size : setting.size;

    if (activePetId !== null) {
      const pet = await WorkspacePet.findOne({
        where: { id: activePetId, user_id: req.userId }
      });
      if (!pet) {
        return res.status(404).json({ success: false, error: '宠物不存在', code: 404 });
      }
    }

    setting.active_pet_id = Number.isInteger(activePetId) ? activePetId : null;
    setting.size = size;
    await setting.save();

    res.json({
      success: true,
      data: {
        activePetId: setting.active_pet_id,
        size: setting.size
      },
      message: '宠物设置已保存',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

const activatePet = async (req, res, next) => {
  try {
    const petId = Number(req.params.id);
    const pet = await WorkspacePet.findOne({ where: { id: petId, user_id: req.userId } });
    if (!pet) {
      return res.status(404).json({ success: false, error: '宠物不存在', code: 404 });
    }

    const setting = await ensurePetSetting(req.userId);
    setting.active_pet_id = pet.id;
    await setting.save();

    res.json({
      success: true,
      data: {
        pet: serializePet(req, pet),
        setting: {
          activePetId: setting.active_pet_id,
          size: setting.size
        }
      },
      message: '宠物已切换',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

const deletePet = async (req, res, next) => {
  try {
    const petId = Number(req.params.id);
    const pet = await WorkspacePet.findOne({ where: { id: petId, user_id: req.userId } });
    if (!pet) {
      return res.status(404).json({ success: false, error: '宠物不存在', code: 404 });
    }

    const setting = await ensurePetSetting(req.userId);
    const wasActive = Number(setting.active_pet_id) === Number(pet.id);

    await pet.destroy();

    const relativeInsideUploads = String(pet.asset_dir || '').replace(/^\/?uploads\/?/, '');
    const absoluteDir = path.join(UPLOADS_ROOT, relativeInsideUploads);
    await fsp.rm(absoluteDir, { recursive: true, force: true });

    if (wasActive) {
      setting.active_pet_id = null;
      await setting.save();
    }

    res.json({
      success: true,
      data: {
        deletedId: pet.id,
        activePetId: setting.active_pet_id,
        size: setting.size
      },
      message: '宠物已删除',
      code: 200
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  listPets,
  importPetPack,
  updateSetting,
  activatePet,
  deletePet
};
