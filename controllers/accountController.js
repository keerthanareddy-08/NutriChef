const bcrypt = require('bcryptjs');
const { db } = require('../config/database');
const { sanitizeUser } = require('./authController');

/**
 * GET /api/account
 */
function getAccount(req, res) {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    return res.json({ user: sanitizeUser(user) });
  } catch (err) {
    console.error('Get account error:', err);
    return res.status(500).json({ error: 'Failed to load account details.' });
  }
}

/**
 * PUT /api/account
 * Supports updating profile info and/or changing password.
 */
async function updateAccount(req, res) {
  try {
    const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!current) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    const {
      first_name,
      last_name,
      date_of_birth,
      gender,
      height_cm,
      weight_kg,
      dietary_preference,
      current_password,
      new_password,
      confirm_new_password
    } = req.body || {};

    const fName = first_name !== undefined ? String(first_name).trim() : current.first_name;
    const lName = last_name !== undefined ? String(last_name).trim() : current.last_name;

    if (!fName || !lName) {
      return res.status(400).json({ error: 'First name and last name cannot be empty.' });
    }

    let validGender = current.gender;
    if (gender !== undefined) {
      const g = String(gender || '').toLowerCase();
      if (g === '') {
        validGender = null;
      } else if (['male', 'female', 'other'].includes(g)) {
        validGender = g;
      } else {
        return res.status(400).json({ error: 'Invalid gender value.' });
      }
    }

    let validDiet = current.dietary_preference || 'any';
    if (dietary_preference !== undefined) {
      const d = String(dietary_preference || '').toLowerCase();
      if (['any', 'vegetarian', 'vegan', 'eggetarian', 'non-vegetarian'].includes(d)) {
        validDiet = d;
      }
    }

    let heightVal = current.height_cm;
    if (height_cm !== undefined) {
      if (height_cm === '' || height_cm === null) {
        heightVal = null;
      } else {
        heightVal = Number(height_cm);
        if (Number.isNaN(heightVal) || heightVal < 50 || heightVal > 260) {
          return res.status(400).json({ error: 'Height must be between 50 cm and 260 cm.' });
        }
      }
    }

    let weightVal = current.weight_kg;
    if (weight_kg !== undefined) {
      if (weight_kg === '' || weight_kg === null) {
        weightVal = null;
      } else {
        weightVal = Number(weight_kg);
        if (Number.isNaN(weightVal) || weightVal < 20 || weightVal > 350) {
          return res.status(400).json({ error: 'Weight must be between 20 kg and 350 kg.' });
        }
      }
    }

    let dobVal = current.date_of_birth;
    if (date_of_birth !== undefined) {
      if (!date_of_birth) {
        dobVal = null;
      } else {
        const parsed = new Date(date_of_birth);
        if (Number.isNaN(parsed.getTime()) || parsed > new Date()) {
          return res.status(400).json({ error: 'Date of birth must be a valid date in the past.' });
        }
        dobVal = String(date_of_birth).slice(0, 10);
      }
    }

    // Optional password change
    let passwordHash = current.password_hash;
    if (new_password) {
      if (!current_password) {
        return res.status(400).json({ error: 'Current password is required to set a new password.' });
      }
      const match = await bcrypt.compare(String(current_password), current.password_hash);
      if (!match) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
      if (String(new_password).length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
      }
      if (confirm_new_password !== undefined && new_password !== confirm_new_password) {
        return res.status(400).json({ error: 'New password and confirmation do not match.' });
      }
      passwordHash = await bcrypt.hash(String(new_password), 10);
    }

    db.prepare(`
      UPDATE users
      SET first_name = ?, last_name = ?, date_of_birth = ?, gender = ?,
          height_cm = ?, weight_kg = ?, dietary_preference = ?,
          password_hash = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(fName, lName, dobVal, validGender, heightVal, weightVal, validDiet, passwordHash, req.user.id);

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    return res.json({
      message: new_password ? 'Profile and password updated successfully.' : 'Profile updated successfully.',
      user: sanitizeUser(updated)
    });
  } catch (err) {
    console.error('Update account error:', err);
    return res.status(500).json({ error: 'Failed to update account details.' });
  }
}

module.exports = {
  getAccount,
  updateAccount
};
