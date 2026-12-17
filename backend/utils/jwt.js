const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('./secrets');

const generateToken = (userId, tokenVersion = 0) => {
  return jwt.sign(
    { userId, tv: Number(tokenVersion) || 0 },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

const verifyToken = (token) => jwt.verify(token, getJwtSecret());

module.exports = {
  generateToken,
  verifyToken
};
