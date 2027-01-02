const { db, hydrateRecipe } = require('../config/database');
const { getLocalDateString } = require('../services/nutritionService');
const {
  getDailyContext,
  generateOrUpdateDailyPlan
} = require('../services/recommendationService');
const { normalizeIngredientList } = require('../services/ingredientRecognitionService');

/**
 * GET /api/home
 * Returns user profile, current meal period, nutrition targets, consumed totals,
 * remaining nutrients, required previous meal prompts, and today's plan (without regenerating!).
 */
function getHomeData(req, res) {
  try {
    const dateParam = req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : getLocalDateString();
    const hourParam = req.query.hour !== undefined && req.query.hour !== ''
      ? Number(req.query.hour)
      : undefined;

    const ctx = getDailyContext(req.user, dateParam, hourParam);

    // Count saved recipes for badge
    const savedCount = db.prepare('SELECT COUNT(*) AS count FROM saved_recipes WHERE user_id = ?').get(req.user.id).count;

    // Fetch current meal recommendation from existing plan (do NOT regenerate on refresh/re-login)
    const currentRecommendation = ctx.plan ? ctx.plan[ctx.mealPeriod.period] || null : null;

    return res.json({
      user: {
        id: req.user.id,
        first_name: req.user.first_name,
        last_name: req.user.last_name,
        email: req.user.email,
        dietary_preference: req.user.dietary_preference || 'any'
      },
      saved_count: savedCount,
      ai_configured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      currentRecommendation,
      ...ctx
    });
  } catch (err) {
    console.error('Get home data error:', err);
    return res.status(500).json({ error: 'Failed to load dashboard data.' });
  }
}

/**
 * POST /api/recommend
 * Generates or updates the daily meal plan using detected/manual ingredients
 * and remaining daily nutrients.
 */
function recommendMeals(req, res) {
  try {
    const {
      ingredients,
      date,
      meal_type,
      hour,
      force_refresh
    } = req.body || {};

    const cleanDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getLocalDateString();
    const cleanIngredients = Array.isArray(ingredients)
      ? normalizeIngredientList(ingredients)
      : typeof ingredients === 'string'
        ? normalizeIngredientList(ingredients.split(','))
        : [];

    const validMealType = ['breakfast', 'lunch', 'dinner'].includes(String(meal_type || '').toLowerCase())
      ? String(meal_type).toLowerCase()
      : undefined;

    const hourOverride = hour !== undefined && hour !== '' && !Number.isNaN(Number(hour))
      ? Number(hour)
      : undefined;

    const result = generateOrUpdateDailyPlan({
      user: req.user,
      date: cleanDate,
      ingredients: cleanIngredients,
      mealTypeOverride: validMealType,
      hourOverride,
      forceRefreshCurrent: Boolean(force_refresh)
    });

    return res.json({
      message: cleanIngredients.length > 0
        ? `Generated personalized recommendations matching ${cleanIngredients.length} ingredient(s).`
        : 'Personalized daily meal plan ready.',
      ingredients_used: cleanIngredients,
      ...result
    });
  } catch (err) {
    console.error('Recommend meals error:', err);
    return res.status(500).json({ error: 'Failed to generate meal recommendations.' });
  }
}

/**
 * GET /api/recommendations
 * Retrieves the existing recommendations for the user and date (creates none unless missing).
 */
function getRecommendations(req, res) {
  try {
    const dateParam = req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : getLocalDateString();
    const ctx = getDailyContext(req.user, dateParam);
    return res.json({
      date: ctx.date,
      mealPeriod: ctx.mealPeriod,
      plan: ctx.plan,
      completedMeals: ctx.completedMeals,
      remaining: ctx.remaining,
      exceeded: ctx.exceeded
    });
  } catch (err) {
    console.error('Get recommendations error:', err);
    return res.status(500).json({ error: 'Failed to retrieve recommendations.' });
  }
}

/**
 * GET /api/saved-recipes
 */
function getSavedRecipes(req, res) {
  try {
    const rows = db.prepare(`
      SELECT r.*, sr.id AS saved_id, sr.saved_at
      FROM saved_recipes sr
      JOIN recipes r ON r.id = sr.recipe_id
      WHERE sr.user_id = ?
      ORDER BY sr.saved_at DESC
    `).all(req.user.id);

    const saved = rows.map((row) => ({
      saved_id: row.saved_id,
      saved_at: row.saved_at,
      ...hydrateRecipe(row)
    }));

    return res.json({ saved_recipes: saved });
  } catch (err) {
    console.error('Get saved recipes error:', err);
    return res.status(500).json({ error: 'Failed to fetch saved recipes.' });
  }
}

/**
 * POST /api/saved-recipes
 */
function saveRecipe(req, res) {
  try {
    const recipeId = Number(req.body?.recipe_id);
    if (!recipeId) {
      return res.status(400).json({ error: 'Valid recipe_id is required.' });
    }

    const exists = db.prepare('SELECT id, name FROM recipes WHERE id = ?').get(recipeId);
    if (!exists) {
      return res.status(404).json({ error: 'Recipe not found.' });
    }

    db.prepare(`
      INSERT OR IGNORE INTO saved_recipes (user_id, recipe_id) VALUES (?, ?)
    `).run(req.user.id, recipeId);

    const savedRow = db.prepare(`
      SELECT id AS saved_id, saved_at FROM saved_recipes WHERE user_id = ? AND recipe_id = ?
    `).get(req.user.id, recipeId);

    return res.status(201).json({
      message: `"${exists.name}" saved to your collection.`,
      recipe_id: recipeId,
      saved_id: savedRow.saved_id,
      saved_at: savedRow.saved_at
    });
  } catch (err) {
    console.error('Save recipe error:', err);
    return res.status(500).json({ error: 'Failed to save recipe.' });
  }
}

/**
 * DELETE /api/saved-recipes/:id
 * Accepts either saved_recipes.id OR recipe_id for convenience.
 */
function removeSavedRecipe(req, res) {
  try {
    const targetId = Number(req.params.id);
    if (!targetId) {
      return res.status(400).json({ error: 'Invalid ID.' });
    }

    let info = db.prepare('DELETE FROM saved_recipes WHERE id = ? AND user_id = ?').run(targetId, req.user.id);
    if (info.changes === 0) {
      info = db.prepare('DELETE FROM saved_recipes WHERE recipe_id = ? AND user_id = ?').run(targetId, req.user.id);
    }

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Saved recipe not found.' });
    }

    return res.json({ message: 'Recipe removed from your saved collection.' });
  } catch (err) {
    console.error('Remove saved recipe error:', err);
    return res.status(500).json({ error: 'Failed to remove saved recipe.' });
  }
}

module.exports = {
  getHomeData,
  recommendMeals,
  getRecommendations,
  getSavedRecipes,
  saveRecipe,
  removeSavedRecipe
};
