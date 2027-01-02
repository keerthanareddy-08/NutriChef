const express = require('express');
const { db, hydrateRecipe } = require('../config/database');

const router = express.Router();

/**
 * GET /api/recipes/count
 */
router.get('/count', (req, res) => {
  try {
    const total = db.prepare('SELECT COUNT(*) AS count FROM recipes').get().count;
    const byCategoryRows = db.prepare(`
      SELECT meal_category, COUNT(*) AS count
      FROM recipes
      GROUP BY meal_category
    `).all();
    const byDietRows = db.prepare(`
      SELECT dietary_category, COUNT(*) AS count
      FROM recipes
      GROUP BY dietary_category
    `).all();

    const by_category = {};
    for (const r of byCategoryRows) by_category[r.meal_category] = r.count;

    const by_diet = {};
    for (const r of byDietRows) by_diet[r.dietary_category] = r.count;

    return res.json({ count: total, by_category, by_diet });
  } catch (err) {
    console.error('Recipe count error:', err);
    return res.status(500).json({ error: 'Failed to count recipes.' });
  }
});

/**
 * GET /api/recipes
 * Supports filtering by category, diet, search, and pagination.
 */
router.get('/', (req, res) => {
  try {
    const { category, diet, search, limit, offset } = req.query;
    const conditions = [];
    const params = [];

    if (category && ['breakfast', 'lunch', 'dinner', 'snack'].includes(String(category).toLowerCase())) {
      conditions.push('meal_category = ?');
      params.push(String(category).toLowerCase());
    }

    if (diet && ['vegetarian', 'vegan', 'eggetarian', 'non-vegetarian'].includes(String(diet).toLowerCase())) {
      conditions.push('dietary_category = ?');
      params.push(String(diet).toLowerCase());
    }

    if (search && String(search).trim()) {
      const term = `%${String(search).trim().toLowerCase()}%`;
      conditions.push('(LOWER(name) LIKE ? OR LOWER(ingredients) LIKE ? OR LOWER(description) LIKE ? OR LOWER(tags) LIKE ?)');
      params.push(term, term, term, term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const maxLimit = Math.min(Math.max(Number(limit) || 50, 1), 300);
    const startOffset = Math.max(Number(offset) || 0, 0);

    const total = db.prepare(`SELECT COUNT(*) AS count FROM recipes ${whereClause}`).get(...params).count;
    const rows = db.prepare(`
      SELECT * FROM recipes ${whereClause}
      ORDER BY id ASC
      LIMIT ? OFFSET ?
    `).all(...params, maxLimit, startOffset);

    return res.json({
      total,
      limit: maxLimit,
      offset: startOffset,
      recipes: rows.map(hydrateRecipe)
    });
  } catch (err) {
    console.error('List recipes error:', err);
    return res.status(500).json({ error: 'Failed to load recipes.' });
  }
});

/**
 * GET /api/recipes/:id
 */
router.get('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid recipe ID.' });
    }
    const row = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ error: 'Recipe not found.' });
    }
    return res.json({ recipe: hydrateRecipe(row) });
  } catch (err) {
    console.error('Get recipe error:', err);
    return res.status(500).json({ error: 'Failed to load recipe details.' });
  }
});

module.exports = router;
