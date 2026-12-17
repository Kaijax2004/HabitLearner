const { Category, Habit } = require('../models');

// 获取习惯分类
exports.getCategories = async (req, res, next) => {
  try {
    const categories = await Category.findAll({
      where: { user_id: req.userId },
      order: [['createdAt', 'DESC']]
    });

    const categoriesWithCount = await Promise.all(
      categories.map(async (cat) => {
        const habitCount = await Habit.count({
          where: {
            user_id: req.userId,
            category: cat.name
          }
        });
        return {
          ...cat.toJSON(),
          habitCount
        };
      })
    );

    res.json({
      success: true,
      data: categoriesWithCount,
      message: 'ok'
    });
  } catch (error) {
    next(error);
  }
};

// 创建自定义分类
exports.createCategory = async (req, res, next) => {
  try {
    const { name } = req.body;

    if (!name) {
      return res.status(400).json({
        success: false,
        error: '参数错误：name不能为空',
        code: 400
      });
    }

    const category = await Category.create({
      user_id: req.userId,
      name
    });

    res.status(201).json({
      success: true,
      data: {
        ...category.toJSON(),
        habitCount: 0
      },
      message: '创建成功'
    });
  } catch (error) {
    next(error);
  }
};

// 删除自定义分类
exports.deleteCategory = async (req, res, next) => {
  try {
    const { id } = req.params;

    const category = await Category.findOne({
      where: { id, user_id: req.userId }
    });

    if (!category) {
      return res.status(404).json({
        success: false,
        error: '分类不存在',
        code: 404
      });
    }

    // 将该分类下的习惯的分类字段设为null
    await Habit.update(
      { category: null },
      {
        where: {
          user_id: req.userId,
          category: category.name
        }
      }
    );

    await category.destroy();

    res.json({
      success: true,
      message: '删除成功'
    });
  } catch (error) {
    next(error);
  }
};

