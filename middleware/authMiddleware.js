const jwt = require('jsonwebtoken');
const { db } = require('../config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'nutrichef_dev_secret_change_in_production';

function getJwtSecret() {
  return process.env.JWT_SECRET || JWT_SECRET;
}

function authMiddleware(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: 'Authentication required. Please log in to continue.'
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        error: 'Authentication token is missing.'
      });
    }

    const payload = jwt.verify(token, getJwtSecret());
    const user = db.prepare(`
      SELECT id, first_name, last_name, email, date_of_birth, gender,
             height_cm, weight_kg, dietary_preference, created_at, updated_at
      FROM users
      WHERE id = ?
    `).get(payload.userId);

    if (!user) {
      return res.status(401).json({
        error: 'Account associated with this token no longer exists.'
      });
    }

    req.user = user;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        error: 'Your session has expired. Please log in again.'
      });
    }
    return res.status(401).json({
      error: 'Invalid authentication token. Please log in again.'
    });
  }
}

module.exports = {
  authMiddleware,
  getJwtSecret
};
