// Shared helpers used by every page: API calls, login state, toasts, formatting.

// ---------- API (fetch + JSON) ----------
async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem('token');
  if (token) headers.Authorization = 'Bearer ' + token;

  let res;
  try {
    res = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw Object.assign(new Error('Cannot reach the server. Check your connection.'), { status: 0 });
  }

  const data = await res.json().catch(() => ({}));

  // Token expired / invalid -> back to login
  if (res.status === 401 && token && !path.startsWith('/auth/change-password')) {
    logout();
    throw Object.assign(new Error(data.message || 'Please log in again.'), { status: 401 });
  }
  if (!res.ok || data.success === false) {
    const err = new Error(data.message || 'Request failed.');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// Download a file from a protected API route (e.g. CSV export)
async function downloadFile(path, fileName) {
  const res = await fetch('/api' + path, { headers: { Authorization: 'Bearer ' + localStorage.getItem('token') } });
  if (!res.ok) throw new Error('Download failed.');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Auth state ----------
function saveLogin({ token, user }) {
  if (token) localStorage.setItem('token', token);
  if (user) localStorage.setItem('user', JSON.stringify(user));
}
function currentUser() {
  try { return JSON.parse(localStorage.getItem('user')); } catch { return null; }
}
function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  location.href = '/';
}
// Page guard: send the user to the right page for their role
function requireRole(role) {
  const user = currentUser();
  if (!user || !localStorage.getItem('token')) { location.href = '/'; return null; }
  if (role && user.role !== role) { location.href = user.role === 'vendor' ? '/vendor.html' : '/shopper.html'; return null; }
  return user;
}

// ---------- UI helpers ----------
function toast(message, type = 'ok') {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const icons = { ok: '✅', bad: '⛔', warn: '⚠️', info: 'ℹ️' };
  const el = document.createElement('div');
  el.className = `toast glass ${type}`;
  el.innerHTML = `<span>${icons[type] || 'ℹ️'}</span><span>${escapeHtml(message)}</span>`;
  box.appendChild(el);
  setTimeout(() => { el.classList.add('hide'); setTimeout(() => el.remove(), 300); }, 3600);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');

// Product picture: the uploaded photo if there is one, otherwise the emoji
function thumb(p, size = 48) {
  if (p && p.image) return `<img class="thumb" src="${escapeHtml(p.image)}" alt="" width="${size}" height="${size}" loading="lazy" />`;
  return `<span class="thumb emoji-thumb" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.55)}px">${escapeHtml((p && p.emoji) || '📦')}</span>`;
}

// Status badge used for orders
function statusBadge(status) {
  const map = { paid: ['ok', 'Paid'], failed: ['bad', 'Failed'], expired: ['warn', 'Expired'], refunded: ['info', 'Refunded'], pending: ['warn', 'Pending'] };
  const [cls, label] = map[status] || ['', status];
  return `<span class="badge ${cls}">${label}</span>`;
}

// Simple modal (each page has <div id="modalBg"><div id="modal"></div></div>)
function openModal(html, { onClose } = {}) {
  const bg = document.getElementById('modalBg');
  document.getElementById('modal').innerHTML = html;
  bg.classList.remove('hidden');
  bg._onClose = onClose;
  const first = bg.querySelector('input, select, button');
  if (first) setTimeout(() => first.focus(), 50);
}
function closeModal() {
  const bg = document.getElementById('modalBg');
  if (bg.classList.contains('hidden')) return;
  bg.classList.add('hidden');
  if (bg._onClose) { const fn = bg._onClose; bg._onClose = null; fn(); }
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('#modal .spinner')) closeModal(); });
document.addEventListener('click', (e) => {
  if (e.target.id === 'modalBg' && !document.querySelector('#modal .spinner')) closeModal();
});

// Profile + password modal (used by both shopper and vendor pages)
function openAccountModal() {
  const user = currentUser();
  openModal(`
    <h2>My account</h2>
    <p class="sub muted">${escapeHtml(user.email)} · ${user.role === 'vendor' ? 'Vendor' : 'Shopper'}</p>
    <form id="nameForm">
      <label class="field">Name<input class="input" name="name" value="${escapeHtml(user.name)}" required minlength="2" maxlength="80" /></label>
      <button class="btn block" type="submit">Save name</button>
    </form>
    <hr class="sep" />
    <form id="pwForm">
      <label class="field">Current password<input class="input" type="password" name="currentPassword" required autocomplete="current-password" /></label>
      <label class="field">New password<input class="input" type="password" name="newPassword" required minlength="8" autocomplete="new-password" placeholder="8+ characters, letters and numbers" /></label>
      <button class="btn primary block" type="submit">Change password</button>
    </form>`);

  document.getElementById('nameForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await api('/auth/me', { method: 'PATCH', body: { name: e.target.name.value } });
      saveLogin({ user: data.user });
      document.querySelectorAll('[data-username]').forEach((el) => (el.textContent = data.user.name));
      toast('Name updated.');
    } catch (err) { toast(err.message, 'bad'); }
  });
  document.getElementById('pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await api('/auth/change-password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      saveLogin(data);
      toast('Password changed. Other devices were logged out.');
      closeModal();
    } catch (err) { toast(err.message, 'bad'); }
  });
}

// Loads an external script once (used for Razorpay checkout)
function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = Object.assign(document.createElement('script'), { src, onload: resolve, onerror: () => reject(new Error('Could not load ' + src)) });
    document.head.appendChild(s);
  });
}

// ---------- PWA: register the service worker ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
