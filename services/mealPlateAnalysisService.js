const { callGeminiVisionJson, extractJsonObject } = require('./ingredientRecognitionService');

function toSafeNumber(val, decimals = 1) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round(num * factor) / factor;
}

/**
 * AI Meal Plate Nutrition Analyzer Service
 * Inspects a photo of a prepared meal plate and estimates calories, macros,
 * essential micronutrients, visible food items, and portion sizes.
 * Never fabricates nutrition counts when GEMINI_API_KEY is missing.
 */
async function analyzeMealPlateFromFile(filePath, mimeType) {
  const prompt = [
    'You are a clinical nutritionist and culinary computer vision assistant for NutriChef.',
    'Carefully inspect this photo of a prepared meal plate/bowl and estimate its nutritional contents realistically based on standard Indian and global serving sizes.',
    'Identify every visible food item on the plate, estimate each item\'s portion size, and estimate calories (kcal), protein (g), carbohydrates (g), fat (g), fiber (g), and key micronutrients.',
    'Return ONLY valid JSON with NO markdown fences and NO extra explanation, strictly matching this schema:',
    '{',
    '  "is_food": true,',
    '  "meal_name": "Short descriptive meal name",',
    '  "confidence": "medium",',
    '  "items": [',
    '    {',
    '      "name": "Steamed white rice",',
    '      "estimated_portion": "1 cup (~150g)",',
    '      "calories": 205,',
    '      "protein": 4.3,',
    '      "carbohydrates": 45,',
    '      "fat": 0.4,',
    '      "fiber": 0.6',
    '    }',
    '  ],',
    '  "totals": {',
    '    "calories": 205,',
    '    "protein": 4.3,',
    '    "carbohydrates": 45,',
    '    "fat": 0.4,',
    '    "fiber": 0.6',
    '  },',
    '  "micronutrients": {',
    '    "sugar_g": 1,',
    '    "sodium_mg": 380,',
    '    "calcium_mg": 45,',
    '    "iron_mg": 2.1,',
    '    "potassium_mg": 320,',
    '    "vitamin_c_mg": 12',
    '  },',
    '  "health_note": "One concise sentence summarizing the nutritional balance and a helpful tip."',
    '}',
    'If the image does NOT contain any edible food or meal, set "is_food": false, "meal_name": "", "items": [], all numeric values to 0, and explain briefly in "health_note".',
    'Keep "confidence" to "low", "medium", or "high".'
  ].join('\n');

  const result = await callGeminiVisionJson({ filePath, mimeType, prompt, temperature: 0.15 });
  if (!result.configured) {
    return {
      configured: false,
      is_food: false,
      items: [],
      totals: null,
      micronutrients: null,
      message: 'AI meal plate analysis is not configured on this server (missing GEMINI_API_KEY in .env). Please add your GEMINI_API_KEY or log the meal manually.'
    };
  }

  const parsed = extractJsonObject(result.rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('AI returned an unreadable nutrition analysis response. Please try again with a clearer photo.');
  }

  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  const items = rawItems
    .filter((it) => it && typeof it === 'object' && it.name)
    .slice(0, 20)
    .map((it) => ({
      name: String(it.name).trim(),
      estimated_portion: String(it.estimated_portion || '1 serving').trim(),
      calories: toSafeNumber(it.calories, 0),
      protein: toSafeNumber(it.protein, 1),
      carbohydrates: toSafeNumber(it.carbohydrates, 1),
      fat: toSafeNumber(it.fat, 1),
      fiber: toSafeNumber(it.fiber, 1)
    }));

  const isFood = parsed.is_food !== false && items.length > 0;
  if (!isFood) {
    return {
      configured: true,
      model: result.model,
      is_food: false,
      meal_name: '',
      confidence: 'low',
      items: [],
      totals: null,
      micronutrients: null,
      health_note: String(parsed.health_note || 'No clear meal was detected on the plate. Try a brighter top-down photo.'),
      message: 'No meal was clearly detected in this image. Try taking a clear, well-lit photo of your plate.'
    };
  }

  // Sum items as the ground-truth baseline so totals are always consistent
  const summed = items.reduce(
    (acc, it) => ({
      calories: acc.calories + it.calories,
      protein: acc.protein + it.protein,
      carbohydrates: acc.carbohydrates + it.carbohydrates,
      fat: acc.fat + it.fat,
      fiber: acc.fiber + it.fiber
    }),
    { calories: 0, protein: 0, carbohydrates: 0, fat: 0, fiber: 0 }
  );

  const rawTotals = parsed.totals && typeof parsed.totals === 'object' ? parsed.totals : {};
  const totals = {
    calories: toSafeNumber(summed.calories > 0 ? summed.calories : rawTotals.calories, 0),
    protein: toSafeNumber(summed.protein > 0 ? summed.protein : rawTotals.protein, 1),
    carbohydrates: toSafeNumber(summed.carbohydrates > 0 ? summed.carbohydrates : rawTotals.carbohydrates, 1),
    fat: toSafeNumber(summed.fat > 0 ? summed.fat : rawTotals.fat, 1),
    fiber: toSafeNumber(summed.fiber > 0 ? summed.fiber : rawTotals.fiber, 1)
  };

  const rawMicro = parsed.micronutrients && typeof parsed.micronutrients === 'object' ? parsed.micronutrients : {};
  const micronutrients = {
    sugar_g: toSafeNumber(rawMicro.sugar_g, 1),
    sodium_mg: toSafeNumber(rawMicro.sodium_mg, 0),
    calcium_mg: toSafeNumber(rawMicro.calcium_mg, 0),
    iron_mg: toSafeNumber(rawMicro.iron_mg, 1),
    potassium_mg: toSafeNumber(rawMicro.potassium_mg, 0),
    vitamin_c_mg: toSafeNumber(rawMicro.vitamin_c_mg, 1)
  };

  const confidence = ['low', 'medium', 'high'].includes(String(parsed.confidence || '').toLowerCase())
    ? String(parsed.confidence).toLowerCase()
    : 'medium';

  const mealName = String(parsed.meal_name || items.map((i) => i.name).slice(0, 3).join(', ')).trim();

  return {
    configured: true,
    model: result.model,
    is_food: true,
    meal_name: mealName,
    confidence,
    items,
    totals,
    micronutrients,
    health_note: String(parsed.health_note || '').trim(),
    message: `Analyzed ${items.length} food item(s) on your plate using Gemini Vision (${result.model}).`
  };
}

module.exports = {
  analyzeMealPlateFromFile
};
