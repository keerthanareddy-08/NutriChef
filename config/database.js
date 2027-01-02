const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const defaultDbPath = path.join(__dirname, '..', 'data', 'nutrichef.db');
const dbPath = process.env.DB_PATH
  ? path.resolve(path.join(__dirname, '..'), process.env.DB_PATH)
  : defaultDbPath;

// Ensure directory exists
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);

// Configure SQLite pragmas for durability and integrity
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      date_of_birth TEXT,
      gender TEXT CHECK(gender IN ('male', 'female', 'other') OR gender IS NULL),
      height_cm REAL,
      weight_kg REAL,
      dietary_preference TEXT NOT NULL DEFAULT 'any',
      reset_token_hash TEXT,
      reset_token_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      meal_category TEXT NOT NULL CHECK(meal_category IN ('breakfast', 'lunch', 'dinner', 'snack')),
      description TEXT NOT NULL,
      ingredients TEXT NOT NULL,
      prep_time_minutes INTEGER NOT NULL,
      instructions TEXT NOT NULL,
      calories REAL NOT NULL,
      protein REAL NOT NULL,
      carbohydrates REAL NOT NULL,
      fat REAL NOT NULL,
      fiber REAL NOT NULL,
      dietary_category TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS meals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      meal_type TEXT NOT NULL CHECK(meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
      recipe_id INTEGER,
      description TEXT NOT NULL,
      calories REAL NOT NULL DEFAULT 0,
      protein REAL NOT NULL DEFAULT 0,
      carbohydrates REAL NOT NULL DEFAULT 0,
      fat REAL NOT NULL DEFAULT 0,
      fiber REAL NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'recipe',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE SET NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_meals_unique_main
      ON meals(user_id, date, meal_type)
      WHERE meal_type IN ('breakfast', 'lunch', 'dinner');

    CREATE INDEX IF NOT EXISTS idx_meals_user_date
      ON meals(user_id, date);

    CREATE TABLE IF NOT EXISTS daily_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      breakfast_recipe_id INTEGER,
      lunch_recipe_id INTEGER,
      dinner_recipe_id INTEGER,
      detected_ingredients TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, date),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (breakfast_recipe_id) REFERENCES recipes(id) ON DELETE SET NULL,
      FOREIGN KEY (lunch_recipe_id) REFERENCES recipes(id) ON DELETE SET NULL,
      FOREIGN KEY (dinner_recipe_id) REFERENCES recipes(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS saved_recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      recipe_id INTEGER NOT NULL,
      saved_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, recipe_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_recipes_category
      ON recipes(meal_category);

    CREATE INDEX IF NOT EXISTS idx_recipes_dietary
      ON recipes(dietary_category);
  `);
}

function seedRecipesIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM recipes').get();
  const recipesPath = path.join(__dirname, '..', 'data', 'recipes.json');
  if (!fs.existsSync(recipesPath)) {
    return 0;
  }

  const raw = fs.readFileSync(recipesPath, 'utf-8');
  const recipes = JSON.parse(raw);

  if (countRow.count >= recipes.length && countRow.count > 0) {
    return countRow.count;
  }

  const insertStmt = db.prepare(`
    INSERT INTO recipes (
      slug, name, meal_category, description, ingredients,
      prep_time_minutes, instructions, calories, protein,
      carbohydrates, fat, fiber, dietary_category, tags
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      name = excluded.name,
      meal_category = excluded.meal_category,
      description = excluded.description,
      ingredients = excluded.ingredients,
      prep_time_minutes = excluded.prep_time_minutes,
      instructions = excluded.instructions,
      calories = excluded.calories,
      protein = excluded.protein,
      carbohydrates = excluded.carbohydrates,
      fat = excluded.fat,
      fiber = excluded.fiber,
      dietary_category = excluded.dietary_category,
      tags = excluded.tags
  `);

  db.exec('BEGIN TRANSACTION;');
  try {
    for (const r of recipes) {
      insertStmt.run(
        r.slug,
        r.name,
        r.meal_category,
        r.description,
        JSON.stringify(r.ingredients),
        r.prep_time_minutes,
        JSON.stringify(r.instructions),
        r.calories,
        r.protein,
        r.carbohydrates,
        r.fat,
        r.fiber,
        r.dietary_category,
        JSON.stringify(r.tags || [])
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const finalCount = db.prepare('SELECT COUNT(*) AS count FROM recipes').get().count;
  return finalCount;
}

function hydrateRecipe(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    meal_category: row.meal_category,
    description: row.description,
    ingredients: safeJsonParse(row.ingredients, []),
    prep_time_minutes: row.prep_time_minutes,
    instructions: safeJsonParse(row.instructions, []),
    calories: Number(row.calories),
    protein: Number(row.protein),
    carbohydrates: Number(row.carbohydrates),
    fat: Number(row.fat),
    fiber: Number(row.fiber),
    dietary_category: row.dietary_category,
    tags: safeJsonParse(row.tags, [])
  };
}

function safeJsonParse(value, fallback) {
  if (typeof value !== 'string') return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

module.exports = {
  db,
  dbPath,
  initDatabase,
  seedRecipesIfEmpty,
  hydrateRecipe,
  safeJsonParse
};
