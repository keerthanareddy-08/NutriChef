/**
 * Nutrition & Meal Period Calculation Service
 * Implements Mifflin-St Jeor equation and daily macronutrient targets.
 */

const DEFAULTS = {
  AGE: 25,
  WEIGHT_KG: 60,
  HEIGHT_CM: 165,
  ACTIVITY_FACTOR: 1.45
};

/**
 * Calculate age in completed years from YYYY-MM-DD string.
 */
function calculateAge(dateOfBirth) {
  if (!dateOfBirth) return DEFAULTS.AGE;
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return DEFAULTS.AGE;

  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age -= 1;
  }
  return age >= 5 && age <= 120 ? age : DEFAULTS.AGE;
}

/**
 * Calculate daily nutritional targets using the Mifflin-St Jeor equation.
 *
 * Male:   BMR = (10 * weight) + (6.25 * height) - (5 * age) + 5
 * Female: BMR = (10 * weight) + (6.25 * height) - (5 * age) - 161
 * Other/Missing: average offset (-78)
 *
 * Daily Calories = BMR * 1.45
 * Protein = 1.0 g * weight_kg
 * Fat = 28% of daily calories / 9
 * Carbohydrates = (Daily Calories - Protein*4 - Fat*9) / 4
 * Fiber = 14 g per 1000 calories
 */
function calculateDailyTargets(profile = {}) {
  const weight = Number(profile.weight_kg) > 0 ? Number(profile.weight_kg) : DEFAULTS.WEIGHT_KG;
  const height = Number(profile.height_cm) > 0 ? Number(profile.height_cm) : DEFAULTS.HEIGHT_CM;
  const age = calculateAge(profile.date_of_birth);
  const gender = (profile.gender || '').toLowerCase();

  let bmr;
  if (gender === 'male') {
    bmr = (10 * weight) + (6.25 * height) - (5 * age) + 5;
  } else if (gender === 'female') {
    bmr = (10 * weight) + (6.25 * height) - (5 * age) - 161;
  } else {
    // Neutral midpoint between +5 and -161 when gender is 'other' or unspecified
    bmr = (10 * weight) + (6.25 * height) - (5 * age) - 78;
  }

  const calories = Math.round(bmr * DEFAULTS.ACTIVITY_FACTOR);
  const protein = Math.round(1.0 * weight);
  const fatCalories = calories * 0.28;
  const fat = Math.round(fatCalories / 9);
  const remainingCalories = Math.max(0, calories - (protein * 4) - (fat * 9));
  const carbohydrates = Math.round(remainingCalories / 4);
  const fiber = Math.round((calories / 1000) * 14);

  return {
    bmr: Math.round(bmr),
    calories,
    protein,
    carbohydrates,
    fat,
    fiber,
    assumptions: {
      age,
      weight_kg: weight,
      height_cm: height,
      gender: gender || 'unspecified',
      activity_factor: DEFAULTS.ACTIVITY_FACTOR,
      used_defaults: !(Number(profile.weight_kg) > 0 && Number(profile.height_cm) > 0 && profile.date_of_birth)
    }
  };
}

/**
 * Sum nutritional values across a list of meal records.
 */
function sumNutrients(meals = []) {
  const totals = meals.reduce(
    (acc, m) => ({
      calories: acc.calories + (Number(m.calories) || 0),
      protein: acc.protein + (Number(m.protein) || 0),
      carbohydrates: acc.carbohydrates + (Number(m.carbohydrates) || 0),
      fat: acc.fat + (Number(m.fat) || 0),
      fiber: acc.fiber + (Number(m.fiber) || 0)
    }),
    { calories: 0, protein: 0, carbohydrates: 0, fat: 0, fiber: 0 }
  );

  return {
    calories: Math.round(totals.calories),
    protein: Math.round(totals.protein * 10) / 10,
    carbohydrates: Math.round(totals.carbohydrates * 10) / 10,
    fat: Math.round(totals.fat * 10) / 10,
    fiber: Math.round(totals.fiber * 10) / 10
  };
}

/**
 * Calculate remaining nutrients (clamped to 0) and exceeded flags.
 */
