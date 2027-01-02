/**
 * NutriChef Main Dashboard Controller
 */
document.addEventListener('DOMContentLoaded', () => {
  if (!NutriChef.requireAuth()) return;

  const state = {
    homeData: null,
    ingredients: [],
    selectedFile: null,
    alternatives: [],
    activeRecommendation: null,
    recognition: null,
    isListening: false
  };

  // Logout
  document.getElementById('logout-btn').addEventListener('click', () => NutriChef.logout());

  // Initialize dashboard
  loadHome();

  async function loadHome() {
    try {
      const localDate = NutriChef.getLocalDate();
      const localHour = new Date().getHours();
      const data = await NutriChef.apiFetch(`/api/home?date=${encodeURIComponent(localDate)}&hour=${localHour}`);
      state.homeData = data;
      state.activeRecommendation = data.currentRecommendation || null;

      // Sync stored detected ingredients from today's plan if local list is empty
      if (state.ingredients.length === 0 && data.plan && Array.isArray(data.plan.detected_ingredients) && data.plan.detected_ingredients.length > 0) {
        state.ingredients = [...data.plan.detected_ingredients];
      }

      renderAll();
    } catch (err) {
      NutriChef.toast(err.message || 'Unable to load dashboard.', 'error');
    }
  }

  function renderAll() {
    const d = state.homeData;
    if (!d) return;

    // Nav badge
    document.getElementById('nav-saved-count').textContent = d.saved_count ?? (d.savedRecipeIds ? d.savedRecipeIds.length : 0);

    // Welcome banner
    document.getElementById('welcome-title').textContent = `Welcome, ${d.user.first_name}!`;
    document.getElementById('welcome-greeting').textContent = d.mealPeriod.greeting;
    document.getElementById('meal-period-pill').textContent = `Current Slot: ${d.mealPeriod.label}`;
    document.getElementById('current-date-pill').textContent = NutriChef.formatNiceDate(d.date);

    // AI status badge
    const aiBadge = document.getElementById('ai-status-badge');
    const aiNotice = document.getElementById('ai-notice');
    if (d.ai_configured) {
      aiBadge.className = 'badge badge-green';
      aiBadge.textContent = 'Gemini Vision Ready';
      aiNotice.innerHTML = '';
    } else {
      aiBadge.className = 'badge badge-orange';
      aiBadge.textContent = 'Manual Mode';
      aiNotice.innerHTML = `<div class="alert alert-info" style="font-size:0.85rem;">
        <span><strong>AI Tip:</strong> <code>GEMINI_API_KEY</code> is not configured in <code>.env</code> yet. Image analysis will show setup guidance — meanwhile you can type your available ingredients below to get full personalized recommendations.</span>
      </div>`;
    }

    renderPreviousMealsPrompt();
    renderNutritionDashboard();
    renderIngredientsChips();
    renderFeaturedRecommendation();
    renderMealPlanGrid();
    renderTodayMealsList();
  }

  // ---------------- D. Previous Meal Prompt ----------------
  function renderPreviousMealsPrompt() {
    const section = document.getElementById('previous-meal-section');
    const container = document.getElementById('previous-meal-forms');
    const required = state.homeData.requiredPreviousMeals || [];

    if (required.length === 0) {
      section.classList.add('hidden');
      container.innerHTML = '';
      return;
    }

    section.classList.remove('hidden');
    container.innerHTML = required.map((item) => `
      <form class="prev-meal-form" data-meal-type="${item.meal_type}" style="display:flex; flex-wrap:wrap; gap:0.65rem; align-items:end; background:#fff; padding:1rem; border-radius:16px; border:1px solid #F2DEC8;">
        <div class="form-group" style="flex:1; min-width:220px;">
          <label for="prev-${item.meal_type}">${NutriChef.escapeHtml(item.question)}</label>
          <input class="input" type="text" id="prev-${item.meal_type}" placeholder="e.g., ${item.meal_type === 'breakfast' ? '2 idli and sambar' : 'Dal tadka with jeera rice'}" required />
        </div>
        <button type="submit" class="btn btn-accent">Log ${item.meal_type.charAt(0).toUpperCase() + item.meal_type.slice(1)}</button>
      </form>
    `).join('');

    container.querySelectorAll('.prev-meal-form').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const mealType = form.dataset.mealType;
        const input = form.querySelector('input');
        const description = input.value.trim();
        if (!description) return;

        const btn = form.querySelector('button');
        btn.disabled = true;
        btn.textContent = 'Estimating...';

        try {
          const res = await NutriChef.apiFetch('/api/meals', {
            method: 'POST',
            body: JSON.stringify({
              date: state.homeData.date,
              meal_type: mealType,
              description
            })
          });
          NutriChef.toast(res.estimation_note ? `${res.message} ${res.estimation_note}` : res.message);
          await loadHome();
        } catch (err) {
          NutriChef.toast(err.message, 'error');
          btn.disabled = false;
          btn.textContent = `Log ${mealType.charAt(0).toUpperCase() + mealType.slice(1)}`;
        }
      });
    });
  }

  // ---------------- C. Daily Nutrition Progress ----------------
  function renderNutritionDashboard() {
    const { targets, consumed, remaining, exceeded, exceededBy } = state.homeData;
    const sub = document.getElementById('targets-subtitle');
    sub.textContent = targets.assumptions?.used_defaults
      ? `Using fallback defaults (age ${targets.assumptions.age}, ${targets.assumptions.weight_kg} kg, ${targets.assumptions.height_cm} cm). Update your Account for exact targets.`
      : `Mifflin-St Jeor target (BMR ${targets.bmr} kcal × 1.45) • ${targets.assumptions.weight_kg} kg, ${targets.assumptions.height_cm} cm, age ${targets.assumptions.age}.`;

    const metrics = [
      { key: 'calories', label: 'Calories', unit: 'kcal', cls: 'calories' },
      { key: 'protein', label: 'Protein', unit: 'g', cls: 'protein' },
      { key: 'carbohydrates', label: 'Carbs', unit: 'g', cls: 'carbs' },
      { key: 'fat', label: 'Fat', unit: 'g', cls: 'fat' },
      { key: 'fiber', label: 'Fiber', unit: 'g', cls: 'fiber' }
    ];

    const grid = document.getElementById('nutrition-bars-grid');
    grid.innerHTML = metrics.map((m) => {
      const targetVal = Number(targets[m.key]) || 1;
      const consumedVal = Number(consumed[m.key]) || 0;
      const remVal = Number(remaining[m.key]) || 0;
      const isOver = Boolean(exceeded[m.key]);
      const overAmt = Number(exceededBy[m.key]) || 0;
      const pct = Math.min(100, Math.round((consumedVal / targetVal) * 100));

      return `
        <div class="nutrient-box ${isOver ? 'exceeded' : ''}">
          <div class="nutrient-label">
            <span>${m.label}</span>
            <span>${pct}%</span>
          </div>
          <div class="nutrient-numbers">${consumedVal}<span> / ${targetVal} ${m.unit}</span></div>
          <div class="progress-track">
            <div class="progress-fill ${isOver ? 'over' : m.cls}" style="width:${pct}%"></div>
          </div>
          <div class="nutrient-status ${isOver ? 'over' : ''}">
            ${isOver ? `Exceeded by ${overAmt} ${m.unit}` : `${remVal} ${m.unit} remaining`}
          </div>
        </div>
      `;
    }).join('');

    const overList = metrics.filter((m) => exceeded[m.key]).map((m) => `${m.label} (+${exceededBy[m.key]} ${m.unit})`);
    const banner = document.getElementById('exceeded-banner');
    if (overList.length > 0) {
      banner.classList.remove('hidden');
      banner.innerHTML = `<strong>Heads up:</strong> You have exceeded today's target for ${NutriChef.escapeHtml(overList.join(', '))}. Consider lighter, low-calorie options for your remaining meals.`;
    } else {
      banner.classList.add('hidden');
    }
  }

  // ---------------- E. Ingredient Upload & Chips ----------------
  const fileInput = document.getElementById('ingredient-file-input');
  const dropzone = document.getElementById('dropzone');
  const previewWrap = document.getElementById('upload-preview');
  const previewImg = document.getElementById('preview-img');
  const removePreviewBtn = document.getElementById('remove-preview-btn');
  const analyzeBtn = document.getElementById('analyze-btn');
  const analyzeLoading = document.getElementById('analyze-loading');

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    });
  });

  dropzone.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) handleSelectedFile(file);
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) handleSelectedFile(file);
  });

  function handleSelectedFile(file) {
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      NutriChef.toast('Please upload a JPG, JPEG, PNG, or WEBP image.', 'error');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      NutriChef.toast('Image exceeds the 8 MB maximum size.', 'error');
      return;
    }
    state.selectedFile = file;
    const reader = new FileReader();
    reader.onload = (e) => {
      previewImg.src = e.target.result;
      previewWrap.classList.remove('hidden');
      analyzeBtn.disabled = false;
    };
    reader.readAsDataURL(file);
  }

  removePreviewBtn.addEventListener('click', () => {
    state.selectedFile = null;
    fileInput.value = '';
    previewImg.src = '';
    previewWrap.classList.add('hidden');
    analyzeBtn.disabled = true;
  });

  analyzeBtn.addEventListener('click', async () => {
    if (!state.selectedFile) return;
    analyzeBtn.disabled = true;
    analyzeLoading.classList.remove('hidden');

    try {
      const formData = new FormData();
      formData.append('image', state.selectedFile);

      const res = await NutriChef.apiFetch('/api/ingredients/analyze', {
        method: 'POST',
        body: formData
      });

      if (!res.configured) {
        NutriChef.toast(res.message, 'warning');
        document.getElementById('ai-notice').innerHTML = `<div class="alert alert-warning">${NutriChef.escapeHtml(res.message)}</div>`;
      } else if (Array.isArray(res.ingredients) && res.ingredients.length > 0) {
        res.ingredients.forEach((item) => addIngredient(item));
        renderIngredientsChips();
        NutriChef.toast(res.message);
      } else {
        NutriChef.toast(res.message || 'No ingredients detected. Add them manually below.', 'warning');
      }
    } catch (err) {
      NutriChef.toast(err.message, 'error');
    } finally {
      analyzeLoading.classList.add('hidden');
      analyzeBtn.disabled = !state.selectedFile;
    }
  });

  function addIngredient(raw) {
    const clean = String(raw || '').trim().toLowerCase();
    if (!clean) return;
    if (!state.ingredients.includes(clean)) {
      state.ingredients.push(clean);
    }
  }

  function renderIngredientsChips() {
    const wrap = document.getElementById('ingredients-chips');
    if (state.ingredients.length === 0) {
      wrap.innerHTML = '<span style="font-size:0.86rem; color:var(--text-light);">No ingredients added yet. Upload a photo or type ingredients below.</span>';
      return;
    }
    wrap.innerHTML = state.ingredients.map((ing, idx) => `
      <span class="chip">
        ${NutriChef.escapeHtml(ing)}
        <button type="button" data-idx="${idx}" aria-label="Remove ${NutriChef.escapeHtml(ing)}">&times;</button>
      </span>
    `).join('');

    wrap.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.ingredients.splice(Number(btn.dataset.idx), 1);
        renderIngredientsChips();
      });
    });
  }

  const manualInput = document.getElementById('manual-ingredient-input');
  const addManual = () => {
    const raw = manualInput.value;
    if (!raw.trim()) return;
    raw.split(',').forEach((item) => addIngredient(item));
    manualInput.value = '';
    renderIngredientsChips();
  };

  document.getElementById('add-ingredient-btn').addEventListener('click', addManual);
  manualInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addManual();
    }
  });

  // Suggest My Meal button
  document.getElementById('suggest-meal-btn').addEventListener('click', () => requestRecommendation(false));
  document.getElementById('refresh-plan-btn').addEventListener('click', () => requestRecommendation(true));

  async function requestRecommendation(forceRefresh = false) {
    // Capture any un-submitted text sitting in manual input box
    if (manualInput.value.trim()) {
      addManual();
    }

    const btn = document.getElementById('suggest-meal-btn');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Finding best meal...';

    try {
      const res = await NutriChef.apiFetch('/api/recommend', {
        method: 'POST',
        body: JSON.stringify({
          date: state.homeData.date,
          hour: new Date().getHours(),
          ingredients: state.ingredients,
          force_refresh: forceRefresh
        })
      });

      state.homeData = {
        ...state.homeData,
        ...res
      };
      state.alternatives = res.alternatives || [];
      state.activeRecommendation = res.currentRecommendation || res.alternatives?.[0] || null;
      NutriChef.toast(res.message);
      renderAll();
    } catch (err) {
      NutriChef.toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Suggest My Meal';
    }
  }

  // ---------------- F. Featured Meal Recommendation ----------------
  function renderFeaturedRecommendation() {
    const container = document.getElementById('recommendation-content');
    const slotBadge = document.getElementById('rec-slot-badge');
    const heading = document.getElementById('rec-heading');
    const matchBadge = document.getElementById('rec-match-badge');

    const period = state.homeData.mealPeriod.period;
    const label = state.homeData.mealPeriod.label;
    slotBadge.textContent = `${label} Recommendation`;

    const recipe = state.activeRecommendation;
    if (!recipe) {
      heading.textContent = `Your ${label} Plan`;
      matchBadge.classList.add('hidden');
      container.innerHTML = `
        <div class="empty-state">
          <p style="font-size:2rem; margin-bottom:0.4rem;">🥗</p>
          <h3>No ${label.toLowerCase()} recommendation yet</h3>
          <p style="margin-bottom:1.1rem;">Add ingredients on the left or click below to generate today's complete breakfast, lunch, and dinner plan.</p>
          <button type="button" class="btn btn-primary" id="inline-generate-btn">Generate Today's Plan</button>
        </div>
      `;
      const genBtn = document.getElementById('inline-generate-btn');
      if (genBtn) genBtn.addEventListener('click', () => requestRecommendation(false));
      return;
    }

    heading.textContent = recipe.name;
    if (recipe.match_score !== undefined) {
      matchBadge.classList.remove('hidden');
      matchBadge.textContent = `${recipe.match_score}% Match`;
    } else {
      matchBadge.classList.add('hidden');
    }

    const isSaved = (state.homeData.savedRecipeIds || []).includes(recipe.id);
    const isCompleted = (state.homeData.completedMeals || []).includes(period);
    const matchedSet = new Set((recipe.matched_ingredients || []).map((i) => i.toLowerCase()));

    const ingredientsHtml = (recipe.ingredients || [])
      .map((ing) => `<span class="chip ${matchedSet.has(ing.toLowerCase()) ? 'matched' : ''}">${NutriChef.escapeHtml(ing)}</span>`)
      .join('');

    const stepsHtml = (recipe.instructions || [])
      .map((step) => `<li>${NutriChef.escapeHtml(step)}</li>`)
      .join('');

    const altsHtml = state.alternatives.length > 1
      ? `<div class="alt-recipes-row">
           <span style="font-size:0.84rem; color:var(--text-muted); font-weight:700; width:100%;">Other strong matches:</span>
           ${state.alternatives.slice(0, 5).map((alt) => `
             <button type="button" class="voice-prompt-chip alt-pick-btn" data-id="${alt.id}" style="${alt.id === recipe.id ? 'background:var(--sage-light); border-color:var(--green-primary);' : ''}">
               ${NutriChef.escapeHtml(alt.name)} (${Math.round(alt.calories)} kcal)
             </button>
           `).join('')}
         </div>`
      : '';

    container.innerHTML = `
      <div style="display:flex; flex-wrap:wrap; gap:0.45rem; margin-bottom:0.75rem;">
        <span class="badge badge-orange">${NutriChef.escapeHtml(NutriChef.dietLabel(recipe.dietary_category))}</span>
        <span class="badge badge-neutral">⏱ ${Number(recipe.prep_time_minutes || 20)} mins</span>
        ${recipe.matched_ingredients?.length ? `<span class="badge badge-green">${recipe.matched_ingredients.length} ingredient(s) matched</span>` : ''}
      </div>

      <p style="color:var(--text-muted); font-size:0.96rem;">${NutriChef.escapeHtml(recipe.description)}</p>

      <div class="recipe-macro-row">
        <div class="macro-pill"><strong>${Math.round(recipe.calories)}</strong><span>kcal</span></div>
        <div class="macro-pill"><strong>${recipe.protein}g</strong><span>Protein</span></div>
        <div class="macro-pill"><strong>${recipe.carbohydrates}g</strong><span>Carbs</span></div>
        <div class="macro-pill"><strong>${recipe.fat}g</strong><span>Fat</span></div>
        <div class="macro-pill"><strong>${recipe.fiber}g</strong><span>Fiber</span></div>
      </div>

      <h4 style="color:var(--green-dark); margin:0.9rem 0 0.35rem; font-size:0.96rem;">Ingredients</h4>
      <div class="chips-wrap">${ingredientsHtml}</div>

      <h4 style="color:var(--green-dark); margin:0.9rem 0 0.4rem; font-size:0.96rem;">Cooking Instructions</h4>
      <ol class="recipe-steps">${stepsHtml}</ol>

      <div style="display:flex; flex-wrap:wrap; gap:0.7rem; margin-top:1.25rem;">
        <button type="button" class="btn ${isCompleted ? 'btn-soft' : 'btn-primary'}" id="log-rec-btn">
          ${isCompleted ? `${label} Completed ✓` : `I Ate This (${label})`}
        </button>
        <button type="button" class="btn ${isSaved ? 'btn-soft' : 'btn-outline'}" id="save-rec-btn">
          ${isSaved ? 'Saved Recipe ♥' : 'Save Recipe'}
        </button>
      </div>
      ${altsHtml}
    `;

    // Log current recommended meal
    document.getElementById('log-rec-btn').addEventListener('click', async () => {
      if (isCompleted) {
        NutriChef.toast(`${label} is already logged for today!`, 'warning');
        return;
      }
      await logRecipeMeal(recipe, period);
    });

    // Save recipe toggle
    document.getElementById('save-rec-btn').addEventListener('click', async (e) => {
      await toggleSaveRecipe(recipe, e.currentTarget);
    });

    // Switch among alternative matches
    container.querySelectorAll('.alt-pick-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = state.alternatives.find((a) => a.id === Number(btn.dataset.id));
        if (chosen) {
          state.activeRecommendation = chosen;
          renderFeaturedRecommendation();
        }
      });
    });
  }

  // ---------------- G. Today's Meal Plan Trio ----------------
  function renderMealPlanGrid() {
    const grid = document.getElementById('meal-plan-grid');
    const plan = state.homeData.plan;
    const completedSet = new Set(state.homeData.completedMeals || []);
    const currentSlot = state.homeData.mealPeriod.period;
    const slots = [
      { key: 'breakfast', label: 'Breakfast', time: '5:00 AM – 10:59 AM' },
      { key: 'lunch', label: 'Lunch', time: '11:00 AM – 3:59 PM' },
      { key: 'dinner', label: 'Dinner', time: '4:00 PM onwards' }
    ];

    grid.innerHTML = slots.map((slot, idx) => {
      const mealRecord = (state.homeData.meals || []).find((m) => m.meal_type === slot.key);
      const planned = plan ? plan[slot.key] : null;
      const isCompleted = completedSet.has(slot.key);
      const isCurrent = slot.key === currentSlot;
      const currentIndex = slots.findIndex((s) => s.key === currentSlot);

      let statusBadge = '<span class="badge badge-neutral">Upcoming</span>';
      if (isCompleted) statusBadge = '<span class="badge badge-green">Completed ✓</span>';
      else if (isCurrent) statusBadge = '<span class="badge badge-orange">Active Now</span>';
      else if (planned && idx > currentIndex) statusBadge = '<span class="badge badge-sage">Planned</span>';
      else if (planned) statusBadge = '<span class="badge badge-sage">Planned</span>';

      const displayName = mealRecord?.description || planned?.name || 'Not generated yet';
      const displayCal = mealRecord ? Math.round(mealRecord.calories) : (planned ? Math.round(planned.calories) : '—');
      const displayPro = mealRecord ? mealRecord.protein : (planned ? planned.protein : '—');
      const displayCarb = mealRecord ? mealRecord.carbohydrates : (planned ? planned.carbohydrates : '—');
      const displayFat = mealRecord ? mealRecord.fat : (planned ? planned.fat : '—');

      return `
        <article class="plan-card ${isCompleted ? 'completed' : ''} ${isCurrent && !isCompleted ? 'active-slot' : ''}">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; margin-bottom:0.65rem;">
              <div>
                <div style="font-weight:800; color:var(--green-dark); font-size:1rem;">${slot.label}</div>
                <div style="font-size:0.78rem; color:var(--text-light);">${slot.time}</div>
              </div>
              ${statusBadge}
            </div>
            <h3 style="font-size:1.18rem; margin-bottom:0.4rem;">${NutriChef.escapeHtml(displayName)}</h3>
            <p style="font-size:0.86rem; color:var(--text-muted); margin-bottom:0.8rem;">
              ${isCompleted
                ? `Logged (${NutriChef.escapeHtml(mealRecord?.source || 'recorded')})`
                : (planned ? NutriChef.escapeHtml(planned.description) : 'Generate today\'s plan to get a balanced recommendation.')}
            </p>
            <div class="plan-card-macros">
              <div><strong>${displayCal}</strong>kcal</div>
              <div><strong>${displayPro}${displayPro !== '—' ? 'g' : ''}</strong>Pro</div>
              <div><strong>${displayCarb}${displayCarb !== '—' ? 'g' : ''}</strong>Carb</div>
              <div><strong>${displayFat}${displayFat !== '—' ? 'g' : ''}</strong>Fat</div>
            </div>
          </div>

          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            ${planned ? `<button type="button" class="btn btn-outline btn-sm view-plan-btn" data-slot="${slot.key}">View Recipe</button>` : ''}
            ${planned && !isCompleted ? `<button type="button" class="btn btn-primary btn-sm log-plan-btn" data-slot="${slot.key}">Mark Eaten</button>` : ''}
          </div>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('.view-plan-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = plan?.[btn.dataset.slot];
        if (!recipe) return;
        const isSaved = (state.homeData.savedRecipeIds || []).includes(recipe.id);
        NutriChef.openRecipeModal(recipe, {
          isSaved,
          onSave: async (r, modalBtn) => {
            await toggleSaveRecipe(r, modalBtn);
          }
        });
      });
    });

    grid.querySelectorAll('.log-plan-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const slot = btn.dataset.slot;
        const recipe = plan?.[slot];
        if (recipe) await logRecipeMeal(recipe, slot);
      });
    });
  }

  // ---------------- Today's Logged Meals List ----------------
  function renderTodayMealsList() {
    const list = document.getElementById('today-meals-list');
    const meals = state.homeData.meals || [];
    if (meals.length === 0) {
      list.innerHTML = '<div style="color:var(--text-muted); font-size:0.93rem;">No meals logged yet today. Log a recommended meal or snack to update your progress bars!</div>';
      return;
    }

    list.innerHTML = meals.map((m) => `
      <div class="meal-history-item">
        <div>
          <span class="badge badge-sage" style="margin-right:0.45rem;">${NutriChef.escapeHtml(m.meal_type.toUpperCase())}</span>
          <strong style="color:var(--green-dark);">${NutriChef.escapeHtml(m.description)}</strong>
          <div style="font-size:0.84rem; color:var(--text-muted); margin-top:0.2rem;">
            ${Math.round(m.calories)} kcal • P: ${m.protein}g • C: ${m.carbohydrates}g • F: ${m.fat}g • Fiber: ${m.fiber}g
          </div>
        </div>
        <button type="button" class="btn btn-danger-outline btn-sm delete-meal-btn" data-id="${m.id}">Remove</button>
      </div>
    `).join('');

    list.querySelectorAll('.delete-meal-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await NutriChef.apiFetch(`/api/meals/${btn.dataset.id}`, { method: 'DELETE' });
          NutriChef.toast('Meal removed from today.');
          await loadHome();
        } catch (err) {
          NutriChef.toast(err.message, 'error');
        }
      });
    });
  }

  // ---------------- Helpers: Log & Save ----------------
  async function logRecipeMeal(recipe, mealType) {
    try {
      const res = await NutriChef.apiFetch('/api/meals', {
        method: 'POST',
        body: JSON.stringify({
          date: state.homeData.date,
          meal_type: mealType,
          recipe_id: recipe.id,
          description: recipe.name
        })
      });
      NutriChef.toast(res.message);
      await loadHome();
    } catch (err) {
      NutriChef.toast(err.message, 'error');
    }
  }

  async function toggleSaveRecipe(recipe, buttonEl) {
    const savedIds = new Set(state.homeData.savedRecipeIds || []);
    const isCurrentlySaved = savedIds.has(recipe.id);
    try {
      if (isCurrentlySaved) {
        await NutriChef.apiFetch(`/api/saved-recipes/${recipe.id}`, { method: 'DELETE' });
        state.homeData.savedRecipeIds = Array.from(savedIds).filter((id) => id !== recipe.id);
        state.homeData.saved_count = state.homeData.savedRecipeIds.length;
        if (buttonEl) {
          buttonEl.className = 'btn btn-outline';
          buttonEl.textContent = 'Save Recipe';
        }
        NutriChef.toast('Removed from saved recipes.');
      } else {
        await NutriChef.apiFetch('/api/saved-recipes', {
          method: 'POST',
          body: JSON.stringify({ recipe_id: recipe.id })
        });
        savedIds.add(recipe.id);
        state.homeData.savedRecipeIds = Array.from(savedIds);
        state.homeData.saved_count = state.homeData.savedRecipeIds.length;
        if (buttonEl) {
          buttonEl.className = 'btn btn-soft';
          buttonEl.textContent = 'Saved Recipe ♥';
        }
        NutriChef.toast(`Saved "${recipe.name}"!`);
      }
      document.getElementById('nav-saved-count').textContent = state.homeData.saved_count;
    } catch (err) {
      NutriChef.toast(err.message, 'error');
    }
  }

  // ---------------- Custom Meal / Snack Modal ----------------
  const customModal = document.getElementById('custom-meal-modal');
  document.getElementById('quick-log-btn').addEventListener('click', () => customModal.classList.remove('hidden'));
  document.getElementById('close-custom-modal').addEventListener('click', () => customModal.classList.add('hidden'));
  customModal.addEventListener('click', (e) => {
    if (e.target === customModal) customModal.classList.add('hidden');
  });

  document.getElementById('custom-meal-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertBox = document.getElementById('custom-meal-alert');
    alertBox.innerHTML = '';

    const payload = {
      date: state.homeData.date,
      meal_type: document.getElementById('custom-meal-type').value,
      description: document.getElementById('custom-meal-desc').value.trim(),
      replace_existing: true
    };
    const cal = document.getElementById('custom-cal').value;
    if (cal !== '') {
      payload.calories = Number(cal);
      payload.protein = Number(document.getElementById('custom-pro').value) || 0;
      payload.carbohydrates = Number(document.getElementById('custom-carb').value) || 0;
      payload.fat = Number(document.getElementById('custom-fat').value) || 0;
      payload.fiber = 0;
    }

    try {
      const res = await NutriChef.apiFetch('/api/meals', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      customModal.classList.add('hidden');
      e.target.reset();
      NutriChef.toast(res.estimation_note ? `${res.message} ${res.estimation_note}` : res.message);
      await loadHome();
    } catch (err) {
      alertBox.innerHTML = `<div class="alert alert-error">${NutriChef.escapeHtml(err.message)}</div>`;
    }
  });

  // ---------------- H. Voice Assistant (Manual Activation Only) ----------------
  const micBtn = document.getElementById('voice-mic-btn');
  const voiceStatus = document.getElementById('voice-status-badge');
  const voiceReply = document.getElementById('voice-reply-text');

  function answerVoiceQuery(question) {
    const q = String(question || '').toLowerCase();
    const d = state.homeData;
    if (!d) return 'Your dashboard is still loading. Please try again in a moment.';

    if (q.includes('breakfast')) {
      const b = d.plan?.breakfast;
      return b
        ? `Your breakfast recommendation is ${b.name}, with ${Math.round(b.calories)} calories and ${b.protein} grams of protein.`
        : 'You do not have a breakfast recommendation yet. Click Suggest My Meal to generate your daily plan.';
    }
    if (q.includes('lunch')) {
      const l = d.plan?.lunch;
      return l
        ? `Your lunch recommendation is ${l.name}, with ${Math.round(l.calories)} calories and ${l.protein} grams of protein.`
        : 'You do not have a lunch recommendation yet. Click Suggest My Meal to create your plan.';
    }
    if (q.includes('dinner')) {
      const dn = d.plan?.dinner;
      return dn
        ? `For dinner, I recommend ${dn.name}, providing ${Math.round(dn.calories)} calories and ${dn.protein} grams of protein.`
        : 'You do not have a dinner recommendation yet. Generate today\'s plan first.';
    }
    if (q.includes('calorie')) {
      return `You have consumed ${Math.round(d.consumed.calories)} calories out of your ${d.targets.calories} calorie goal. You have ${Math.round(d.remaining.calories)} calories remaining today.`;
    }
    if (q.includes('protein')) {
      return d.exceeded.protein
        ? `You have already met your protein goal with ${d.consumed.protein} grams consumed out of ${d.targets.protein} grams.`
        : `You need ${d.remaining.protein} more grams of protein today. You have consumed ${d.consumed.protein} out of ${d.targets.protein} grams.`;
    }
    if (q.includes('carb')) {
      return `You have eaten ${d.consumed.carbohydrates} grams of carbohydrates out of ${d.targets.carbohydrates} grams, with ${d.remaining.carbohydrates} grams remaining.`;
    }
    if (q.includes('fat')) {
      return `You have eaten ${d.consumed.fat} grams of fat out of ${d.targets.fat} grams, leaving ${d.remaining.fat} grams for today.`;
    }
    if (q.includes('fiber')) {
      return `You have consumed ${d.consumed.fiber} grams of fiber out of ${d.targets.fiber} grams today.`;
    }
    return `You have consumed ${Math.round(d.consumed.calories)} of ${d.targets.calories} calories today. Try asking about your breakfast, lunch, dinner recommendation, calories consumed, or protein remaining.`;
  }

  function speakText(text) {
    voiceReply.textContent = text;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.0;
      utter.lang = 'en-IN';
      window.speechSynthesis.speak(utter);
    }
  }

  // Clickable sample prompt chips (also work when browser lacks Web Speech API)
  document.querySelectorAll('.voice-prompt-chip[data-q]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const answer = answerVoiceQuery(chip.dataset.q);
      voiceStatus.textContent = 'Answered';
      voiceStatus.className = 'badge badge-sage';
      speakText(answer);
    });
  });

  micBtn.addEventListener('click', () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      voiceStatus.textContent = 'Not Supported';
      voiceStatus.className = 'badge badge-orange';
      voiceReply.textContent = 'Voice recognition is not supported in this browser (try Chrome or Edge). You can still click the quick question buttons above!';
      return;
    }

    if (state.isListening && state.recognition) {
      state.recognition.stop();
      return;
    }

    const recognition = new SpeechRec();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    state.recognition = recognition;

    recognition.onstart = () => {
      state.isListening = true;
      micBtn.classList.add('listening');
      voiceStatus.textContent = 'Listening...';
      voiceStatus.className = 'badge badge-orange';
      voiceReply.textContent = 'Listening for your question...';
    };

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      const answer = answerVoiceQuery(transcript);
      voiceStatus.textContent = `Heard: "${transcript}"`;
      voiceStatus.className = 'badge badge-sage';
      speakText(answer);
    };

    recognition.onerror = (event) => {
      voiceStatus.textContent = 'Mic error';
      voiceStatus.className = 'badge badge-danger';
      voiceReply.textContent = event.error === 'not-allowed'
        ? 'Microphone access was blocked. Please allow microphone permissions and click again.'
        : 'Could not hear clearly. Click the mic and try again, or tap a quick question below.';
    };

    recognition.onend = () => {
      state.isListening = false;
      micBtn.classList.remove('listening');
    };

    recognition.start();
  });

  // ---------------- Meal Plate AI Nutrition Counter ----------------
  const plateFileInput = document.getElementById('plate-file-input');
  const plateCameraInput = document.getElementById('plate-camera-input');
  const plateDropzone = document.getElementById('plate-dropzone');
  const platePreviewWrap = document.getElementById('plate-preview');
  const platePreviewImg = document.getElementById('plate-preview-img');
  const removePlatePreviewBtn = document.getElementById('remove-plate-preview-btn');
  const analyzePlateBtn = document.getElementById('analyze-plate-btn');
  const plateLoading = document.getElementById('plate-loading');
  const plateNotice = document.getElementById('plate-notice');
  const plateResultsBox = document.getElementById('plate-results-box');
  const openCameraBtn = document.getElementById('open-plate-camera-btn');

  let selectedPlateFile = null;
  let lastPlateAnalysis = null;
  let activeCameraStream = null;

  function syncPlateAiBadge() {
    const badge = document.getElementById('plate-ai-badge');
    if (!badge || !state.homeData) return;
    if (state.homeData.ai_configured) {
      badge.className = 'badge badge-green';
      badge.textContent = 'Gemini Vision Ready';
    } else {
      badge.className = 'badge badge-orange';
      badge.textContent = 'API Key Required';
    }
  }

  // Keep badge synced whenever dashboard renders
  const originalRenderAll = renderAll;
  renderAll = function wrappedRenderAll() {
    originalRenderAll();
    syncPlateAiBadge();
  };
  if (state.homeData) syncPlateAiBadge();

  plateDropzone.addEventListener('click', () => plateFileInput.click());
  plateDropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      plateFileInput.click();
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    plateDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      plateDropzone.classList.add('dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    plateDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      plateDropzone.classList.remove('dragover');
    });
  });

  plateDropzone.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) handleSelectedPlateFile(file);
  });

  plateFileInput.addEventListener('change', () => {
    const file = plateFileInput.files?.[0];
    if (file) handleSelectedPlateFile(file);
  });

  plateCameraInput.addEventListener('change', () => {
    const file = plateCameraInput.files?.[0];
    if (file) handleSelectedPlateFile(file);
  });

  function handleSelectedPlateFile(file) {
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      NutriChef.toast('Please upload a JPG, JPEG, PNG, or WEBP photo of your meal plate.', 'error');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      NutriChef.toast('Image exceeds the 8 MB maximum size.', 'error');
      return;
    }
    selectedPlateFile = file;
    plateNotice.innerHTML = '';
    const reader = new FileReader();
    reader.onload = (e) => {
      platePreviewImg.src = e.target.result;
      platePreviewWrap.classList.remove('hidden');
      analyzePlateBtn.disabled = false;
    };
    reader.readAsDataURL(file);
  }

  removePlatePreviewBtn.addEventListener('click', () => {
    selectedPlateFile = null;
    lastPlateAnalysis = null;
    plateFileInput.value = '';
    plateCameraInput.value = '';
    platePreviewImg.src = '';
    platePreviewWrap.classList.add('hidden');
    analyzePlateBtn.disabled = true;
    plateNotice.innerHTML = '';
  });

  // Live Camera Modal (falls back cleanly to mobile camera input if getUserMedia unavailable)
  const cameraModal = document.getElementById('camera-modal');
  const cameraVideo = document.getElementById('camera-video');
  const cameraCanvas = document.getElementById('camera-canvas');

  function stopCamera() {
    if (activeCameraStream) {
      activeCameraStream.getTracks().forEach((t) => t.stop());
      activeCameraStream = null;
    }
    cameraVideo.srcObject = null;
    cameraModal.classList.add('hidden');
  }

  openCameraBtn.addEventListener('click', async () => {
    const isTouchMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isTouchMobile || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      plateCameraInput.click();
      return;
    }

    try {
      activeCameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false
      });
      cameraVideo.srcObject = activeCameraStream;
      cameraModal.classList.remove('hidden');
    } catch {
      NutriChef.toast('Camera permission unavailable — opening photo selector instead.', 'warning');
      plateCameraInput.click();
    }
  });

  document.getElementById('close-camera-modal').addEventListener('click', stopCamera);
  document.getElementById('cancel-camera-btn').addEventListener('click', stopCamera);
  cameraModal.addEventListener('click', (e) => {
    if (e.target === cameraModal) stopCamera();
  });

  document.getElementById('capture-photo-btn').addEventListener('click', () => {
    if (!cameraVideo.videoWidth || !cameraVideo.videoHeight) {
      NutriChef.toast('Camera is still warming up. Please try again in a second.', 'warning');
      return;
    }
    cameraCanvas.width = cameraVideo.videoWidth;
    cameraCanvas.height = cameraVideo.videoHeight;
    const ctx = cameraCanvas.getContext('2d');
    ctx.drawImage(cameraVideo, 0, 0, cameraCanvas.width, cameraCanvas.height);

    cameraCanvas.toBlob((blob) => {
      if (!blob) return;
      const capturedFile = new File([blob], `meal-plate-${Date.now()}.jpg`, { type: 'image/jpeg' });
      handleSelectedPlateFile(capturedFile);
      stopCamera();
      NutriChef.toast('Photo captured! Click "Analyze Meal Nutrition" to count macros.');
    }, 'image/jpeg', 0.9);
  });

  analyzePlateBtn.addEventListener('click', async () => {
    if (!selectedPlateFile) return;
    analyzePlateBtn.disabled = true;
    plateLoading.classList.remove('hidden');
    plateNotice.innerHTML = '';

    try {
      const formData = new FormData();
      formData.append('image', selectedPlateFile);

      const res = await NutriChef.apiFetch('/api/meals/analyze-plate', {
        method: 'POST',
        body: formData
      });

      if (!res.configured) {
        plateNotice.innerHTML = `<div class="alert alert-warning">${NutriChef.escapeHtml(res.message)}</div>`;
        NutriChef.toast(res.message, 'warning');
        return;
      }

      if (!res.is_food || !res.totals) {
        plateNotice.innerHTML = `<div class="alert alert-info">${NutriChef.escapeHtml(res.message || 'No meal detected on this plate.')}</div>`;
        plateResultsBox.innerHTML = `
          <div class="empty-state" style="padding:1.8rem 1rem;">
            <p style="font-size:2rem; margin-bottom:0.4rem;">🔍</p>
            <h3>No meal detected</h3>
            <p>${NutriChef.escapeHtml(res.health_note || 'Try uploading a well-lit photo showing the full plate clearly.')}</p>
          </div>
        `;
        return;
      }

      lastPlateAnalysis = res;
      renderPlateResults(res);
      NutriChef.toast(res.message);
    } catch (err) {
      plateNotice.innerHTML = `<div class="alert alert-error">${NutriChef.escapeHtml(err.message)}</div>`;
      NutriChef.toast(err.message, 'error');
    } finally {
      plateLoading.classList.add('hidden');
      analyzePlateBtn.disabled = !selectedPlateFile;
    }
  });

  function renderPlateResults(res) {
    const t = res.totals || {};
    const m = res.micronutrients || {};
    const defaultSlot = state.homeData?.mealPeriod?.period || 'lunch';
    const confLabel = (res.confidence || 'medium').toUpperCase();
    const confCls = res.confidence === 'high' ? 'badge-green' : res.confidence === 'low' ? 'badge-orange' : 'badge-sage';

    const itemsHtml = (res.items || []).map((it) => `
      <div class="plate-item-row">
        <div>
          <strong>${NutriChef.escapeHtml(it.name)}</strong>
          <div style="font-size:0.78rem; color:var(--text-light);">${NutriChef.escapeHtml(it.estimated_portion)}</div>
        </div>
        <div class="plate-item-macros">
          ${Math.round(it.calories)} kcal • P: ${it.protein}g • C: ${it.carbohydrates}g • F: ${it.fat}g • Fib: ${it.fiber}g
        </div>
      </div>
    `).join('');

    plateResultsBox.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.5rem;">
        <div>
          <span class="badge badge-sage">AI Estimate</span>
          <h3 style="font-size:1.35rem; margin-top:0.3rem;">${NutriChef.escapeHtml(res.meal_name)}</h3>
        </div>
        <span class="badge ${confCls}">${confLabel} confidence</span>
      </div>

      <div class="recipe-macro-row" style="margin-top:0.85rem;">
        <div class="macro-pill"><strong>${Math.round(t.calories)}</strong><span>kcal</span></div>
        <div class="macro-pill"><strong>${t.protein}g</strong><span>Protein</span></div>
        <div class="macro-pill"><strong>${t.carbohydrates}g</strong><span>Carbs</span></div>
        <div class="macro-pill"><strong>${t.fat}g</strong><span>Fat</span></div>
        <div class="macro-pill"><strong>${t.fiber}g</strong><span>Fiber</span></div>
      </div>

      <h4 style="font-size:0.9rem; color:var(--green-dark); margin:0.9rem 0 0.25rem;">Other Essential Intake Estimates</h4>
      <div class="micro-grid">
        <div class="micro-tile"><strong>${m.iron_mg ?? 0} mg</strong><span>Iron</span></div>
        <div class="micro-tile"><strong>${m.calcium_mg ?? 0} mg</strong><span>Calcium</span></div>
        <div class="micro-tile"><strong>${m.vitamin_c_mg ?? 0} mg</strong><span>Vitamin C</span></div>
        <div class="micro-tile"><strong>${m.potassium_mg ?? 0} mg</strong><span>Potassium</span></div>
        <div class="micro-tile"><strong>${m.sodium_mg ?? 0} mg</strong><span>Sodium</span></div>
        <div class="micro-tile"><strong>${m.sugar_g ?? 0} g</strong><span>Sugar</span></div>
      </div>

      <h4 style="font-size:0.9rem; color:var(--green-dark); margin:0.9rem 0 0.3rem;">Detected Items on Plate</h4>
      <div class="plate-items-list">${itemsHtml}</div>

      ${res.health_note ? `<div class="alert alert-success" style="font-size:0.86rem; margin-bottom:0.8rem;"><span><strong>Nutrition Note:</strong> ${NutriChef.escapeHtml(res.health_note)}</span></div>` : ''}

      <p class="form-hint" style="margin-bottom:0.4rem;">Visual estimates are approximate based on visible portions. Log to update today's dashboard progress bars:</p>

      <div class="plate-log-bar">
        <select class="input" id="plate-meal-slot" style="width:auto; min-width:140px;">
          <option value="breakfast" ${defaultSlot === 'breakfast' ? 'selected' : ''}>Breakfast</option>
          <option value="lunch" ${defaultSlot === 'lunch' ? 'selected' : ''}>Lunch</option>
          <option value="dinner" ${defaultSlot === 'dinner' ? 'selected' : ''}>Dinner</option>
          <option value="snack">Snack</option>
        </select>
        <button type="button" class="btn btn-primary" id="log-plate-meal-btn">Log This Meal to Dashboard</button>
      </div>
    `;

    document.getElementById('log-plate-meal-btn').addEventListener('click', async () => {
      if (!lastPlateAnalysis || !lastPlateAnalysis.totals) return;
      const btn = document.getElementById('log-plate-meal-btn');
      const slot = document.getElementById('plate-meal-slot').value;
      btn.disabled = true;
      btn.textContent = 'Logging...';

      try {
        const logRes = await NutriChef.apiFetch('/api/meals', {
          method: 'POST',
          body: JSON.stringify({
            date: state.homeData.date,
            meal_type: slot,
            description: `${lastPlateAnalysis.meal_name} (AI Plate Scan)`,
            calories: lastPlateAnalysis.totals.calories,
            protein: lastPlateAnalysis.totals.protein,
            carbohydrates: lastPlateAnalysis.totals.carbohydrates,
            fat: lastPlateAnalysis.totals.fat,
            fiber: lastPlateAnalysis.totals.fiber,
            replace_existing: true
          })
        });
        NutriChef.toast(`${logRes.message} Daily nutrition dashboard updated!`);
        await loadHome();
      } catch (err) {
        NutriChef.toast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Log This Meal to Dashboard';
      }
    });
  }
});
