const fs = require('node:fs');
const { recognizeIngredientsFromFile } = require('../services/ingredientRecognitionService');
const { analyzeMealPlateFromFile } = require('../services/mealPlateAnalysisService');

function mapGeminiError(err, fallbackMsg) {
  const status = err?.status || err?.code;
  if (status === 503) {
    return {
      httpStatus: 503,
      errorMsg: 'Google Gemini Vision is temporarily busy (high demand). Please wait a few seconds and try again.'
    };
  }
  if (status === 429) {
    return {
      httpStatus: 429,
      errorMsg: 'Gemini API rate limit reached. Please wait a minute and try again.'
    };
  }
  if (status === 401 || status === 403) {
    return {
      httpStatus: 502,
      errorMsg: 'Your GEMINI_API_KEY was rejected by Google AI Studio. Please double-check the key in .env.'
    };
  }
  if (status === 404) {
    return {
      httpStatus: 502,
      errorMsg: 'The configured Gemini model is unavailable for this API key. Check GEMINI_MODEL in .env.'
    };
  }
  return { httpStatus: 502, errorMsg: fallbackMsg };
}

/**
 * POST /api/ingredients/analyze
 * Validates uploaded image, calls Gemini Vision if configured, deletes temp upload after processing.
 */
async function analyzeIngredients(req, res) {
  const filePath = req.file ? req.file.path : null;

  try {
    if (!req.file) {
      return res.status(400).json({
        error: 'Please upload an ingredient image (JPG, JPEG, PNG, or WEBP up to 8 MB).'
      });
    }

    const result = await recognizeIngredientsFromFile(filePath, req.file.mimetype);

    return res.json({
      configured: result.configured,
      model: result.model || null,
      ingredients: result.ingredients,
      message: result.message
    });
  } catch (err) {
    console.error('Ingredient analysis error:', err);
    const { httpStatus, errorMsg } = mapGeminiError(
      err,
      'Gemini Vision could not process this image right now. Please try again or enter ingredients manually.'
    );
    return res.status(httpStatus).json({
      configured: true,
      ingredients: [],
      error: errorMsg,
      details: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  } finally {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlink(filePath, () => {});
    }
  }
}

/**
 * POST /api/meals/analyze-plate
 * Analyzes a photo of a prepared meal plate and returns estimated calories, macros,
 * micronutrients, visible food items, and portion sizes.
 */
async function analyzeMealPlate(req, res) {
  const filePath = req.file ? req.file.path : null;

  try {
    if (!req.file) {
      return res.status(400).json({
        error: 'Please upload or capture a photo of your meal plate (JPG, JPEG, PNG, or WEBP up to 8 MB).'
      });
    }

    const result = await analyzeMealPlateFromFile(filePath, req.file.mimetype);
    return res.json(result);
  } catch (err) {
    console.error('Meal plate analysis error:', err);
    const { httpStatus, errorMsg } = mapGeminiError(
      err,
      'Gemini Vision could not estimate nutrition for this meal photo right now. Please try again with a clearer image or log it manually.'
    );
    return res.status(httpStatus).json({
      configured: true,
      is_food: false,
      items: [],
      totals: null,
      micronutrients: null,
      error: errorMsg,
      details: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  } finally {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlink(filePath, () => {});
    }
  }
}

module.exports = {
  analyzeIngredients,
  analyzeMealPlate
};
