const config = require('../config');

const normalizeEmail = (email = '') => String(email || '').trim().toLowerCase();

const getAdminEmails = () => config.admin.emails;

const isAdminEmail = (email) => getAdminEmails().includes(normalizeEmail(email));

const isAdminUser = (user) => user?.role === 'admin' || isAdminEmail(user?.email);

module.exports = {
  getAdminEmails,
  isAdminEmail,
  isAdminUser,
  normalizeEmail
};
