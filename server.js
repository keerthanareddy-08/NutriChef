require('dotenv').config();
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const cors = require('cors');
const multer = require('multer');

const { initDatabase, seedRecipesIfEmpty } = require('./config/database');
const { authMiddleware } = require('./middleware/authMiddleware');
const authRoutes = require('./routes/authRoutes');
const accountRoutes = require('./routes/accountRoutes');
const mealRoutes = require('./routes/mealRoutes');
const recommendationRoutes = require('./routes/recommendationRoutes');
const recipeRoutes = require('./routes/recipeRoutes');
const {
  getHomeData,
  getSavedRecipes,
  saveRecipe,
  removeSavedRecipe
} = require('./controllers/recommendationController');
const { analyzeIngredients, analyzeMealPlate } = require('./controllers/ingredientController');

// Initialize SQLite schema and ensure recipes are seeded
initDatabase();
const recipeCount = seedRecipesIfEmpty();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Basic security & middleware
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Security response headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Configure Multer for ingredient image uploads (JPG, JPEG, PNG, WEBP, max 8 MB)
const uploadsDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}${safeExt}`;
    cb(null, unique);
  }
});

const allowedMimeTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (allowedMimeTypes.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file format. Please upload a JPG, JPEG, PNG, or WEBP image.'));
    }
  }
});

// API Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'NutriChef API',
    recipes: recipeCount,
    ai_configured: Boolean((process.env.GEMINI_API_KEY || '').trim())
  });
});

function handleImageUpload(req, res, next) {
  upload.single('image')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Image size exceeds the 8 MB limit. Please upload a smaller image.' });
      }
      return res.status(400).json({ error: `Upload error: ${err.message}` });
    }
    if (err) {
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/account', accountRoutes);
app.get('/api/home', authMiddleware, getHomeData);
// Meal plate AI nutrition analyzer (must come before generic /api/meals router)
app.post('/api/meals/analyze-plate', authMiddleware, handleImageUpload, analyzeMealPlate);
app.use('/api/meals', mealRoutes);
app.use('/api', recommendationRoutes);
app.use('/api/recipes', recipeRoutes);

// Ingredient image recognition endpoint
app.post('/api/ingredients/analyze', authMiddleware, handleImageUpload, analyzeIngredients);

// Saved recipes endpoints
app.get('/api/saved-recipes', authMiddleware, getSavedRecipes);
app.post('/api/saved-recipes', authMiddleware, saveRecipe);
app.delete('/api/saved-recipes/:id', authMiddleware, removeSavedRecipe);

// Serve static frontend files
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

// Clean page route aliases
const pageRoutes = {
  '/login': 'login.html',
  '/signup': 'signup.html',
  '/home': 'home.html',
  '/account': 'account.html',
  '/saved-recipes': 'saved-recipes.html'
};

for (const [routePath, filename] of Object.entries(pageRoutes)) {
  app.get(routePath, (req, res) => {
    res.sendFile(path.join(publicDir, filename));
  });
}

// 404 handler for unknown API routes
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

// Fallback for HTML routes -> landing page
app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    const aiStatus = (process.env.GEMINI_API_KEY || '').trim() ? 'Gemini Vision ENABLED' : 'Gemini Vision NOT configured (manual fallback active)';
    console.log(`\nNutriChef server running at http://localhost:${PORT}`);
    console.log(`Loaded ${recipeCount} recipes into SQLite database.`);
    console.log(`AI Recognition: ${aiStatus}\n`);
  });
}

module.exports = app;
