// Vendor dashboard: overview, inventory, sales (refunds + CSV), exit check, team.
const user = requireRole('vendor');
const $ = (id) => document.getElementById(id);
let products = [];
let lowStock = []; // from the overview stats
let currentTab = 'overview';

// Start-up runs at the END of this file (see init() at the bottom), after every variable exists.
function init() {
  document.querySelectorAll('[data-username]').forEach((el) => (el.textContent = user.name));
  api('/config').then((c) => document.querySelectorAll('.store-name').forEach((el) => (el.textContent = c.storeName))).catch(() => {});
  showTab((location.hash || '#overview').slice(1));
  // "Real-time" sync: refresh the visible tab every 10 seconds
  setInterval(() => { if (!document.hidden && $('modalBg').classList.contains('hidden')) refreshTab(true); }, 10000);
}

// =========================================================
// TABS
// =========================================================
function showTab(tab) {
  if (!document.querySelector(`[data-view="${tab}"]`)) tab = 'overview';
  currentTab = tab;
  document.querySelectorAll('[data-view]').forEach((v) => v.classList.toggle('hidden', v.dataset.view !== tab));
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  history.replaceState(null, '', '#' + tab);
  if (tab !== 'exit') stopExitCamera();
  refreshTab();
}
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

function refreshTab(silent) {
  if (currentTab === 'overview') { loadStats(silent); loadActivity(silent); }
  if (currentTab === 'inventory') loadProducts(silent);
  if (currentTab === 'sales') loadSales(silent);
  if (currentTab === 'team' && !silent) loadStaff();
}

// =========================================================
// OVERVIEW
// =========================================================
async function loadStats(silent) {
  try {
    const { stats } = await api('/transactions/stats');
    $('sRevenue').textContent = money(stats.revenue);
    $('sTax').textContent = `${money(stats.taxCollected)} GST collected`;
    $('sToday').textContent = money(stats.todayRevenue);
    $('sTodayOrders').textContent = `${stats.todayOrders} order(s) today`;
    $('sOrders').textContent = stats.orders;
    $('sAvg').textContent = `Avg ${money(stats.averageOrder)} · ${stats.refunds} refunded`;
    $('sStock').textContent = money(stats.stockValue);
    $('sLow').textContent = `${stats.productCount} products · ${stats.lowStock.length} low`;
    $('sIssues').textContent = `${stats.failedPayments} failed or expired payment(s) overall. Hover over a bar for details.`;

    const max = Math.max(...stats.daily.map((d) => d.total), 1);
    $('chart').innerHTML = stats.daily.map((d) => {
      const day = new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short' });
      return `<div class="bar-col"><div class="bar" style="height:${Math.max((d.total / max) * 100, 2)}%" data-v="${money(d.total)} · ${d.orders} order(s)"></div><small>${day}</small></div>`;
    }).join('');

    lowStock = stats.lowStock;
    $('lowList').innerHTML = stats.lowStock.length
      ? stats.lowStock.map((p) => `<div class="list-item"><span class="row" style="gap:8px;flex:1">${thumb(p, 28)} ${escapeHtml(p.name)}</span><span class="badge ${p.stock === 0 ? 'bad' : 'warn'}">${p.stock === 0 ? 'Out of stock' : p.stock + ' left'}</span><button class="btn small" onclick="restockPrompt('${p._id}')">+ Stock</button></div>`).join('')
      : '<p class="muted">All products are well stocked. 🎉</p>';

    $('topList').innerHTML = stats.topProducts.length
      ? stats.topProducts.map((p, i) => `<div class="list-item"><span>${i + 1}. ${escapeHtml(p.name)}</span><span class="muted">${p.quantity} sold · ${money(p.revenue)}</span></div>`).join('')
      : '<p class="muted">No sales yet.</p>';
  } catch (err) { if (!silent) toast(err.message, 'bad'); }
}

const REASONS = { created: 'Added', restock: 'Restock', adjust: 'Edited', sale: 'Sale (reserved)', release: 'Released', refund: 'Refund', deleted: 'Deleted' };
function logRows(logs, showProduct = true) {
  return logs.length
    ? logs.map((l) => `
      <tr>
        <td class="mono">${when(l.createdAt)}</td>
        ${showProduct ? `<td>${escapeHtml(l.productName)}</td>` : ''}
        <td><b class="${l.change >= 0 ? 'ok-text' : 'bad-text'}">${l.change >= 0 ? '+' : ''}${l.change}</b></td>
        <td>${l.stockAfter ?? ''}</td>
        <td>${REASONS[l.reason] || l.reason}${l.note ? ` <span class="muted small-text">(${escapeHtml(l.note)})</span>` : ''}</td>
        <td>${escapeHtml(l.user ? l.user.name : '')}</td>
      </tr>`).join('')
    : `<tr><td colspan="${showProduct ? 6 : 5}" class="empty">No activity yet.</td></tr>`;
}

