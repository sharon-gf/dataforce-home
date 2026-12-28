/**
 * Permission Guard Utility
 * Usage: checkModuleAccess('dashboard', initDashboard);
 */

function getDataforceUser() {
  try {
    const saved = window.DataforceAuth
      ? DataforceAuth.getItem('df_user')
      : (localStorage.getItem('df_user') || sessionStorage.getItem('df_user'));
    return saved ? JSON.parse(saved) : null;
  } catch (e) {
    return null;
  }
}

function showNoAccess(message) {
  document.body.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f6f9;font-family:Inter,Arial,sans-serif;color:#0d1f3c;padding:24px;">
      <div style="max-width:420px;width:100%;background:#fff;border:1px solid #dde0e8;border-radius:8px;padding:28px;text-align:center;box-shadow:0 18px 60px rgba(15,23,42,.08);">
        <h1 style="margin:0 0 10px;font-size:22px;font-weight:700;">No access</h1>
        <p style="margin:0 0 22px;color:#64748b;font-size:14px;line-height:1.5;">${message || 'Your account is not allowed to open this module.'}</p>
        <a href="https://dataforce.gsaforce.com/" style="display:inline-block;background:#1a56db;color:#fff;text-decoration:none;border-radius:6px;padding:10px 16px;font-size:13px;font-weight:700;">Back to home</a>
      </div>
    </div>
  `;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 60000) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, controller ? {...options, signal: controller.signal} : options);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

// Reads (GET) to the Dataforce API that fail for a moment are tried again before the page
// shows an error. Anything that saves, sends or deletes (POST, PUT, DELETE) is never repeated.
(function () {
  const HOST = 'dataforce-api-test-911713216717.us-east1.run.app';
  const WAITS = [1500, 4000];
  const send = window.fetch.bind(window);
  window.fetch = async function (input, options) {
    const url = String(input?.url || input);
    const method = String(options?.method || input?.method || 'GET').toUpperCase();
    if (method !== 'GET' || !url.includes(HOST) || /refresh|warmup/.test(url)) return send(input, options);
    for (let i = 0; ; i++) {
      const last = i === WAITS.length;
      try {
        const r = await send(input, options);
        if (last || ![500, 502, 503, 504].includes(r.status)) return r;
      } catch (e) {
        if (last || e?.name !== 'TypeError' || options?.signal?.aborted) throw e;
      }
      await new Promise(resolve => setTimeout(resolve, WAITS[i]));
    }
  };
})();

async function fetchUserModules(url) {
  for (let i = 0; ; i++) {
    try {
      const resp = await fetchWithTimeout(url, {}, 30000);
      if (resp.ok || resp.status < 500 || i === 2) return resp;
    } catch (e) {
      if (i === 2) throw e;
    }
    await new Promise(resolve => setTimeout(resolve, 2000 * (i + 1)));
  }
}

async function checkModuleAccess(moduleName, initFunction) {
  const user = getDataforceUser();
  const email = user && user.email ? user.email : '';

  if (!email) {
    window.location.href = 'https://dataforce.gsaforce.com/';
    return;
  }

  try {
    const base = typeof API_BASE !== 'undefined' ? API_BASE : (typeof API !== 'undefined' ? API : '');
    if (!base) throw new Error('API base not configured');

    const resp = await fetchUserModules(`${base}/api/user_modules?email=${encodeURIComponent(email)}`);
    if (!resp.ok) throw new Error('Permission check failed');

    const data = await resp.json();
    if (window.DataforceAuth) {
      DataforceAuth.setItem('df_permissions', JSON.stringify(data));
    } else {
      sessionStorage.setItem('df_permissions', JSON.stringify(data));
    }
    const modules = (data.modules || []).map(m => String(m).toLowerCase().replace(/-/g, '_'));
    const normalized = String(moduleName).toLowerCase().replace(/-/g, '_');

    if (!modules.includes(normalized)) {
      showNoAccess('Your account is signed in, but this module has not been assigned to you.');
      return;
    }

    if (typeof initFunction === 'function') {
      initFunction();
    }
  } catch (e) {
    console.error(`Error checking access to ${moduleName}:`, e);
    showNoAccess('We could not verify your access. Please try again or contact an administrator.');
  }
}
