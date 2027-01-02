const { db, hydrateRecipe, safeJsonParse } = require('../config/database');
const {
  calculateDailyTargets,
  sumNutrients,
  calculateRemaining,
  detectMealPeriod,
  getLocalDateString
} = require('./nutritionService');

const DIETARY_COMPATIBILITY = {
  any: ['vegetarian', 'vegan', 'eggetarian', 'non-vegetarian'],
  vegetarian: ['vegetarian', 'vegan'],
  vegan: ['vegan'],
  eggetarian: ['vegetarian', 'vegan', 'eggetarian'],
  'non-vegetarian': ['vegetarian', 'vegan', 'eggetarian', 'non-vegetarian']
};

// Generic pantry staples that shouldn't overly dominate ingredient matching
const PANTRY_STAPLES = new Set([
  'salt', 'water', 'oil', 'olive oil', 'vegetable oil', 'mustard oil',
  'ghee', 'black pepper', 'turmeric', 'chili powder', 'red chili powder',
  'cumin seeds', 'mustard seeds', 'garam masala', 'coriander powder',
  'asafoetida', 'hing', 'sugar', 'jaggery'
]);

/**
 * Normalize an ingredient string for fuzzy matching.
 */
function normalizeToken(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compute ingredient overlap between available ingredients and recipe ingredients.
 */
function computeIngredientScore(recipeIngredients = [], userIngredients = []) {
  if (!userIngredients.length) {
    return { score: 0, matched: [], ratio: 0 };
  }

  const normalizedUser = userIngredients.map(normalizeToken).filter(Boolean);
  const matched = [];
  let coreCount = 0;

  for (const rIng of recipeIngredients) {
    const cleanR = normalizeToken(rIng);
    if (!cleanR) continue;
    const isStaple = PANTRY_STAPLES.has(cleanR);
    if (!isStaple) coreCount += 1;

    const isHit = normalizedUser.some((uIng) => {
      if (!uIng || uIng.length < 2) return false;
      if (cleanR.includes(uIng) || uIng.includes(cleanR)) return true;
      // Match plural/singular simple variations (e.g., tomato/tomatoes, onion/onions)
      const uStem = uIng.replace(/(es|s)$/, '');
      const rStem = cleanR.replace(/(es|s)$/, '');
      return uStem.length >= 3 && (rStem.includes(uStem) || uStem.includes(rStem));
    });

    if (isHit) {
      matched.push(rIng);
    }
  }

  const denom = Math.max(coreCount, Math.min(recipeIngredients.length, 4), 1);
  const ratio = Math.min(1, matched.length / denom);
  const coverageBonus = Math.min(1, matched.length / Math.max(normalizedUser.length, 1));
  const score = (ratio * 0.65) + (coverageBonus * 0.35);

  return {
    score,
    matched,
    ratio: Math.round(ratio * 100)
  };
}

/**
 * Score how well a recipe fits the ideal nutrient share for a meal slot,
 * balancing calories, protein, carbohydrates, fat, and fiber simultaneously.
 */
function computeNutritionFitScore(recipe, mealGoal) {
  const weights = {
    calories: 0.30,
    protein: 0.25,
    carbohydrates: 0.18,
    fat: 0.15,
    fiber: 0.12
  };

  let weightedScore = 0;
  for (const [key, weight] of Object.entries(weights)) {
    const target = Math.max(Number(mealGoal[key]) || 0, 1);
    const actual = Number(recipe[key]) || 0;
    const relError = Math.abs(actual - target) / target;
    // Penalize overshooting slightly more than slightly undershooting
    const penalty = actual > target * 1.15 ? relError * 1.25 : relError;
    const nutrientScore = Math.max(0, 1 - Math.min(penalty, 1.5) / 1.5);
    weightedScore += nutrientScore * weight;
  }

  return weightedScore;
}

/**
 * Calculate ideal nutrient target for a specific meal slot given what remains.
 */
function calculateMealSlotGoal(remaining, remainingSlots) {
  const count = Math.max(remainingSlots.length, 1);
  const share = 1 / count;
  return {
    calories: Math.max(180, remaining.calories * share),
    protein: Math.max(8, remaining.protein * share),
    carbohydrates: Math.max(20, remaining.carbohydrates * share),
    fat: Math.max(5, remaining.fat * share),
    fiber: Math.max(4, remaining.fiber * share)
  };
}

/**
 * Rank candidate recipes for a given meal category.
 */
function rankRecipes({
  allRecipes,
  mealCategory,
  userIngredients = [],
  mealGoal,
  dietaryPreference = 'any',
  excludeIds = new Set(),
  recentIds = new Set(),
  limit = 6
}) {
  const allowedDiets = DIETARY_COMPATIBILITY[dietaryPreference] || DIETARY_COMPATIBILITY.any;

  // Primary pool: exact meal category & compatible diet
  let candidates = allRecipes.filter(
    (r) => r.meal_category === mealCategory
      && allowedDiets.includes(r.dietary_category)
      && !excludeIds.has(r.id)
  );

  // Relax meal category for dinner/lunch crossover if filtered pool is tiny
  if (candidates.length < 3) {
    candidates = allRecipes.filter(
      (r) => (r.meal_category === mealCategory || (mealCategory === 'dinner' && r.meal_category === 'lunch') || (mealCategory === 'lunch' && r.meal_category === 'dinner'))
        && allowedDiets.includes(r.dietary_category)
        && !excludeIds.has(r.id)
    );
  }

  if (candidates.length === 0) {
    candidates = allRecipes.filter((r) => r.meal_category === mealCategory && !excludeIds.has(r.id));
  }

  const scored = candidates.map((recipe) => {
    const ing = computeIngredientScore(recipe.ingredients, userIngredients);
    const nutScore = computeNutritionFitScore(recipe, mealGoal);
    const varietyPenalty = recentIds.has(recipe.id) ? 0.22 : 0;

    // Weight ingredients strongly when the user provided ingredients
    const totalScore = userIngredients.length > 0
      ? (ing.score * 0.58) + (nutScore * 0.42) - varietyPenalty
      : (nutScore * 0.85) + (Math.random() * 0.08) - varietyPenalty;

    return {
      ...recipe,
      match_score: Math.round(Math.max(0, Math.min(1, totalScore)) * 100),
      matched_ingredients: ing.matched,
      ingredient_match_pct: ing.ratio,
      nutrition_fit_pct: Math.round(nutScore * 100)
    };
  });

  scored.sort((a, b) => b.match_score - a.match_score);
  return scored.slice(0, limit);
}

/**
 * Fetch all recipes hydrated from SQLite.
 */
function getAllRecipes() {
  return db.prepare('SELECT * FROM recipes ORDER BY id ASC').all().map(hydrateRecipe);
}

/**
 * Get recipe IDs logged or planned for the user in the past 3 days (to avoid repetition).
 */
function getRecentRecipeIds(userId, currentDate) {
  const recentRows = db.prepare(`
    SELECT recipe_id FROM meals
    WHERE user_id = ? AND date < ? AND recipe_id IS NOT NULL
    ORDER BY date DESC LIMIT 12
  `).all(userId, currentDate);

  const recentPlanRows = db.prepare(`
    SELECT breakfast_recipe_id, lunch_recipe_id, dinner_recipe_id
    FROM daily_plans
    WHERE user_id = ? AND date < ?
    ORDER BY date DESC LIMIT 3
  `).all(userId, currentDate);

  const ids = new Set();
  for (const r of recentRows) ids.add(r.recipe_id);
  for (const p of recentPlanRows) {
    if (p.breakfast_recipe_id) ids.add(p.breakfast_recipe_id);
    if (p.lunch_recipe_id) ids.add(p.lunch_recipe_id);
    if (p.dinner_recipe_id) ids.add(p.dinner_recipe_id);
  }
  return ids;
}

/**
 * Build the complete daily context for a user and date.
 */
function getDailyContext(user, dateStr, hourOverride) {
  const date = dateStr || getLocalDateString();
  const mealPeriodInfo = detectMealPeriod(hourOverride);
  const targets = calculateDailyTargets(user);

  const meals = db.prepare(`
    SELECT m.*, r.name AS recipe_name, r.meal_category AS recipe_category,
           r.dietary_category AS recipe_dietary_category, r.prep_time_minutes
    FROM meals m
    LEFT JOIN recipes r ON r.id = m.recipe_id
    WHERE m.user_id = ? AND m.date = ?
    ORDER BY
      CASE m.meal_type
        WHEN 'breakfast' THEN 1
        WHEN 'lunch' THEN 2
        WHEN 'dinner' THEN 3
        ELSE 4
      END,
      m.created_at ASC
  `).all(user.id, date);

  const completedTypes = new Set(meals.map((m) => m.meal_type));
  const consumed = sumNutrients(meals);
  const { remaining, exceeded, exceededBy } = calculateRemaining(targets, consumed);

  const planRow = db.prepare(`
    SELECT * FROM daily_plans WHERE user_id = ? AND date = ?
  `).get(user.id, date);

  const getRecipeById = (id) => {
    if (!id) return null;
    const row = db.prepare('SELECT * FROM recipes WHERE id = ?').get(id);
    return hydrateRecipe(row);
  };

  const plan = planRow
    ? {
        id: planRow.id,
        date: planRow.date,
        breakfast: getRecipeById(planRow.breakfast_recipe_id),
        lunch: getRecipeById(planRow.lunch_recipe_id),
        dinner: getRecipeById(planRow.dinner_recipe_id),
        detected_ingredients: safeJsonParse(planRow.detected_ingredients, []),
        created_at: planRow.created_at,
        updated_at: planRow.updated_at
      }
    : null;

  // Determine which previous meals need to be asked according to Case 1-4 logic
  const requiredPreviousMeals = [];
  if (mealPeriodInfo.period === 'lunch' && !completedTypes.has('breakfast')) {
    requiredPreviousMeals.push({
      meal_type: 'breakfast',
      question: 'What did you have for breakfast today?'
    });
  } else if (mealPeriodInfo.period === 'dinner') {
    if (!completedTypes.has('breakfast')) {
      requiredPreviousMeals.push({
        meal_type: 'breakfast',
        question: 'What did you have for breakfast today?'
      });
    }
    if (!completedTypes.has('lunch')) {
      requiredPreviousMeals.push({
        meal_type: 'lunch',
        question: 'What did you have for lunch today?'
      });
    }
  }

  // Saved recipe IDs for quick button states on frontend
  const savedRows = db.prepare('SELECT recipe_id FROM saved_recipes WHERE user_id = ?').all(user.id);
  const savedRecipeIds = savedRows.map((r) => r.recipe_id);

  return {
    date,
    mealPeriod: mealPeriodInfo,
    targets,
    consumed,
    remaining,
    exceeded,
    exceededBy,
    meals,
    completedMeals: Array.from(completedTypes),
    requiredPreviousMeals,
    plan,
    savedRecipeIds
  };
}

/**
 * Generate or update the user's daily plan following Case 1-4 logic:
 * - Preserves already completed meals and existing plan entries on repeat logins.
 * - Uses detected ingredients for the current meal slot.
 * - Accounts for nutrients already consumed when planning remaining slots.
 */
function generateOrUpdateDailyPlan({
  user,
  date,
  ingredients = [],
  mealTypeOverride,
  hourOverride,
  forceRefreshCurrent = false
}) {
  const ctx = getDailyContext(user, date, hourOverride);
  const currentPeriod = mealTypeOverride || ctx.mealPeriod.period;
  const allRecipes = getAllRecipes();
  const recentIds = getRecentRecipeIds(user.id, ctx.date);
  const existingPlan = ctx.plan;

  const existingBreakfastId = existingPlan?.breakfast?.id || null;
  const existingLunchId = existingPlan?.lunch?.id || null;
  const existingDinnerId = existingPlan?.dinner?.id || null;

  const excludeIds = new Set();
  for (const m of ctx.meals) {
    if (m.recipe_id) excludeIds.add(m.recipe_id);
  }

  const slotOrder = ['breakfast', 'lunch', 'dinner'];
  const slotsNeedingPlan = slotOrder.filter((s) => !ctx.completedMeals.includes(s));

  let breakfastId = existingBreakfastId;
  let lunchId = existingLunchId;
  let dinnerId = existingDinnerId;

  let runningRemaining = { ...ctx.remaining };
  let alternatives = [];

  // Helper to subtract a planned recipe's macros from running remaining budget
  const subtractRecipe = (recipe) => {
    if (!recipe) return;
    runningRemaining = {
      calories: Math.max(0, runningRemaining.calories - recipe.calories),
      protein: Math.max(0, runningRemaining.protein - recipe.protein),
      carbohydrates: Math.max(0, runningRemaining.carbohydrates - recipe.carbohydrates),
      fat: Math.max(0, runningRemaining.fat - recipe.fat),
      fiber: Math.max(0, runningRemaining.fiber - recipe.fiber)
    };
  };

  const getRecipeObj = (id) => allRecipes.find((r) => r.id === id) || null;

  // Determine whether we should compute a new pick for each slot
  const planSlot = (slot) => {
    const isCompleted = ctx.completedMeals.includes(slot);
    if (isCompleted) {
      // Keep completed meal's recipe if linked
      const mealRec = ctx.meals.find((m) => m.meal_type === slot);
      if (mealRec && mealRec.recipe_id) {
        if (slot === 'breakfast') breakfastId = mealRec.recipe_id;
        if (slot === 'lunch') lunchId = mealRec.recipe_id;
        if (slot === 'dinner') dinnerId = mealRec.recipe_id;
      }
      return;
    }

    const currentExistingId = slot === 'breakfast' ? breakfastId : slot === 'lunch' ? lunchId : dinnerId;
    const isCurrentSlot = slot === currentPeriod;
    const shouldGenerate = !currentExistingId || (isCurrentSlot && (ingredients.length > 0 || forceRefreshCurrent));

    const remainingSlots = slotsNeedingPlan.slice(slotsNeedingPlan.indexOf(slot));
    const mealGoal = calculateMealSlotGoal(runningRemaining, remainingSlots.length ? remainingSlots : [slot]);

    if (shouldGenerate) {
      const ranked = rankRecipes({
        allRecipes,
        mealCategory: slot,
        userIngredients: isCurrentSlot ? ingredients : [],
        mealGoal,
        dietaryPreference: user.dietary_preference || 'any',
        excludeIds,
        recentIds,
        limit: isCurrentSlot ? 6 : 3
      });

      const chosen = ranked[0];
      if (chosen) {
        excludeIds.add(chosen.id);
        if (slot === 'breakfast') breakfastId = chosen.id;
        if (slot === 'lunch') lunchId = chosen.id;
        if (slot === 'dinner') dinnerId = chosen.id;
        subtractRecipe(chosen);
        if (isCurrentSlot) {
          alternatives = ranked;
        }
      }
    } else {
      const existingObj = getRecipeObj(currentExistingId);
      if (existingObj) {
        excludeIds.add(existingObj.id);
        subtractRecipe(existingObj);
        if (isCurrentSlot) {
          alternatives = [existingObj];
        }
      }
    }
  };

  for (const slot of slotOrder) {
    planSlot(slot);
  }

  // Merge ingredients with existing stored list if none provided
  const storedIngredients = ingredients.length > 0
    ? ingredients
    : (existingPlan?.detected_ingredients || []);

  // Upsert daily_plans row uniquely keyed by (user_id, date)
  db.prepare(`
    INSERT INTO daily_plans (
      user_id, date, breakfast_recipe_id, lunch_recipe_id, dinner_recipe_id,
      detected_ingredients, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(user_id, date) DO UPDATE SET
      breakfast_recipe_id = excluded.breakfast_recipe_id,
      lunch_recipe_id = excluded.lunch_recipe_id,
      dinner_recipe_id = excluded.dinner_recipe_id,
      detected_ingredients = excluded.detected_ingredients,
      updated_at = datetime('now')
  `).run(
    user.id,
    ctx.date,
    breakfastId,
    lunchId,
    dinnerId,
    JSON.stringify(storedIngredients)
  );

  // If alternatives wasn't populated (e.g. current meal was already completed), fetch options for display
  if (alternatives.length === 0) {
    const existingCurrentId = currentPeriod === 'breakfast' ? breakfastId : currentPeriod === 'lunch' ? lunchId : dinnerId;
    const primary = getRecipeObj(existingCurrentId);
    if (primary) {
      alternatives = [primary];
    }
  }

  const updatedCtx = getDailyContext(user, ctx.date, hourOverride);
  const currentRecommendation = updatedCtx.plan
    ? updatedCtx.plan[currentPeriod] || null
    : null;

  return {
    ...updatedCtx,
    currentPeriod,
    currentRecommendation,
    alternatives
  };
}

module.exports = {
  computeIngredientScore,
  computeNutritionFitScore,
  rankRecipes,
  getAllRecipes,
  getDailyContext,
  generateOrUpdateDailyPlan
};
