/**
 * Saved Recipes & Recipe Explorer Page Controller
 */
document.addEventListener('DOMContentLoaded', () => {
  if (!NutriChef.requireAuth()) return;

  document.getElementById('logout-btn').addEventListener('click', () => NutriChef.logout());

  const state = {
    savedRecipes: [],
    savedIds: new Set(),
    exploreRecipes: []
  };

  const tabSaved = document.getElementById('tab-saved');
  const tabExplore = document.getElementById('tab-explore');
  const panelSaved = document.getElementById('panel-saved');
  const panelExplore = document.getElementById('panel-explore');

  tabSaved.addEventListener('click', () => {
    tabSaved.classList.add('active');
    tabExplore.classList.remove('active');
    panelSaved.classList.remove('hidden');
    panelExplore.classList.add('hidden');
    loadSavedRecipes();
  });

  tabExplore.addEventListener('click', () => {
    tabExplore.classList.add('active');
    tabSaved.classList.remove('active');
    panelExplore.classList.remove('hidden');
    panelSaved.classList.add('hidden');
    loadExploreRecipes();
  });

  // Load initial data
  loadSavedRecipes();
  loadRecipeCount();

  async function loadRecipeCount() {
    try {
      const data = await NutriChef.apiFetch('/api/recipes/count');
      document.getElementById('total-count-label').textContent = data.count;
    } catch {
      // ignore
    }
  }

  async function loadSavedRecipes() {
    const grid = document.getElementById('saved-recipes-grid');
    try {
      const data = await NutriChef.apiFetch('/api/saved-recipes');
      state.savedRecipes = data.saved_recipes || [];
      state.savedIds = new Set(state.savedRecipes.map((r) => r.id));
      document.getElementById('saved-count-label').textContent = state.savedRecipes.length;
      renderSavedGrid();
    } catch (err) {
      grid.innerHTML = `<div class="alert alert-error" style="grid-column:1/-1;">${NutriChef.escapeHtml(err.message)}</div>`;
    }
  }

  function renderSavedGrid() {
    const grid = document.getElementById('saved-recipes-grid');
    if (state.savedRecipes.length === 0) {
      grid.innerHTML = `
        <div class="card empty-state" style="grid-column:1/-1;">
          <p style="font-size:2.2rem; margin-bottom:0.4rem;">📖</p>
          <h3>No saved recipes yet</h3>
          <p style="margin-bottom:1.1rem;">Save recipes from your Dashboard recommendations or browse all 210+ dishes right here.</p>
          <button type="button" class="btn btn-primary" id="jump-explore-btn">Explore 210+ Recipes</button>
        </div>
      `;
      document.getElementById('jump-explore-btn').addEventListener('click', () => tabExplore.click());
      return;
    }

    grid.innerHTML = state.savedRecipes.map((r) => recipeCardHtml(r, true)).join('');
    bindCardEvents(grid, state.savedRecipes, true);
  }

  async function loadExploreRecipes() {
    const search = document.getElementById('explore-search').value.trim();
    const category = document.getElementById('explore-category').value;
    const diet = document.getElementById('explore-diet').value;
    const params = new URLSearchParams({ limit: '220' });
    if (search) params.set('search', search);
    if (category) params.set('category', category);
    if (diet) params.set('diet', diet);

    const grid = document.getElementById('explore-recipes-grid');
    try {
      const data = await NutriChef.apiFetch(`/api/recipes?${params.toString()}`);
      state.exploreRecipes = data.recipes || [];
      if (state.exploreRecipes.length === 0) {
        grid.innerHTML = `<div class="card empty-state" style="grid-column:1/-1;"><h3>No matching recipes</h3><p>Try clearing a filter or searching another ingredient.</p></div>`;
        return;
      }
      grid.innerHTML = state.exploreRecipes.map((r) => recipeCardHtml(r, state.savedIds.has(r.id))).join('');
      bindCardEvents(grid, state.exploreRecipes, false);
    } catch (err) {
      grid.innerHTML = `<div class="alert alert-error" style="grid-column:1/-1;">${NutriChef.escapeHtml(err.message)}</div>`;
    }
  }

  let searchTimer;
  document.getElementById('explore-search').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadExploreRecipes, 250);
  });
  document.getElementById('explore-category').addEventListener('change', loadExploreRecipes);
  document.getElementById('explore-diet').addEventListener('change', loadExploreRecipes);

  function recipeCardHtml(r, isSaved) {
    return `
      <article class="card card-hover recipe-tile">
        <div>
          <div class="recipe-tile-header">
            <span class="badge badge-sage">${NutriChef.escapeHtml(r.meal_category.toUpperCase())}</span>
            <span class="badge badge-orange">${NutriChef.escapeHtml(NutriChef.dietLabel(r.dietary_category))}</span>
          </div>
          <h3 style="font-size:1.2rem; margin:0.65rem 0 0.3rem;">${NutriChef.escapeHtml(r.name)}</h3>
          <p style="font-size:0.89rem; color:var(--text-muted); margin-bottom:0.8rem;">${NutriChef.escapeHtml(r.description)}</p>
          <div class="plan-card-macros">
            <div><strong>${Math.round(r.calories)}</strong>kcal</div>
            <div><strong>${r.protein}g</strong>Pro</div>
            <div><strong>${r.carbohydrates}g</strong>Carb</div>
            <div><strong>${r.fiber}g</strong>Fiber</div>
          </div>
        </div>
        <div style="display:flex; gap:0.55rem; flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-sm view-btn" data-id="${r.id}">View Details</button>
          <button type="button" class="btn ${isSaved ? 'btn-danger-outline' : 'btn-primary'} btn-sm save-toggle-btn" data-id="${r.id}">
            ${isSaved ? 'Remove' : 'Save Recipe'}
          </button>
        </div>
      </article>
    `;
  }

  function bindCardEvents(grid, list, isSavedTab) {
    grid.querySelectorAll('.view-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = list.find((r) => r.id === Number(btn.dataset.id));
        if (!recipe) return;
        NutriChef.openRecipeModal(recipe, {
          isSaved: state.savedIds.has(recipe.id),
          onSave: async (r, modalBtn) => {
            await toggleSave(r.id);
            modalBtn.textContent = state.savedIds.has(r.id) ? 'Saved in Collection' : 'Save Recipe';
            modalBtn.className = state.savedIds.has(r.id) ? 'btn btn-soft' : 'btn btn-primary';
          }
        });
      });
    });

    grid.querySelectorAll('.save-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await toggleSave(Number(btn.dataset.id));
        if (isSavedTab) {
          await loadSavedRecipes();
        } else {
          const nowSaved = state.savedIds.has(Number(btn.dataset.id));
          btn.className = `btn ${nowSaved ? 'btn-danger-outline' : 'btn-primary'} btn-sm save-toggle-btn`;
          btn.textContent = nowSaved ? 'Remove' : 'Save Recipe';
        }
      });
    });
  }

  async function toggleSave(recipeId) {
    try {
      if (state.savedIds.has(recipeId)) {
        await NutriChef.apiFetch(`/api/saved-recipes/${recipeId}`, { method: 'DELETE' });
        state.savedIds.delete(recipeId);
        NutriChef.toast('Removed from saved recipes.');
      } else {
        await NutriChef.apiFetch('/api/saved-recipes', {
          method: 'POST',
          body: JSON.stringify({ recipe_id: recipeId })
        });
        state.savedIds.add(recipeId);
        NutriChef.toast('Recipe saved to your collection!');
      }
      document.getElementById('saved-count-label').textContent = state.savedIds.size;
    } catch (err) {
      NutriChef.toast(err.message, 'error');
    }
  }
});
