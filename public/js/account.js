/**
 * Account & Profile Page Controller
 */
document.addEventListener('DOMContentLoaded', () => {
  if (!NutriChef.requireAuth()) return;

  const logoutHandler = () => NutriChef.logout();
  document.getElementById('logout-btn').addEventListener('click', logoutHandler);
  document.getElementById('logout-btn-card').addEventListener('click', logoutHandler);

  function showAlert(id, message, type = 'success') {
    document.getElementById(id).innerHTML = `<div class="alert alert-${type}">${NutriChef.escapeHtml(message)}</div>`;
  }

  function renderUser(user) {
    document.getElementById('acc-first-name').value = user.first_name || '';
    document.getElementById('acc-last-name').value = user.last_name || '';
    document.getElementById('acc-email').value = user.email || '';
    document.getElementById('acc-dob').value = user.date_of_birth || '';
    document.getElementById('acc-gender').value = user.gender || '';
    document.getElementById('acc-height').value = user.height_cm ?? '';
    document.getElementById('acc-weight').value = user.weight_kg ?? '';
    document.getElementById('acc-diet').value = user.dietary_preference || 'any';

    const t = user.targets;
    if (t) {
      document.getElementById('t-calories').textContent = `${t.calories} kcal`;
      document.getElementById('t-protein').textContent = `${t.protein} g`;
      document.getElementById('t-fat').textContent = `${t.fat} g`;
      document.getElementById('t-carbs').textContent = `${t.carbohydrates} g`;
      document.getElementById('t-fiber').textContent = `${t.fiber} g`;
      document.getElementById('acc-bmr-note').textContent = `BMR: ${t.bmr} kcal/day × 1.45 (Age ${t.assumptions.age}, ${t.assumptions.weight_kg} kg, ${t.assumptions.height_cm} cm).`;
    }
  }

  async function loadAccount() {
    try {
      const data = await NutriChef.apiFetch('/api/account');
      renderUser(data.user);
      NutriChef.setSession(null, data.user);
    } catch (err) {
      showAlert('profile-alert', err.message, 'error');
    }
  }

  // Save profile updates
  document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('save-profile-btn');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
      const payload = {
        first_name: document.getElementById('acc-first-name').value.trim(),
        last_name: document.getElementById('acc-last-name').value.trim(),
        date_of_birth: document.getElementById('acc-dob').value,
        gender: document.getElementById('acc-gender').value,
        height_cm: document.getElementById('acc-height').value,
        weight_kg: document.getElementById('acc-weight').value,
        dietary_preference: document.getElementById('acc-diet').value
      };

      const data = await NutriChef.apiFetch('/api/account', {
        method: 'PUT',
        body: JSON.stringify(payload)
      });

      renderUser(data.user);
      NutriChef.setSession(null, data.user);
      showAlert('profile-alert', 'Profile saved and daily nutritional targets recalculated!', 'success');
      NutriChef.toast('Profile updated successfully.');
    } catch (err) {
      showAlert('profile-alert', err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Profile Changes';
    }
  });

  // Change password
  document.getElementById('password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const current_password = document.getElementById('current-password').value;
    const new_password = document.getElementById('new-password').value;
    const confirm_new_password = document.getElementById('confirm-new-password').value;

    if (new_password.length < 6) {
      showAlert('password-alert', 'New password must be at least 6 characters long.', 'error');
      return;
    }
    if (new_password !== confirm_new_password) {
      showAlert('password-alert', 'New password and confirmation do not match.', 'error');
      return;
    }

    const btn = document.getElementById('change-password-btn');
    btn.disabled = true;
    btn.textContent = 'Updating...';

    try {
      const data = await NutriChef.apiFetch('/api/account', {
        method: 'PUT',
        body: JSON.stringify({ current_password, new_password, confirm_new_password })
      });
      e.target.reset();
      showAlert('password-alert', data.message, 'success');
      NutriChef.toast('Password changed successfully.');
    } catch (err) {
      showAlert('password-alert', err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Update Password';
    }
  });

  loadAccount();
});