function calculateRemaining(targets, consumed) {
  const keys = ['calories', 'protein', 'carbohydrates', 'fat', 'fiber'];
  const remaining = {};
  const exceeded = {};
  const exceededBy = {};

  for (const key of keys) {
    const diff = Number(targets[key] || 0) - Number(consumed[key] || 0);
    remaining[key] = diff > 0 ? Math.round(diff * 10) / 10 : 0;
    exceeded[key] = diff < 0;
    exceededBy[key] = diff < 0 ? Math.round(Math.abs(diff) * 10) / 10 : 0;
  }

  return { remaining, exceeded, exceededBy };
}

/**
 * Detect meal period from hour (0-23) in local time.
 * 05:00 - 10:59: breakfast
 * 11:00 - 15:59: lunch
 * 16:00 onwards (and 00:00 - 04:59 treated as dinner/late evening): dinner
 */
function detectMealPeriod(hourInput) {
  const now = new Date();
  const hour = typeof hourInput === 'number' && hourInput >= 0 && hourInput <= 23
    ? Math.floor(hourInput)
    : now.getHours();

  if (hour >= 5 && hour < 11) {
    return {
      period: 'breakfast',
      label: 'Breakfast',
      greeting: "Good Morning! Let's start your day with a healthy breakfast."
    };
  }
  if (hour >= 11 && hour < 16) {
    return {
      period: 'lunch',
      label: 'Lunch',
      greeting: "Good Afternoon! Let's plan a nutritious lunch."
    };
  }
  return {
    period: 'dinner',
    label: 'Dinner',
    greeting: "Good Evening! Let's complete your daily nutrition with a balanced dinner."
  };
}

/**
 * Get local date string in YYYY-MM-DD format.
 */
