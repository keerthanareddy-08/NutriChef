const fs = require('node:fs');
const path = require('node:path');

const breakfast = require('./recipes_breakfast');
const lunch = require('./recipes_lunch');
const dinner = require('./recipes_dinner');
const snacks = require('./recipes_snacks');

function slugify(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function transformCategory(rows, category) {
  return rows.map((row) => {
    const [
      name,
      dietary_category,
      prep_time_minutes,
      calories,
      protein,
      carbohydrates,
      fat,
      fiber,
      ingredients,
      description,
      instructions,
      tags
    ] = row;

    return {
      slug: `${category}-${slugify(name)}`,
      name,
      meal_category: category,
      description,
      ingredients,
      prep_time_minutes,
      instructions,
      calories,
      protein,
      carbohydrates,
      fat,
      fiber,
      dietary_category,
      tags: tags || []
    };
  });
}

const all = [
  ...transformCategory(breakfast, 'breakfast'),
  ...transformCategory(lunch, 'lunch'),
  ...transformCategory(dinner, 'dinner'),
  ...transformCategory(snacks, 'snack')
];

// Validate uniqueness
const names = new Set();
const slugs = new Set();
for (const r of all) {
  if (names.has(r.name.toLowerCase())) {
    throw new Error(`Duplicate recipe name detected: ${r.name}`);
  }
  if (slugs.has(r.slug)) {
    throw new Error(`Duplicate recipe slug detected: ${r.slug}`);
  }
  names.add(r.name.toLowerCase());
  slugs.add(r.slug);
}

const outPath = path.join(__dirname, '..', 'data', 'recipes.json');
fs.writeFileSync(outPath, JSON.stringify(all, null, 2), 'utf-8');

console.log(`Generated ${all.length} unique recipes -> ${outPath}`);
console.log({
  breakfast: breakfast.length,
  lunch: lunch.length,
  dinner: dinner.length,
  snack: snacks.length
});

// Also seed SQLite immediately
const { initDatabase, seedRecipesIfEmpty } = require('../config/database');
initDatabase();
const count = seedRecipesIfEmpty();
console.log(`SQLite recipes table now contains ${count} unique recipes.`);
