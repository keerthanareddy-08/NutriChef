const { db, hydrateRecipe } = require('../config/database');
const {
  estimateMealNutrition,
  getLocalDateString
} = require('../services/nutritionService');
const { getDailyContext } = require('../services/recommendationService');

/**
 * POST /api/meals
 * Logs a consumed meal (from recipe_id, estimated free-text description, or manual macros).
 * Prevents duplicate breakfast/lunch/dinner entries for the same user + date.
 */
function logMeal(req, res) {
  try {
    const {
      date,
      meal_type,
      recipe_id,
      description,
      calories,
      protein,
      carbohydrates,
      fat,
      fiber,
      replace_existing
    } = req.body || {};

    const cleanDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getLocalDateString();
    const cleanType = String(meal_type || '').toLowerCase();

    if (!['breakfast', 'lunch', 'dinner', 'snack'].includes(cleanType)) {
      return res.status(400).json({ error: 'meal_type must be breakfast, lunch, dinner, or snack.' });
    }

    // Check duplicate for main meal slots
    if (cleanType !== 'snack') {
      const existing = db.prepare(`
        SELECT id FROM meals WHERE user_id = ? AND date = ? AND meal_type = ?
      `).get(req.user.id, cleanDate, cleanType);

      if (existing && !replace_existing) {
        const ctx = getDailyContext(req.user, cleanDate);
        return res.status(200).json({
          duplicate: true,
          message: `You have already logged ${cleanType} for today.`,
          ...ctx
        });
      }

      if (existing && replace_existing) {
        db.prepare('DELETE FROM meals WHERE id = ? AND user_id = ?').run(existing.id, req.user.id);
      }
    }

    let finalRecipeId = null;
    let finalDesc = String(description || '').trim();
    let nut = {
      calories: 0,
      protein: 0,
      carbohydrates: 0,
      fat: 0,
      fiber: 0
    };
    let source = 'manual';
    let estimationNote = null;

    if (recipe_id) {
      const recipeRow = db.prepare('SELECT * FROM recipes WHERE id = ?').get(Number(recipe_id));
      if (!recipeRow) {
        return res.status(404).json({ error: 'Selected recipe was not found.' });
      }
      const recipe = hydrateRecipe(recipeRow);
      finalRecipeId = recipe.id;
      finalDesc = finalDesc || recipe.name;
      nut = {
        calories: recipe.calories,
        protein: recipe.protein,
        carbohydrates: recipe.carbohydrates,
        fat: recipe.fat,
        fiber: recipe.fiber
      };
      source = 'recipe';
    } else if (calories !== undefined && calories !== '' && !Number.isNaN(Number(calories))) {
      nut = {
        calories: Math.max(0, Number(calories)),
        protein: Math.max(0, Number(protein) || 0),
        carbohydrates: Math.max(0, Number(carbohydrates) || 0),
        fat: Math.max(0, Number(fat) || 0),
        fiber: Math.max(0, Number(fiber) || 0)
      };
      finalDesc = finalDesc || `Custom ${cleanType}`;
      source = 'manual';
    } else if (finalDesc) {
      const allRecipes = db.prepare('SELECT * FROM recipes').all().map(hydrateRecipe);
      const est = estimateMealNutrition(finalDesc, allRecipes);
      finalRecipeId = est.recipe_id || null;
      nut = {
        calories: est.calories,
        protein: est.protein,
        carbohydrates: est.carbohydrates,
        fat: est.fat,
        fiber: est.fiber
      };
      source = est.source;
      estimationNote = est.note;
    } else {
      return res.status(400).json({ error: 'Please select a recipe or enter a meal description.' });
    }

    const result = db.prepare(`
      INSERT INTO meals (
        user_id, date, meal_type, recipe_id, description,
        calories, protein, carbohydrates, fat, fiber, source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.user.id,
      cleanDate,
      cleanType,
      finalRecipeId,
      finalDesc,
      nut.calories,
      nut.protein,
      nut.carbohydrates,
      nut.fat,
      nut.fiber,
      source
    );

    const ctx = getDailyContext(req.user, cleanDate);

    return res.status(201).json({
      message: `${cleanType.charAt(0).toUpperCase() + cleanType.slice(1)} recorded successfully.`,
      estimation_note: estimationNote,
      meal_id: result.lastInsertRowid,
      ...ctx
    });
  } catch (err) {
    if (err && String(err.message).includes('UNIQUE constraint failed')) {
      const cleanDate = req.body?.date || getLocalDateString();
      const ctx = getDailyContext(req.user, cleanDate);
      return res.status(200).json({
        duplicate: true,
        message: `You have already logged ${req.body?.meal_type} for today.`,
        ...ctx
      });
    }
    console.error('Log meal error:', err);
    return res.status(500).json({ error: 'Failed to log meal.' });
  }
}

/**
 * GET /api/meals
 * Query params: date (YYYY-MM-DD) or limit (default 30 for history)
 */
function getMeals(req, res) {
  try {
    const dateParam = req.query.date;
    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      const ctx = getDailyContext(req.user, dateParam);
      return res.json(ctx);
    }

    const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
    const meals = db.prepare(`
      SELECT m.*, r.name AS recipe_name, r.meal_category AS recipe_category
      FROM meals m
      LEFT JOIN recipes r ON r.id = m.recipe_id
      WHERE m.user_id = ?
      ORDER BY m.date DESC, m.created_at DESC
      LIMIT ?
    `).all(req.user.id, limit);

    return res.json({ meals });
  } catch (err) {
    console.error('Get meals error:', err);
    return res.status(500).json({ error: 'Failed to fetch meals.' });
  }
}

/**
 * DELETE /api/meals/:id
 */
function deleteMeal(req, res) {
  try {
    const mealId = Number(req.params.id);
    const meal = db.prepare('SELECT * FROM meals WHERE id = ? AND user_id = ?').get(mealId, req.user.id);
    if (!meal) {
      return res.status(404).json({ error: 'Meal entry not found.' });
    }
    db.prepare('DELETE FROM meals WHERE id = ? AND user_id = ?').run(mealId, req.user.id);
    const ctx = getDailyContext(req.user, meal.date);
    return res.json({ message: 'Meal removed.', ...ctx });
  } catch (err) {
    console.error('Delete meal error:', err);
    return res.status(500).json({ error: 'Failed to delete meal.' });
  }
}

module.exports = {
  logMeal,
  getMeals,
  deleteMeal
};