async function loadActivity(silent) {
  try {
    const { logs } = await api('/products/logs');
    $('activityRows').innerHTML = logRows(logs.slice(0, 15));
  } catch (err) { if (!silent) toast(err.message, 'bad'); }
}

// =========================================================
// INVENTORY
// =========================================================
async function loadProducts(silent) {
  try {
    const params = new URLSearchParams();
    if ($('search').value.trim()) params.set('search', $('search').value.trim());
    if ($('invCategory').value) params.set('category', $('invCategory').value);
    const [data, cats] = await Promise.all([api('/products?' + params), api('/products/categories')]);
    products = data.products;
    const sel = $('invCategory');
    const current = sel.value;
    sel.innerHTML = '<option value="">All categories</option>' + cats.categories.map((c) => `<option ${c === current ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');
    renderProducts();
  } catch (err) { if (!silent) toast(err.message, 'bad'); }
}

function stockBadge(stock) {
  if (stock === 0) return '<span class="badge bad">0 · Out</span>';
  if (stock <= 5) return `<span class="badge warn">${stock} · Low</span>`;
  return `<span class="badge ok">${stock}</span>`;
}

function renderProducts() {
  $('productRows').innerHTML = products.length
    ? products.map((p) => `
      <tr>
        <td>${thumb(p, 40)}</td>
        <td><b>${escapeHtml(p.name)}</b></td>
        <td class="mono">${escapeHtml(p.barcode)}</td>
        <td>${escapeHtml(p.category)}</td>
        <td>${money(p.price)}</td>
        <td>${p.taxRate}%</td>
        <td>${stockBadge(p.stock)}</td>
        <td><div class="actions">
          <button class="btn small" onclick="restockPrompt('${p._id}')">+ Stock</button>
          <button class="btn small" onclick="openForm('${p._id}')">Edit</button>
          <button class="btn small" onclick="showLogs('${p._id}')" title="Stock history">History</button>
          <button class="btn small danger" onclick="confirmDelete('${p._id}')">Delete</button>
        </div></td>
      </tr>`).join('')
    : '<tr><td colspan="8" class="empty">No products found.</td></tr>';
}

let searchTimer;
$('search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(loadProducts, 250); });
$('invCategory').addEventListener('change', () => loadProducts());
$('addBtn').addEventListener('click', () => openForm());

// Resize a photo in the browser before upload (max 480px JPEG). This keeps uploads small and fast.
function resizeImage(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error('Choose a PNG, JPEG or WEBP image.'));
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 480 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('Could not read that image.'));
    img.src = URL.createObjectURL(file);
  });
}

// Add / edit form (the same form for both)
function openForm(id) {
  const p = products.find((x) => x._id === id) || { name: '', barcode: '', price: '', stock: '', taxRate: 5, category: 'General', emoji: '📦', image: '' };
  let newImage = null;     // data URL picked in this form
  let removeImage = false;

  openModal(`
    <h2>${id ? 'Edit product' : 'Add product'}</h2>
    <p class="sub muted">The server checks every field too.</p>
    <form id="productForm" novalidate>
      <div class="photo-row">
        <div id="photoPreview">${thumb(p, 72)}</div>
        <div>
          <label class="btn small">📷 ${p.image ? 'Change photo' : 'Add photo'}<input type="file" accept="image/png,image/jpeg,image/webp" id="photoInput" hidden /></label>
          ${p.image ? '<button type="button" class="btn small" id="removePhoto">Remove</button>' : ''}
          <div class="muted small-text" style="margin-top:6px">If there's no photo, the icon is shown.</div>
        </div>
      </div>
      <div class="row">
        <label class="field" style="flex:0 0 80px">Icon<input class="input" name="emoji" value="${escapeHtml(p.emoji)}" maxlength="4" /></label>
        <label class="field">Name<input class="input" name="name" value="${escapeHtml(p.name)}" required minlength="2" maxlength="120" /></label>
      </div>
      <label class="field">Barcode<input class="input mono-input" name="barcode" value="${escapeHtml(p.barcode)}" required pattern="[0-9A-Za-z\\-]{4,32}" placeholder="e.g. 8901234567904" /></label>
      <div class="row">
        <label class="field">Price before GST (₹)<input class="input" type="number" name="price" min="0" step="0.01" value="${p.price}" required /></label>
        <label class="field">GST
          <select class="input" name="taxRate">${[0, 5, 12, 18, 28].map((r) => `<option value="${r}" ${Number(p.taxRate) === r ? 'selected' : ''}>${r}%</option>`).join('')}</select>
        </label>
      </div>
      <div class="row">
        <label class="field">Stock<input class="input" type="number" name="stock" min="0" step="1" value="${p.stock}" required /></label>
        <label class="field">Category<input class="input" name="category" value="${escapeHtml(p.category)}" maxlength="40" list="catList" /></label>
      </div>
      <datalist id="catList">${[...new Set(products.map((x) => x.category))].map((c) => `<option value="${escapeHtml(c)}">`).join('')}</datalist>
      <div class="row"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" type="submit">${id ? 'Save changes' : 'Add product'}</button></div>
    </form>`);

  $('photoInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      newImage = await resizeImage(file);
      removeImage = false;
      $('photoPreview').innerHTML = `<img class="thumb" src="${newImage}" width="72" height="72" alt="" />`;
    } catch (err) { toast(err.message, 'bad'); }
  });
  if ($('removePhoto')) $('removePhoto').addEventListener('click', () => {
    removeImage = true;
    newImage = null;
    $('photoPreview').innerHTML = thumb({ emoji: p.emoji }, 72);
  });

  $('productForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.checkValidity()) { const bad = f.querySelector(':invalid'); toast(bad.validationMessage, 'warn'); return bad.focus(); }
    const body = Object.fromEntries(new FormData(f));
    body.price = Number(body.price);
    body.stock = Number(body.stock);
    body.taxRate = Number(body.taxRate);
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const saved = (await api(id ? '/products/' + id : '/products', { method: id ? 'PUT' : 'POST', body })).product;
      if (newImage) await api(`/products/${saved._id}/image`, { method: 'POST', body: { image: newImage } });
      else if (removeImage) await api(`/products/${saved._id}/image`, { method: 'DELETE' });
      toast(id ? 'Product updated.' : 'Product added.');
      closeModal();
      loadProducts();
    } catch (err) {
      toast(err.message, 'bad');
      btn.disabled = false;
    }
  });
}

// Restock: atomic +quantity on the server
function restockPrompt(id) {
  const p = products.find((x) => x._id === id) || lowStock.find((x) => x._id === id) || { name: 'Product' };
  openModal(`
    <h2>Restock</h2>
    <p class="sub muted">${escapeHtml(p.name)}${p.stock !== undefined ? ` · currently ${p.stock} in stock` : ''}</p>
    <form id="restockForm">
      <label class="field">Units received<input class="input" type="number" name="quantity" min="1" max="10000" step="1" value="10" required /></label>
      <div class="row"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" type="submit">Add stock</button></div>
    </form>`);
  $('restockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await api(`/products/${id}/restock`, { method: 'POST', body: { quantity: Number(e.target.quantity.value) } });
      toast(data.message);
      closeModal();
      refreshTab();
    } catch (err) { toast(err.message, 'bad'); }
  });
}

async function showLogs(id) {
  const p = products.find((x) => x._id === id);
  try {
    const { logs } = await api('/products/logs?product=' + id);
    openModal(`
      <h2>Stock history</h2>
      <p class="sub muted">${escapeHtml(p.name)} · now ${p.stock} in stock</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Time</th><th>Change</th><th>After</th><th>Reason</th><th>By</th></tr></thead>
        <tbody>${logRows(logs, false)}</tbody>
      </table></div>
      <button class="btn block mt" onclick="closeModal()">Close</button>`);
    $('modal').classList.add('wide');
    $('modalBg')._onClose = () => $('modal').classList.remove('wide');
  } catch (err) { toast(err.message, 'bad'); }
}

function confirmDelete(id) {
  const p = products.find((x) => x._id === id);
  openModal(`
    <h2>Delete product?</h2>
    <p class="muted">“${escapeHtml(p.name)}” will be removed from the store and from every shopper's cart. Past receipts are kept.</p>
    <div class="row mt"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn danger" onclick="deleteProduct('${id}')">Delete</button></div>`);
}

async function deleteProduct(id) {
  try {
    toast((await api('/products/' + id, { method: 'DELETE' })).message);
    closeModal();
    loadProducts();
  } catch (err) { toast(err.message, 'bad'); }
}

// =========================================================
// SALES
// =========================================================
let salesPage = 1;
let salesPages = 1;

function salesQuery() {
  const params = new URLSearchParams();
  for (const [k, v] of new FormData($('salesFilters'))) if (v) params.set(k, v);
  return params;
}

async function loadSales(silent) {
  try {
    const params = salesQuery();
    params.set('page', salesPage);
    params.set('limit', 15);
    const data = await api('/transactions?' + params);
    salesPages = data.pages;
    $('pageInfo').textContent = `Page ${data.page} of ${data.pages} · ${data.total} order(s)`;
    $('prevPage').disabled = data.page <= 1;
    $('nextPage').disabled = data.page >= data.pages;
    $('salesRows').innerHTML = data.transactions.length
      ? data.transactions.map((t) => `
        <tr>
          <td class="mono">${when(t.createdAt)}</td>
          <td class="mono">${escapeHtml(t.invoiceNo || '—')}</td>
          <td>${escapeHtml(t.user ? t.user.name : 'Deleted user')}<div class="muted small-text">${escapeHtml(t.user ? t.user.email : '')}</div></td>
          <td style="max-width:260px">${t.items.map((i) => `${escapeHtml(i.name)} × ${i.quantity}`).join(', ')}</td>
          <td><b>${money(t.total)}</b></td>
          <td>${t.paymentMethod.toUpperCase()}</td>
          <td>${statusBadge(t.status)}${t.exitVerifiedAt ? ' <span class="badge info" title="Verified at exit">Exit ✓</span>' : ''}
            ${t.failureReason && ['failed', 'expired'].includes(t.status) ? `<div class="muted small-text">${escapeHtml(t.failureReason)}</div>` : ''}</td>
          <td><div class="actions">
            ${t.invoiceNo ? `<a class="btn small" href="/receipt.html?id=${t._id}">Receipt</a>` : ''}
            ${t.status === 'paid' ? `<button class="btn small danger" onclick="refundPrompt('${t._id}','${escapeHtml(t.invoiceNo)}',${t.total})">Refund</button>` : ''}
          </div></td>
        </tr>`).join('')
      : '<tr><td colspan="8" class="empty">No orders match these filters.</td></tr>';
  } catch (err) { if (!silent) toast(err.message, 'bad'); }
}

$('salesFilters').addEventListener('submit', (e) => { e.preventDefault(); salesPage = 1; loadSales(); });
$('salesFilters').status.addEventListener('change', () => { salesPage = 1; loadSales(); });
$('prevPage').addEventListener('click', () => { if (salesPage > 1) { salesPage--; loadSales(); } });
$('nextPage').addEventListener('click', () => { if (salesPage < salesPages) { salesPage++; loadSales(); } });
$('exportBtn').addEventListener('click', async () => {
  try { await downloadFile('/transactions/export?' + salesQuery(), `sales-${new Date().toISOString().slice(0, 10)}.csv`); }
  catch (err) { toast(err.message, 'bad'); }
});

function refundPrompt(id, invoiceNo, total) {
  openModal(`
    <h2>Refund ${escapeHtml(invoiceNo)}?</h2>
    <p class="sub muted">${money(total)} will be marked as refunded and the items go back into stock.</p>
    <form id="refundForm">
      <label class="field">Reason<input class="input" name="reason" required minlength="3" maxlength="200" placeholder="e.g. Damaged item returned" /></label>
      <div class="row"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button class="btn danger" type="submit">Refund</button></div>
    </form>`);
  $('refundForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      toast((await api(`/transactions/${id}/refund`, { method: 'POST', body: { reason: e.target.reason.value } })).message);
      closeModal();
      loadSales();
    } catch (err) { toast(err.message, 'bad'); }
  });
}

