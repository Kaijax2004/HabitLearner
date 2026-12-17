require('dotenv').config();

const { Op } = require('sequelize');
const { sequelize, User, UserSocialIdentity } = require('../models');

const run = async () => {
  const now = new Date();
  const users = await User.findAll({
    where: {
      status: 'deletion_pending',
      deletionScheduledAt: { [Op.lte]: now }
    }
  });

  for (const user of users) {
    await sequelize.transaction(async (transaction) => {
      await UserSocialIdentity.destroy({
        where: { user_id: user.id },
        transaction
      });

      user.username = null;
      user.nickname = '已注销用户';
      user.email = null;
      user.password = null;
      user.avatar = null;
      user.emailVerifiedAt = null;
      user.emailBoundAt = null;
      user.lastLoginIp = null;
      user.lastLoginLocation = null;
      user.lastLoginProvider = null;
      user.status = 'deleted';
      user.deletedAt = now;
      await user.save({ transaction });
    });

    console.log(`Purged deleted user #${user.id}`);
  }

  console.log(`Done. Purged ${users.length} user(s).`);
};

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close();
  });
