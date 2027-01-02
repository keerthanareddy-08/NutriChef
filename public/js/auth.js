/**
 * Authentication Page Controller (Login, Signup, Forgot/Reset Password)
 */
document.addEventListener('DOMContentLoaded', () => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  // If already logged in, redirect to Home
  if (NutriChef.getToken() && (document.getElementById('login-form') || document.getElementById('signup-form'))) {
    window.location.href = '/home.html';
    return;
  }

  function showAlert(id, message, type = 'error') {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = `<div class="alert alert-${type}">${message}</div>`;
  }

  // Show expired session notice if redirected
  const params = new URLSearchParams(window.location.search);
  if (params.get('expired') === '1' && document.getElementById('login-alert')) {
    showAlert('login-alert', 'Your session expired. Please log in again to continue.', 'warning');
  }

  // ---------------- LOGIN ----------------
  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const btn = document.getElementById('login-submit-btn');

      if (!emailRegex.test(email)) {
        showAlert('login-alert', 'Please enter a valid email address.');
        return;
      }
      if (!password) {
        showAlert('login-alert', 'Please enter your password.');
        return;
      }

      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Logging in...';

      try {
        const data = await NutriChef.apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password })
        });
        NutriChef.setSession(data.token, data.user);
        showAlert('login-alert', 'Login successful! Redirecting to your dashboard...', 'success');
        setTimeout(() => {
          window.location.href = '/home.html';
        }, 450);
      } catch (err) {
        showAlert('login-alert', NutriChef.escapeHtml(err.message));
        btn.disabled = false;
        btn.textContent = 'Log In';
      }
    });
  }

  // ---------------- FORGOT / RESET PASSWORD ----------------
  const loginView = document.getElementById('login-view');
  const forgotView = document.getElementById('forgot-view');
  const showForgotBtn = document.getElementById('show-forgot-btn');
  const backToLoginBtn = document.getElementById('back-to-login-btn');

  if (showForgotBtn && forgotView && loginView) {
    showForgotBtn.addEventListener('click', () => {
      loginView.classList.add('hidden');
      forgotView.classList.remove('hidden');
    });
  }

  if (backToLoginBtn && forgotView && loginView) {
    backToLoginBtn.addEventListener('click', () => {
      forgotView.classList.add('hidden');
      loginView.classList.remove('hidden');
    });
  }

  const forgotForm = document.getElementById('forgot-form');
  if (forgotForm) {
    forgotForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('forgot-email').value.trim();
      const btn = document.getElementById('forgot-submit-btn');
      if (!emailRegex.test(email)) {
        showAlert('forgot-alert', 'Please enter a valid registered email address.');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Generating...';
      try {
        const data = await NutriChef.apiFetch('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email })
        });

        let msg = NutriChef.escapeHtml(data.message);
        if (data.development_mode && data.reset_token) {
          msg += `<br/><div style="margin-top:0.55rem; padding:0.55rem; background:#fff; border-radius:8px; border:1px dashed var(--green-primary); font-family:monospace; word-break:break-all;">${NutriChef.escapeHtml(data.reset_token)}</div>`;
          document.getElementById('reset-token').value = data.reset_token;
        }
        showAlert('forgot-alert', msg, 'info');
        document.getElementById('reset-section').classList.remove('hidden');
      } catch (err) {
        showAlert('forgot-alert', NutriChef.escapeHtml(err.message));
      } finally {
        btn.disabled = false;
        btn.textContent = 'Generate Reset Token';
      }
    });
  }

  const resetForm = document.getElementById('reset-form');
  if (resetForm) {
    resetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const token = document.getElementById('reset-token').value.trim();
      const new_password = document.getElementById('reset-new-password').value;
      const confirm_password = document.getElementById('reset-confirm-password').value;
      const btn = document.getElementById('reset-submit-btn');

      if (!token) {
        showAlert('reset-alert', 'Please paste the reset token.');
        return;
      }
      if (new_password.length < 6) {
        showAlert('reset-alert', 'New password must be at least 6 characters long.');
        return;
      }
      if (new_password !== confirm_password) {
        showAlert('reset-alert', 'Passwords do not match.');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Resetting...';
      try {
        const data = await NutriChef.apiFetch('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token, new_password, confirm_password })
        });
        showAlert('reset-alert', `${NutriChef.escapeHtml(data.message)} Switching to login...`, 'success');
        resetForm.reset();
        setTimeout(() => {
          forgotView.classList.add('hidden');
          loginView.classList.remove('hidden');
          showAlert('login-alert', 'Password reset complete! Log in with your new password.', 'success');
        }, 1200);
      } catch (err) {
        showAlert('reset-alert', NutriChef.escapeHtml(err.message));
      } finally {
        btn.disabled = false;
        btn.textContent = 'Reset Password';
      }
    });
  }

  // ---------------- SIGN UP ----------------
  const signupForm = document.getElementById('signup-form');
  if (signupForm) {
    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        first_name: document.getElementById('first_name').value.trim(),
        last_name: document.getElementById('last_name').value.trim(),
        email: document.getElementById('email').value.trim(),
        password: document.getElementById('password').value,
        confirm_password: document.getElementById('confirm_password').value,
        date_of_birth: document.getElementById('date_of_birth').value,
        gender: document.getElementById('gender').value,
        height_cm: document.getElementById('height_cm').value,
        weight_kg: document.getElementById('weight_kg').value,
        dietary_preference: document.getElementById('dietary_preference').value
      };

      if (!payload.first_name || !payload.last_name) {
        showAlert('signup-alert', 'First name and last name are required.');
        return;
      }
      if (!emailRegex.test(payload.email)) {
        showAlert('signup-alert', 'Please enter a valid email address.');
        return;
      }
      if (payload.password.length < 6) {
        showAlert('signup-alert', 'Password must be at least 6 characters long.');
        return;
      }
      if (payload.password !== payload.confirm_password) {
        showAlert('signup-alert', 'Password and confirm password do not match.');
        return;
      }
      if (!payload.date_of_birth) {
        showAlert('signup-alert', 'Please select your date of birth.');
        return;
      }
      if (!payload.gender) {
        showAlert('signup-alert', 'Please select your gender.');
        return;
      }
      const h = Number(payload.height_cm);
      const w = Number(payload.weight_kg);
      if (Number.isNaN(h) || h < 50 || h > 260) {
        showAlert('signup-alert', 'Please enter a valid height between 50 cm and 260 cm.');
        return;
      }
      if (Number.isNaN(w) || w < 20 || w > 350) {
        showAlert('signup-alert', 'Please enter a valid weight between 20 kg and 350 kg.');
        return;
      }

      const btn = document.getElementById('signup-submit-btn');
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Creating Account...';

      try {
        const data = await NutriChef.apiFetch('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        NutriChef.setSession(data.token, data.user);
        showAlert('signup-alert', 'Account created! Redirecting to your NutriChef dashboard...', 'success');
        setTimeout(() => {
          window.location.href = '/home.html';
        }, 550);
      } catch (err) {
        showAlert('signup-alert', NutriChef.escapeHtml(err.message));
        btn.disabled = false;
        btn.textContent = 'Create NutriChef Account';
      }
    });
  }
});