// =========================================================
// EXIT CHECK (scan the receipt QR)
// =========================================================
let exitScanner = null;
let exitScanning = false;
let exitBusy = false;
let lastExitCode = '';
let lastExitTime = 0;

async function checkExit(code) {
  code = String(code || '').trim();
  if (!code) return toast('Scan or paste a receipt code.', 'warn');
  const now = Date.now();
  if (exitBusy || (code === lastExitCode && now - lastExitTime < 4000)) return; // debounce camera
  lastExitCode = code;
  lastExitTime = now;
  exitBusy = true;
  try {
    const data = await api('/transactions/exit-check', { method: 'POST', body: { code } });
    showExitResult('ok', '✓ Verified: customer may exit', data.order);
    if (navigator.vibrate) navigator.vibrate(80);
  } catch (err) {
    const o = err.data && err.data.order;
    const title = err.data && err.data.result === 'already_used' ? '✕ Receipt already used' : '✕ Not valid';
    showExitResult('bad', title, o, err.message);
    if (navigator.vibrate) navigator.vibrate([100, 60, 100]);
  } finally {
    exitBusy = false;
  }
}

function showExitResult(kind, title, o, message = '') {
  $('exitResult').innerHTML = `
    <div class="exit-card ${kind}">
      <div class="exit-title">${title}</div>
      ${message ? `<p>${escapeHtml(message)}</p>` : ''}
      ${o ? `
        <div class="receipt">
          <div class="line"><span>Invoice</span><b class="mono">${escapeHtml(o.invoiceNo || '—')}</b></div>
          <div class="line"><span>Customer</span><b>${escapeHtml(o.user ? o.user.name : '')}</b></div>
          <div class="line"><span>Paid</span><b>${money(o.total)} · ${when(o.paidAt || o.createdAt)}</b></div>
          ${o.exitVerifiedAt ? `<div class="line"><span>Exit scan</span><b>${when(o.exitVerifiedAt)}</b></div>` : ''}
          <div class="exit-items">${o.items.map((i) => `<div class="line"><span>${escapeHtml(i.name)}</span><b>× ${i.quantity}</b></div>`).join('')}</div>
        </div>` : ''}
      <div class="muted small-text">Checked at ${new Date().toLocaleTimeString('en-IN')}</div>
    </div>`;
}

