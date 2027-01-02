const fs = require('node:fs');

/**
 * Shared resilient Gemini Vision JSON caller with automatic retry & model fallback.
 */
async function callGeminiVisionJson({ filePath, mimeType, prompt, temperature = 0.1 }) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const primaryModel = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();

  if (!apiKey) {
    return {
      configured: false,
      model: null,
      rawText: '',
      message: 'AI image recognition is not configured on this server (missing GEMINI_API_KEY in .env). Please configure GEMINI_API_KEY to enable Gemini Vision scanning.'
    };
  }

  let GoogleGenAI;
  try {
    ({ GoogleGenAI } = require('@google/genai'));
  } catch {
    return {
      configured: false,
      model: null,
      rawText: '',
      message: 'Google Gemini SDK (@google/genai) is not installed. Run npm install and configure GEMINI_API_KEY.'
    };
  }

  const fallbackModels = [
    primaryModel,
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
    'gemini-3.1-flash-lite',
    'gemini-flash-lite-latest',
    'gemini-flash-latest'
  ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

  const imageBytes = fs.readFileSync(filePath);
  const base64Data = imageBytes.toString('base64');
  const ai = new GoogleGenAI({ apiKey });

  let response = null;
  let usedModel = primaryModel;
  let lastError = null;

  for (const model of fallbackModels) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        response = await ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: mimeType || 'image/jpeg',
                    data: base64Data
                  }
                }
              ]
            }
          ],
          config: {
            responseMimeType: 'application/json',
            temperature
          }
        });
        usedModel = model;
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        const status = err?.status || err?.code;
        if (status === 401 || status === 403) {
          throw err;
        }
        if ((status === 503 || status === 429) && attempt === 1) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
        break;
      }
    }
    if (response) break;
  }

  if (!response) {
    throw lastError || new Error('Gemini Vision did not return a response.');
  }

  return {
    configured: true,
    model: usedModel,
    rawText: (response && response.text ? response.text : '').trim()
  };
}

function extractJsonObject(text) {
  if (!text) return null;
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * AI Ingredient Recognition Service using Google Gemini Vision (@google/genai)
 * Gracefully reports when GEMINI_API_KEY is not configured — never fabricates detections.
 */
async function recognizeIngredientsFromFile(filePath, mimeType) {
  const prompt = [
    'You are a culinary computer vision assistant for a nutrition app called NutriChef.',
    'Carefully inspect the image and identify ONLY the clearly visible edible cooking ingredients (vegetables, fruits, grains, legumes, dairy, eggs, meats, herbs, spices, sauces, nuts, etc.).',
    'Return ONLY valid JSON with no markdown fences and no extra explanation, strictly matching this structure:',
    '{ "ingredients": ["tomato", "onion", "spinach", "paneer"] }',
    'Use simple lowercase singular English names (e.g., "tomato", "onion", "green chili", "paneer", "chickpeas").',
    'Do not guess hidden ingredients that are not visible. If no edible food ingredients are visible, return { "ingredients": [] }.'
  ].join('\n');

  const result = await callGeminiVisionJson({ filePath, mimeType, prompt, temperature: 0.1 });
  if (!result.configured) {
    return {
      configured: false,
      ingredients: [],
      message: 'AI image recognition is not configured on this server (missing GEMINI_API_KEY in .env). Please add your ingredients manually below, or configure GEMINI_API_KEY to enable Gemini Vision scanning.'
    };
  }

  const parsed = parseIngredientsJson(result.rawText);

  return {
    configured: true,
    model: result.model,
    ingredients: parsed,
    message: parsed.length > 0
      ? `Detected ${parsed.length} ingredient(s) using Gemini Vision (${result.model}).`
      : 'No edible ingredients were clearly detected. Try a brighter photo or add ingredients manually.'
  };
}

function parseIngredientsJson(text) {
  if (!text) return [];
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    const obj = JSON.parse(cleaned);
    if (Array.isArray(obj.ingredients)) {
      return normalizeIngredientList(obj.ingredients);
    }
    if (Array.isArray(obj)) {
      return normalizeIngredientList(obj);
    }
  } catch {
    // Attempt extracting JSON object substring
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const obj = JSON.parse(match[0]);
        if (Array.isArray(obj.ingredients)) {
          return normalizeIngredientList(obj.ingredients);
        }
      } catch {
        return [];
      }
    }
  }
  return [];
}

function normalizeIngredientList(items) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const norm = item.trim().toLowerCase().replace(/\s+/g, ' ');
    if (norm && norm.length <= 60 && !seen.has(norm)) {
      seen.add(norm);
      result.push(norm);
    }
  }
  return result.slice(0, 30);
}

module.exports = {
  callGeminiVisionJson,
  extractJsonObject,
  recognizeIngredientsFromFile,
  normalizeIngredientList
};
