/**
 * NutriChef Shared API & UI Helper Module
 */
const NutriChef = {
  TOKEN_KEY: 'nutrichef_token',
  USER_KEY: 'nutrichef_user',

  getToken() {
    return localStorage.getItem(this.TOKEN_KEY) || '';
  },

  setSession(token, user) {
    if (token) localStorage.setItem(this.TOKEN_KEY, token);
    if (user) localStorage.setItem(this.USER_KEY, JSON.stringify(user));
  },

  clearSession() {
    localStorage.removeItem(this.TOKEN_KEY);
    localStorage.removeItem(this.USER_KEY);
  },

  getCachedUser() {
    try {
      return JSON.parse(localStorage.getItem(this.USER_KEY) || 'null');
    } catch {
      return null;
    }
  },

  requireAuth() {
    if (!this.getToken()) {
      window.location.href = '/login.html';
      return false;
    }
    return true;
  },

  logout() {
    this.clearSession();
    window.location.href = '/login.html';
  },

  async apiFetch(path, options = {}) {
    const token = this.getToken();
    const headers = { ...(options.headers || {}) };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(path, { ...options, headers });
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }

    if (res.status === 401 && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/signup')) {
      this.clearSession();
      window.location.href = '/login.html?expired=1';
      throw new Error(data.error || 'Session expired. Please log in again.');
    }

    if (!res.ok) {
      const err = new Error(data.error || data.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  },

  toast(message, type = 'success') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  },

  escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  getLocalDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  formatNiceDate(dateStr) {
    const d = dateStr ? new Date(`${dateStr}T12:00:00`) : new Date();
    return d.toLocaleDateString(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  },

  dietLabel(diet) {
    const map = {
      vegetarian: 'Vegetarian',
      vegan: 'Vegan',
      eggetarian: 'Eggetarian',
      'non-vegetarian': 'Non-Veg'
    };
    return map[diet] || diet || 'Balanced';
  },

  setupNavbarToggle() {
    const toggle = document.getElementById('nav-toggle');
    const navbar = document.querySelector('.navbar');
    if (toggle && navbar) {
      toggle.addEventListener('click', () => {
        navbar.classList.toggle('open');
      });
    }
  },

  openRecipeModal(recipe, options = {}) {
    const existing = document.getElementById('recipe-modal-backdrop');
    if (existing) existing.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'recipe-modal-backdrop';
    backdrop.className = 'modal-backdrop';

    const ingredientsHtml = (recipe.ingredients || [])
      .map((ing) => `<span class="chip">${this.escapeHtml(ing)}</span>`)
      .join('');

    const stepsHtml = (recipe.instructions || [])
      .map((step) => `<li>${this.escapeHtml(step)}</li>`)
      .join('');

    const isSaved = Boolean(options.isSaved);
    const showSaveBtn = options.showSave !== false;

    backdrop.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true" aria-label="${this.escapeHtml(recipe.name)}">
        <button type="button" class="modal-close" aria-label="Close modal">&times;</button>
        <div style="display:flex; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.75rem;">
          <span class="badge badge-sage">${this.escapeHtml((recipe.meal_category || '').toUpperCase())}</span>
          <span class="badge badge-orange">${this.escapeHtml(this.dietLabel(recipe.dietary_category))}</span>
          <span class="badge badge-neutral">⏱ ${Number(recipe.prep_time_minutes || 20)} mins</span>
        </div>
        <h2 style="font-size:1.85rem; margin-bottom:0.4rem;">${this.escapeHtml(recipe.name)}</h2>
        <p style="color:var(--text-muted); margin-bottom:1.1rem;">${this.escapeHtml(recipe.description || '')}</p>

        <div class="recipe-macro-row">
          <div class="macro-pill"><strong>${Math.round(recipe.calories)}</strong><span>kcal</span></div>
          <div class="macro-pill"><strong>${recipe.protein}g</strong><span>Protein</span></div>
          <div class="macro-pill"><strong>${recipe.carbohydrates}g</strong><span>Carbs</span></div>
          <div class="macro-pill"><strong>${recipe.fat}g</strong><span>Fat</span></div>
          <div class="macro-pill"><strong>${recipe.fiber}g</strong><span>Fiber</span></div>
        </div>

        <h3 style="font-size:1.15rem; margin:1.2rem 0 0.45rem;">Ingredients</h3>
        <div class="chips-wrap">${ingredientsHtml}</div>

        <h3 style="font-size:1.15rem; margin:1.2rem 0 0.55rem;">Cooking Instructions</h3>
        <ol class="recipe-steps">${stepsHtml}</ol>

        <div style="display:flex; flex-wrap:wrap; gap:0.7rem; margin-top:1.5rem; padding-top:1.1rem; border-top:1px solid var(--border-soft);">
          ${showSaveBtn ? `<button type="button" class="btn ${isSaved ? 'btn-soft' : 'btn-primary'}" id="modal-save-btn">${isSaved ? 'Saved in Collection' : 'Save Recipe'}</button>` : ''}
          <button type="button" class="btn btn-outline" id="modal-close-btn">Close</button>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const closeModal = () => backdrop.remove();
    backdrop.querySelector('.modal-close').addEventListener('click', closeModal);
    backdrop.querySelector('#modal-close-btn').addEventListener('click', closeModal);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });

    const saveBtn = backdrop.querySelector('#modal-save-btn');
    if (saveBtn && typeof options.onSave === 'function') {
      saveBtn.addEventListener('click', async () => {
        await options.onSave(recipe, saveBtn);
      });
    }
  }
};

document.addEventListener('DOMContentLoaded', () => {
  NutriChef.setupNavbarToggle();
});