$('exitForm').addEventListener('submit', (e) => { e.preventDefault(); lastExitCode = ''; checkExit($('exitCode').value); $('exitCode').value = ''; });

async function startExitCamera() {
  if (typeof Html5Qrcode === 'undefined') return toast('Scanner could not load. Paste the code instead.', 'warn');
  try {
    exitScanner = exitScanner || new Html5Qrcode('exitReader', { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false });
    await exitScanner.start({ facingMode: 'environment' }, { fps: 10, aspectRatio: 1.6 }, checkExit, () => {});
    exitScanning = true;
    $('exitPlaceholder').classList.add('hidden');
    $('exitFrame').classList.remove('hidden');
    $('exitCameraBtn').textContent = '⏹ Stop camera';
  } catch (err) {
    toast('Camera not available: ' + (err.message || err), 'warn');
  }
}
async function stopExitCamera() {
  if (exitScanner && exitScanning) { try { await exitScanner.stop(); } catch {} }
  exitScanning = false;
  $('exitPlaceholder').classList.remove('hidden');
  $('exitFrame').classList.add('hidden');
  $('exitCameraBtn').textContent = '📷 Start camera';
}
$('exitCameraBtn').addEventListener('click', () => (exitScanning ? stopExitCamera() : startExitCamera()));
document.addEventListener('visibilitychange', () => { if (document.hidden && exitScanning) stopExitCamera(); });

// =========================================================
// TEAM
// =========================================================
async function loadStaff() {
  try {
    const { staff } = await api('/auth/staff');
    $('staffList').innerHTML = staff.map((s) => `
      <div class="list-item">
        <span><b>${escapeHtml(s.name)}</b>${s.id === user.id ? ' <span class="badge info">You</span>' : ''}<div class="muted small-text">${escapeHtml(s.email)}</div></span>
        <span class="muted small-text">since ${new Date(s.createdAt).toLocaleDateString('en-IN')}</span>
      </div>`).join('');
  } catch (err) { toast(err.message, 'bad'); }
}

$('staffForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (!f.checkValidity()) { const bad = f.querySelector(':invalid'); toast(bad.validationMessage, 'warn'); return bad.focus(); }
  try {
    const { user: created } = await api('/auth/staff', { method: 'POST', body: Object.fromEntries(new FormData(f)) });
    toast(`Vendor account created for ${created.name}.`);
    f.reset();
    loadStaff();
  } catch (err) { toast(err.message, 'bad'); }
});

// =========================================================
// START
// =========================================================
if (user) init();