function getLocalDateString(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Common Indian & international food nutrition estimates (per standard serving)
 * used as a clearly labelled fallback when estimating free-text previous meals
 * that don't match an exact recipe in the database.
 */
const FOOD_ESTIMATION_TABLE = [
  { keywords: ['idli'], calories: 60, protein: 2, carbohydrates: 12, fat: 0.4, fiber: 0.8 },
  { keywords: ['dosa', 'masala dosa'], calories: 220, protein: 5, carbohydrates: 34, fat: 7, fiber: 2.5 },
  { keywords: ['plain dosa'], calories: 140, protein: 3.5, carbohydrates: 25, fat: 3, fiber: 1.5 },
  { keywords: ['sambar'], calories: 120, protein: 5, carbohydrates: 18, fat: 3, fiber: 4 },
  { keywords: ['chutney', 'coconut chutney'], calories: 85, protein: 1.5, carbohydrates: 4, fat: 7, fiber: 2 },
  { keywords: ['poha'], calories: 250, protein: 6, carbohydrates: 42, fat: 7, fiber: 3.5 },
  { keywords: ['upma'], calories: 260, protein: 6, carbohydrates: 40, fat: 8, fiber: 4 },
  { keywords: ['paratha', 'aloo paratha'], calories: 290, protein: 6, carbohydrates: 38, fat: 12, fiber: 4 },
  { keywords: ['roti', 'chapati', 'phulka'], calories: 95, protein: 3, carbohydrates: 18, fat: 1, fiber: 2.5 },
  { keywords: ['naan'], calories: 260, protein: 8, carbohydrates: 45, fat: 5, fiber: 2 },
  { keywords: ['poori', 'puri'], calories: 150, protein: 2.5, carbohydrates: 18, fat: 7.5, fiber: 1 },
  { keywords: ['rice', 'steamed rice', 'white rice'], calories: 205, protein: 4.3, carbohydrates: 45, fat: 0.4, fiber: 0.6 },
  { keywords: ['brown rice'], calories: 215, protein: 5, carbohydrates: 45, fat: 1.8, fiber: 3.5 },
  { keywords: ['biryani'], calories: 420, protein: 18, carbohydrates: 54, fat: 14, fiber: 3 },
  { keywords: ['pulao'], calories: 310, protein: 7, carbohydrates: 50, fat: 9, fiber: 3.5 },
  { keywords: ['khichdi'], calories: 290, protein: 11, carbohydrates: 48, fat: 6, fiber: 5 },
  { keywords: ['dal', 'lentil', 'sambar'], calories: 180, protein: 10, carbohydrates: 26, fat: 4, fiber: 6 },
  { keywords: ['rajma'], calories: 220, protein: 12, carbohydrates: 32, fat: 5, fiber: 9 },
  { keywords: ['chole', 'chana'], calories: 240, protein: 12, carbohydrates: 35, fat: 6, fiber: 8 },
  { keywords: ['paneer'], calories: 265, protein: 18, carbohydrates: 6, fat: 20, fiber: 0.5 },
  { keywords: ['palak paneer'], calories: 290, protein: 17, carbohydrates: 12, fat: 20, fiber: 4 },
  { keywords: ['curd', 'yogurt', 'dahi', 'raita'], calories: 100, protein: 5.5, carbohydrates: 7, fat: 5, fiber: 0 },
  { keywords: ['milk'], calories: 120, protein: 6.5, carbohydrates: 10, fat: 6, fiber: 0 },
  { keywords: ['tea', 'chai'], calories: 80, protein: 2, carbohydrates: 12, fat: 2.5, fiber: 0 },
  { keywords: ['coffee'], calories: 70, protein: 2, carbohydrates: 9, fat: 2.5, fiber: 0 },
  { keywords: ['egg', 'omelette', 'omelet', 'boiled egg'], calories: 95, protein: 7.5, carbohydrates: 1, fat: 6.5, fiber: 0 },
  { keywords: ['chicken'], calories: 220, protein: 28, carbohydrates: 2, fat: 11, fiber: 0 },
  { keywords: ['fish'], calories: 190, protein: 25, carbohydrates: 0, fat: 9.5, fiber: 0 },
  { keywords: ['oats', 'oatmeal'], calories: 220, protein: 8, carbohydrates: 36, fat: 4.5, fiber: 5.5 },
  { keywords: ['chilla', 'cheela', 'besan chilla'], calories: 180, protein: 9, carbohydrates: 22, fat: 6, fiber: 4 },
  { keywords: ['toast', 'bread'], calories: 85, protein: 3, carbohydrates: 15, fat: 1, fiber: 1.5 },
  { keywords: ['sandwich'], calories: 260, protein: 9, carbohydrates: 34, fat: 10, fiber: 3 },
  { keywords: ['salad', 'sprouts'], calories: 120, protein: 6, carbohydrates: 18, fat: 3, fiber: 5 },
  { keywords: ['sabzi', 'curry', 'vegetable'], calories: 145, protein: 4, carbohydrates: 14, fat: 8, fiber: 4 },
  { keywords: ['banana'], calories: 105, protein: 1.3, carbohydrates: 27, fat: 0.4, fiber: 3 },
  { keywords: ['apple'], calories: 95, protein: 0.5, carbohydrates: 25, fat: 0.3, fiber: 4.4 },
  { keywords: ['fruit', 'smoothie'], calories: 160, protein: 4, carbohydrates: 32, fat: 2, fiber: 4 },
  { keywords: ['maggie', 'maggi', 'noodles'], calories: 330, protein: 8, carbohydrates: 48, fat: 12, fiber: 2 },
  { keywords: ['vada', 'medu vada'], calories: 145, protein: 4, carbohydrates: 16, fat: 7, fiber: 1.5 },
  { keywords: ['pongal'], calories: 300, protein: 9, carbohydrates: 44, fat: 10, fiber: 3.5 },
  { keywords: ['uttapam'], calories: 210, protein: 6, carbohydrates: 34, fat: 5, fiber: 3 },
  { keywords: ['butter', 'ghee'], calories: 90, protein: 0, carbohydrates: 0, fat: 10, fiber: 0 },
  { keywords: ['almonds', 'nuts', 'peanuts'], calories: 160, protein: 6, carbohydrates: 6, fat: 14, fiber: 3 }
];

/**
 * Estimate nutrition from a free-text meal description.
 * First checks recipe database for a strong match, then parses food keywords and quantities.
 */
function estimateMealNutrition(description, recipes = []) {
  const clean = (description || '').trim();
  const lower = clean.toLowerCase();

  if (!lower) {
    return {
      calories: 0,
      protein: 0,
      carbohydrates: 0,
      fat: 0,
      fiber: 0,
      source: 'estimated',
      note: 'No description provided.'
    };
  }

  // 1. Check exact or strong match in recipe database
  const exactMatch = recipes.find((r) => r.name.toLowerCase() === lower);
  if (exactMatch) {
    return {
      recipe_id: exactMatch.id,
      matched_recipe: exactMatch.name,
      calories: Math.round(exactMatch.calories),
      protein: Math.round(exactMatch.protein * 10) / 10,
      carbohydrates: Math.round(exactMatch.carbohydrates * 10) / 10,
      fat: Math.round(exactMatch.fat * 10) / 10,
      fiber: Math.round(exactMatch.fiber * 10) / 10,
      source: 'recipe',
      note: `Matched directly with recipe: ${exactMatch.name}.`
    };
  }

  // 2. Check substring match if the whole query closely resembles a recipe name
  const subMatch = recipes.find((r) => lower.includes(r.name.toLowerCase()) && r.name.length >= 6);

  // 3. Parse comma / "and" / "+" separated items and detect numeric quantities
  const parts = lower
    .split(/,|\band\b|\+|&|\bwith\b/i)
    .map((p) => p.trim())
    .filter(Boolean);

  const matchedItems = [];
  let totals = { calories: 0, protein: 0, carbohydrates: 0, fat: 0, fiber: 0 };

  for (const part of parts) {
    const qtyMatch = part.match(/(\d+(?:\.\d+)?)/);
    const qty = qtyMatch ? Math.min(Math.max(parseFloat(qtyMatch[1]), 0.5), 6) : 1;

    // Sort longest keyword first for accurate matching (e.g., "brown rice" before "rice")
    let bestFood = null;
    let bestKeywordLen = 0;
    for (const item of FOOD_ESTIMATION_TABLE) {
      for (const kw of item.keywords) {
        if (part.includes(kw) && kw.length > bestKeywordLen) {
          bestFood = item;
          bestKeywordLen = kw.length;
        }
      }
    }

    if (bestFood) {
      matchedItems.push({ part, qty });
      totals.calories += bestFood.calories * qty;
      totals.protein += bestFood.protein * qty;
      totals.carbohydrates += bestFood.carbohydrates * qty;
      totals.fat += bestFood.fat * qty;
      totals.fiber += bestFood.fiber * qty;
    }
  }

  if (matchedItems.length > 0) {
    return {
      calories: Math.round(totals.calories),
      protein: Math.round(totals.protein * 10) / 10,
      carbohydrates: Math.round(totals.carbohydrates * 10) / 10,
      fat: Math.round(totals.fat * 10) / 10,
      fiber: Math.round(totals.fiber * 10) / 10,
      source: 'estimated',
      note: `Estimated from ${matchedItems.length} recognized food item(s) using standard Indian serving values.`
    };
  }

  if (subMatch) {
    return {
      recipe_id: subMatch.id,
      matched_recipe: subMatch.name,
      calories: Math.round(subMatch.calories),
      protein: Math.round(subMatch.protein * 10) / 10,
      carbohydrates: Math.round(subMatch.carbohydrates * 10) / 10,
      fat: Math.round(subMatch.fat * 10) / 10,
      fiber: Math.round(subMatch.fiber * 10) / 10,
      source: 'recipe',
      note: `Estimated from matching recipe: ${subMatch.name}.`
    };
  }

  // Fallback average balanced meal estimate (clearly marked!)
  return {
    calories: 320,
    protein: 11,
    carbohydrates: 44,
    fat: 11,
    fiber: 5,
    source: 'estimated',
    note: 'General meal estimate applied (unrecognized item). You can adjust values if needed.'
  };
}

module.exports = {
  DEFAULTS,
  calculateAge,
  calculateDailyTargets,
  sumNutrients,
  calculateRemaining,
  detectMealPeriod,
  getLocalDateString,
  estimateMealNutrition
};
