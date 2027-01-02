/**
 * NutriChef End-to-End Automated API & Business Logic Test Suite
 * Tests authentication, profile, nutrition math, 210+ recipes,
 * daily meal logic (Cases 1–4), ingredient matching, AI fallback,
 * duplicate prevention, saved recipes, security, and static pages.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');

// Use an isolated test database so we never pollute dev data
const TEST_DB_PATH = './data/test_nutrichef.db';
process.env.DB_PATH = TEST_DB_PATH;
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'test_secret_nutrichef_2026';
process.env.GEMINI_API_KEY = ''; // Ensure graceful fallback is tested

const fullTestDb = path.join(__dirname, '..', 'data', 'test_nutrichef.db');
for (const ext of ['', '-wal', '-shm']) {
  if (fs.existsSync(fullTestDb + ext)) fs.unlinkSync(fullTestDb + ext);
}

const app = require('../server');
const {
  calculateDailyTargets,
  detectMealPeriod,
  calculateRemaining
} = require('../services/nutritionService');

let server;
let baseUrl;
let passed = 0;
let failed = 0;

async function req(method, urlPath, { body, token, isForm } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !isForm) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json()
    : await res.text();

  return { status: res.status, data };
}

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}\n        ${err.message}`);
  }
}

async function run() {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  console.log('\nRunning NutriChef End-to-End Test Suite...\n');

  let tokenA = '';
  let tokenB = '';
  let userAId = null;
  let sampleRecipeId = null;

  // 1. Health & Static Pages
  await test('Health check returns ok and 210 recipes', async () => {
    const { status, data } = await req('GET', '/api/health');
    assert.equal(status, 200);
    assert.equal(data.status, 'ok');
    assert.ok(data.recipes >= 200, `Expected >=200 recipes, got ${data.recipes}`);
  });

  await test('All static HTML pages serve cleanly (200 OK)', async () => {
    for (const page of ['/', '/login.html', '/signup.html', '/home.html', '/account.html', '/saved-recipes.html']) {
      const { status, data } = await req('GET', page);
      assert.equal(status, 200, `Page ${page} returned ${status}`);
      assert.ok(data.includes('NutriChef'), `Page ${page} missing NutriChef branding`);
    }
  });

  // 2. Recipe Database Checks
  await test('Recipe count >= 200 unique recipes across all categories', async () => {
    const { status, data } = await req('GET', '/api/recipes/count');
    assert.equal(status, 200);
    assert.ok(data.count >= 200);
    assert.ok(data.by_category.breakfast >= 40);
    assert.ok(data.by_category.lunch >= 40);
    assert.ok(data.by_category.dinner >= 40);
    assert.ok(data.by_category.snack >= 30);

    const list = await req('GET', '/api/recipes?limit=300');
    assert.equal(list.status, 200);
    const names = new Set(list.data.recipes.map((r) => r.name.toLowerCase()));
    assert.equal(names.size, list.data.recipes.length, 'Recipe names must be unique');
    sampleRecipeId = list.data.recipes[0].id;
  });

  // 3. Nutrition Calculations & Meal Period Detection
  await test('Mifflin-St Jeor calculation matches specification for male, female, and defaults', async () => {
    const male = calculateDailyTargets({ gender: 'male', weight_kg: 70, height_cm: 175, date_of_birth: '2001-01-01' });
    assert.ok(male.bmr > 1600 && male.bmr < 1750);
    assert.equal(male.calories, Math.round(male.bmr * 1.45));
    assert.equal(male.protein, 70);
    assert.equal(male.fiber, Math.round((male.calories / 1000) * 14));

    const female = calculateDailyTargets({ gender: 'female', weight_kg: 60, height_cm: 165, date_of_birth: '2001-01-01' });
    assert.ok(female.bmr < male.bmr);
    assert.equal(female.protein, 60);

    const defaults = calculateDailyTargets({});
    assert.equal(defaults.assumptions.age, 25);
    assert.equal(defaults.assumptions.weight_kg, 60);
    assert.equal(defaults.assumptions.height_cm, 165);
    assert.equal(defaults.assumptions.used_defaults, true);
  });

  await test('Automatic meal period detection returns breakfast, lunch, and dinner accurately', async () => {
    assert.equal(detectMealPeriod(7).period, 'breakfast');
    assert.equal(detectMealPeriod(10).period, 'breakfast');
    assert.equal(detectMealPeriod(11).period, 'lunch');
    assert.equal(detectMealPeriod(15).period, 'lunch');
    assert.equal(detectMealPeriod(16).period, 'dinner');
    assert.equal(detectMealPeriod(22).period, 'dinner');
  });

  await test('Remaining nutrients never go negative and flag exceeded values', async () => {
    const targets = { calories: 1800, protein: 60, carbohydrates: 220, fat: 56, fiber: 25 };
    const consumed = { calories: 2000, protein: 50, carbohydrates: 250, fat: 40, fiber: 30 };
    const { remaining, exceeded, exceededBy } = calculateRemaining(targets, consumed);
    assert.equal(remaining.calories, 0);
    assert.equal(exceeded.calories, true);
    assert.equal(exceededBy.calories, 200);
    assert.equal(remaining.protein, 10);
    assert.equal(exceeded.protein, false);
  });

  // 4. Authentication & Security
  await test('Protected endpoints reject unauthenticated requests with 401', async () => {
    for (const ep of ['/api/account', '/api/home', '/api/meals', '/api/saved-recipes', '/api/recommendations']) {
      const { status } = await req('GET', ep);
      assert.equal(status, 401, `${ep} should require auth`);
    }
  });

  await test('User signup validates and hashes password, prevents duplicates', async () => {
    const bad = await req('POST', '/api/auth/signup', {
      body: { first_name: 'Riya', last_name: 'Patel', email: 'bad-email', password: '123', confirm_password: '456' }
    });
    assert.equal(bad.status, 400);

    const signupA = await req('POST', '/api/auth/signup', {
      body: {
        first_name: 'Riya',
        last_name: 'Patel',
        email: 'riya@nutrichef.test',
        password: 'password123',
        confirm_password: 'password123',
        date_of_birth: '2002-05-14',
        gender: 'female',
        height_cm: 164,
        weight_kg: 58,
        dietary_preference: 'vegetarian'
      }
    });
    assert.equal(signupA.status, 201);
    assert.ok(signupA.data.token);
    assert.equal(signupA.data.user.password_hash, undefined);
    tokenA = signupA.data.token;
    userAId = signupA.data.user.id;

    // Duplicate registration must fail with 409
    const dup = await req('POST', '/api/auth/signup', {
      body: {
        first_name: 'Riya',
        last_name: 'Dup',
        email: 'RIYA@nutrichef.test',
        password: 'password123',
        confirm_password: 'password123'
      }
    });
    assert.equal(dup.status, 409);

    // Create second user for isolation check
    const signupB = await req('POST', '/api/auth/signup', {
      body: {
        first_name: 'Arjun',
        last_name: 'Rao',
        email: 'arjun@nutrichef.test',
        password: 'password456',
        confirm_password: 'password456',
        date_of_birth: '2000-03-10',
        gender: 'male',
        height_cm: 178,
        weight_kg: 74,
        dietary_preference: 'non-vegetarian'
      }
    });
    assert.equal(signupB.status, 201);
    tokenB = signupB.data.token;
  });

  await test('Login succeeds with valid password and rejects incorrect password', async () => {
    const fail = await req('POST', '/api/auth/login', {
      body: { email: 'riya@nutrichef.test', password: 'wrongpassword' }
    });
    assert.equal(fail.status, 401);

    const ok = await req('POST', '/api/auth/login', {
      body: { email: 'riya@nutrichef.test', password: 'password123' }
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.data.token);
  });

  await test('Forgot-password & reset-password flow works end-to-end', async () => {
    const fp = await req('POST', '/api/auth/forgot-password', {
      body: { email: 'riya@nutrichef.test' }
    });
    assert.equal(fp.status, 200);
    assert.ok(fp.data.reset_token);

    const rp = await req('POST', '/api/auth/reset-password', {
      body: { token: fp.data.reset_token, new_password: 'newpassword123', confirm_password: 'newpassword123' }
    });
    assert.equal(rp.status, 200);

    const loginOld = await req('POST', '/api/auth/login', {
      body: { email: 'riya@nutrichef.test', password: 'password123' }
    });
    assert.equal(loginOld.status, 401);

    const loginNew = await req('POST', '/api/auth/login', {
      body: { email: 'riya@nutrichef.test', password: 'newpassword123' }
    });
    assert.equal(loginNew.status, 200);
    tokenA = loginNew.data.token;
  });

  // 5. Account Update & Target Recalculation
  await test('Account profile update persists and recalculates nutrition targets', async () => {
    const before = await req('GET', '/api/account', { token: tokenA });
    const oldTarget = before.data.user.targets.calories;

    const updated = await req('PUT', '/api/account', {
      token: tokenA,
      body: { weight_kg: 68, height_cm: 168 }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.user.weight_kg, 68);
    assert.equal(updated.data.user.targets.protein, 68);
    assert.ok(updated.data.user.targets.calories > oldTarget);
  });

  // 6. AI Ingredient Analysis Fallback (no GEMINI_API_KEY)
  await test('Ingredient image analysis handles missing GEMINI_API_KEY gracefully without faking detections', async () => {
    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    const form = new FormData();
    form.append('image', new Blob([pngBytes], { type: 'image/png' }), 'test.png');

    const { status, data } = await req('POST', '/api/ingredients/analyze', {
      token: tokenA,
      body: form,
      isForm: true
    });
    assert.equal(status, 200);
    assert.equal(data.configured, false);
    assert.deepEqual(data.ingredients, []);
    assert.ok(data.message.includes('GEMINI_API_KEY'));
  });

  await test('Meal plate analysis handles missing GEMINI_API_KEY gracefully without faking nutrients', async () => {
    const pngBytes = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    const form = new FormData();
    form.append('image', new Blob([pngBytes], { type: 'image/png' }), 'plate.png');

    const { status, data } = await req('POST', '/api/meals/analyze-plate', {
      token: tokenA,
      body: form,
      isForm: true
    });
    assert.equal(status, 200);
    assert.equal(data.configured, false);
    assert.equal(data.is_food, false);
    assert.equal(data.totals, null);
    assert.ok(data.message.includes('GEMINI_API_KEY'));
  });

  // 7. Daily Meal Logic: Cases 1, 2, 3, and 4
  await test('Case 1: Breakfast login with ingredients generates breakfast + lunch + dinner plan', async () => {
    const date = '2026-12-20';
    const rec = await req('POST', '/api/recommend', {
      token: tokenA,
      body: { date, hour: 8, ingredients: ['spinach', 'paneer', 'tomato', 'onion'] }
    });
    assert.equal(rec.status, 200);
    assert.ok(rec.data.plan.breakfast);
    assert.ok(rec.data.plan.lunch);
    assert.ok(rec.data.plan.dinner);
    assert.equal(rec.data.plan.breakfast.dietary_category !== 'non-vegetarian', true);
    assert.ok(rec.data.currentRecommendation.name);

    // Repeat login same day retains exact same plan (Case 4)
    const repeat = await req('GET', `/api/home?date=${date}&hour=8`, { token: tokenA });
    assert.equal(repeat.data.plan.breakfast.id, rec.data.plan.breakfast.id);
    assert.equal(repeat.data.plan.lunch.id, rec.data.plan.lunch.id);
    assert.equal(repeat.data.plan.dinner.id, rec.data.plan.dinner.id);
  });

  await test('Case 2: First login during lunch asks for breakfast, logs it, and stops asking', async () => {
    const date = '2026-12-21';
    const initial = await req('GET', `/api/home?date=${date}&hour=13`, { token: tokenA });
    assert.equal(initial.data.requiredPreviousMeals.length, 1);
    assert.equal(initial.data.requiredPreviousMeals[0].meal_type, 'breakfast');

    const logB = await req('POST', '/api/meals', {
      token: tokenA,
      body: { date, meal_type: 'breakfast', description: '2 idli and 1 sambar' }
    });
    assert.equal(logB.status, 201);
    assert.ok(logB.data.consumed.calories > 150);

    // Duplicate breakfast submission does NOT duplicate records
    const dupLog = await req('POST', '/api/meals', {
      token: tokenA,
      body: { date, meal_type: 'breakfast', description: '2 idli and 1 sambar' }
    });
    assert.equal(dupLog.data.duplicate, true);
    assert.equal(dupLog.data.meals.length, 1);

    // After completing breakfast, do NOT ask for breakfast again
    const after = await req('GET', `/api/home?date=${date}&hour=13`, { token: tokenA });
    assert.equal(after.data.requiredPreviousMeals.length, 0);

    const rec = await req('POST', '/api/recommend', {
      token: tokenA,
      body: { date, hour: 13, ingredients: ['chickpeas', 'tomato', 'onion', 'rice'] }
    });
    assert.ok(rec.data.plan.lunch);
    assert.ok(rec.data.plan.dinner);
  });

  await test('Case 3: First login during dinner asks for both breakfast and lunch', async () => {
    const date = '2026-12-22';
    const initial = await req('GET', `/api/home?date=${date}&hour=19`, { token: tokenA });
    assert.equal(initial.data.requiredPreviousMeals.length, 2);

    await req('POST', '/api/meals', {
      token: tokenA,
      body: { date, meal_type: 'breakfast', description: 'vegetable poha' }
    });
    const mid = await req('GET', `/api/home?date=${date}&hour=19`, { token: tokenA });
    assert.equal(mid.data.requiredPreviousMeals.length, 1);
    assert.equal(mid.data.requiredPreviousMeals[0].meal_type, 'lunch');

    await req('POST', '/api/meals', {
      token: tokenA,
      body: { date, meal_type: 'lunch', description: 'rajma rice' }
    });
    const ready = await req('GET', `/api/home?date=${date}&hour=19`, { token: tokenA });
    assert.equal(ready.data.requiredPreviousMeals.length, 0);
    assert.ok(ready.data.consumed.calories > 500);
  });

  // 8. Saved Recipes & User Isolation
  await test('Saved recipes persist and remain isolated between users', async () => {
    const saveRes = await req('POST', '/api/saved-recipes', {
      token: tokenA,
      body: { recipe_id: sampleRecipeId }
    });
    assert.equal(saveRes.status, 201);

    const listA = await req('GET', '/api/saved-recipes', { token: tokenA });
    assert.equal(listA.data.saved_recipes.length, 1);
    assert.equal(listA.data.saved_recipes[0].id, sampleRecipeId);

    const listB = await req('GET', '/api/saved-recipes', { token: tokenB });
    assert.equal(listB.data.saved_recipes.length, 0, 'User B must not see User A saved recipes');

    const del = await req('DELETE', `/api/saved-recipes/${sampleRecipeId}`, { token: tokenA });
    assert.equal(del.status, 200);

    const afterDel = await req('GET', '/api/saved-recipes', { token: tokenA });
    assert.equal(afterDel.data.saved_recipes.length, 0);
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed.\n`);

  server.close();
  // Clean up test db files
  for (const ext of ['', '-wal', '-shm']) {
    if (fs.existsSync(fullTestDb + ext)) fs.unlinkSync(fullTestDb + ext);
  }

  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('Fatal test runner error:', err);
  if (server) server.close();
  process.exit(1);
});
