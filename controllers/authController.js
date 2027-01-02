const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const { db } = require('../config/database');
const { getJwtSecret } = require('../middleware/authMiddleware');
const { calculateDailyTargets } = require('../services/nutritionService');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function sanitizeUser(user) {
  return {
    id: user.id,
    first_name: user.first_name,
    last_name: user.last_name,
    email: user.email,
    date_of_birth: user.date_of_birth,
    gender: user.gender,
    height_cm: user.height_cm,
    weight_kg: user.weight_kg,
    dietary_preference: user.dietary_preference || 'any',
    created_at: user.created_at,
    updated_at: user.updated_at,
    targets: calculateDailyTargets(user)
  };
}

function signToken(userId) {
  return jwt.sign(
    { userId },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

/**
 * POST /api/auth/signup
 */
async function signup(req, res) {
  try {
    const {
      first_name,
      last_name,
      email,
      password,
      confirm_password,
      date_of_birth,
      gender,
      height_cm,
      weight_kg,
      dietary_preference
    } = req.body || {};

    const fName = String(first_name || '').trim();
    const lName = String(last_name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const pwd = String(password || '');
    const confirmPwd = String(confirm_password || '');

    if (!fName || !lName) {
      return res.status(400).json({ error: 'First name and last name are required.' });
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (pwd.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }
    if (confirm_password !== undefined && pwd !== confirmPwd) {
      return res.status(400).json({ error: 'Password and confirm password do not match.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists. Please log in instead.' });
    }

    const validGender = ['male', 'female', 'other'].includes(String(gender || '').toLowerCase())
      ? String(gender).toLowerCase()
      : null;

    const validDiet = ['any', 'vegetarian', 'vegan', 'eggetarian', 'non-vegetarian'].includes(
      String(dietary_preference || '').toLowerCase()
    )
      ? String(dietary_preference).toLowerCase()
      : 'any';

    const heightVal = height_cm !== undefined && height_cm !== '' ? Number(height_cm) : null;
    const weightVal = weight_kg !== undefined && weight_kg !== '' ? Number(weight_kg) : null;

    if (heightVal !== null && (Number.isNaN(heightVal) || heightVal < 50 || heightVal > 260)) {
      return res.status(400).json({ error: 'Height must be between 50 cm and 260 cm.' });
    }
    if (weightVal !== null && (Number.isNaN(weightVal) || weightVal < 20 || weightVal > 350)) {
      return res.status(400).json({ error: 'Weight must be between 20 kg and 350 kg.' });
    }

    let dobVal = null;
    if (date_of_birth) {
      const parsed = new Date(date_of_birth);
      if (Number.isNaN(parsed.getTime()) || parsed > new Date()) {
        return res.status(400).json({ error: 'Please provide a valid date of birth in the past.' });
      }
      dobVal = String(date_of_birth).slice(0, 10);
    }

    const passwordHash = await bcrypt.hash(pwd, 10);

    const result = db.prepare(`
      INSERT INTO users (
        first_name, last_name, email, password_hash,
        date_of_birth, gender, height_cm, weight_kg, dietary_preference
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(fName, lName, cleanEmail, passwordHash, dobVal, validGender, heightVal, weightVal, validDiet);

    const newUser = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
    const token = signToken(newUser.id);

    return res.status(201).json({
      message: 'Account created successfully! Welcome to NutriChef.',
      token,
      user: sanitizeUser(newUser)
    });
  } catch (err) {
    if (err && String(err.message).includes('UNIQUE constraint failed')) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    console.error('Signup error:', err);
    return res.status(500).json({ error: 'Failed to create account. Please try again.' });
  }
}

/**
 * POST /api/auth/login
 */
async function login(req, res) {
  try {
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const pwd = String(password || '');

    if (!cleanEmail || !pwd) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(cleanEmail);
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const match = await bcrypt.compare(pwd, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken(user.id);
    return res.json({
      message: 'Login successful.',
      token,
      user: sanitizeUser(user)
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Failed to log in. Please try again.' });
  }
}

/**
 * POST /api/auth/forgot-password
 * Secure token-based reset flow. In development mode without SMTP configured,
 * returns the reset token clearly labeled so users can complete the reset locally.
 */
async function forgotPassword(req, res) {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    const user = db.prepare('SELECT id, email FROM users WHERE LOWER(email) = ?').get(cleanEmail);

    // Generic message to avoid account enumeration in production
    const genericMsg = 'If an account matches that email, a password reset token has been generated.';

    if (!user) {
      return res.json({
        message: genericMsg,
        development_mode: process.env.NODE_ENV !== 'production'
      });
    }

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiryMinutes = Number(process.env.RESET_TOKEN_EXPIRES_MINUTES) || 30;
    const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();

    db.prepare(`
      UPDATE users
      SET reset_token_hash = ?, reset_token_expires_at = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(tokenHash, expiresAt, user.id);

    const isDev = process.env.NODE_ENV !== 'production';
    return res.json({
      message: isDev
        ? 'Development mode: Email delivery is not configured, so your password reset token is shown below.'
        : genericMsg,
      development_mode: isDev,
      ...(isDev ? { reset_token: rawToken, expires_at: expiresAt } : {})
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    return res.status(500).json({ error: 'Unable to process password reset request.' });
  }
}

/**
 * POST /api/auth/reset-password
 */
async function resetPassword(req, res) {
  try {
    const { token, new_password, confirm_password } = req.body || {};
    const rawToken = String(token || '').trim();
    const pwd = String(new_password || '');
    const confirmPwd = String(confirm_password || '');

    if (!rawToken) {
      return res.status(400).json({ error: 'Reset token is required.' });
    }
    if (pwd.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }
    if (confirm_password !== undefined && pwd !== confirmPwd) {
      return res.status(400).json({ error: 'New password and confirmation do not match.' });
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const user = db.prepare(`
      SELECT id, reset_token_expires_at FROM users WHERE reset_token_hash = ?
    `).get(tokenHash);

    if (!user) {
      return res.status(400).json({ error: 'Invalid or already used password reset token.' });
    }

    if (!user.reset_token_expires_at || new Date(user.reset_token_expires_at) < new Date()) {
      return res.status(400).json({ error: 'Password reset token has expired. Please request a new one.' });
    }

    const passwordHash = await bcrypt.hash(pwd, 10);
    db.prepare(`
      UPDATE users
      SET password_hash = ?, reset_token_hash = NULL, reset_token_expires_at = NULL, updated_at = datetime('now')
      WHERE id = ?
    `).run(passwordHash, user.id);

    return res.json({ message: 'Your password has been reset successfully. You can now log in.' });
  } catch (err) {
    console.error('Reset password error:', err);
    return res.status(500).json({ error: 'Failed to reset password. Please try again.' });
  }
}

module.exports = {
  signup,
  login,
  forgotPassword,
  resetPassword,
  sanitizeUser
};
