// Shopper page: camera scanning, cart, recommendations, checkout + payment, order history.
const user = requireRole('shopper');
const $ = (id) => document.getElementById(id);
let cart = { items: [], count: 0, subtotal: 0, tax: 0, total: 0 };
let config = { gateway: 'demo', storeName: 'Smart Store' };
let allProducts = [];

// Start-up runs at the END of this file (see init() at the bottom), after every variable exists.
function init() {
  document.querySelectorAll('[data-username]').forEach((el) => (el.textContent = user.name));
  api('/config').then((c) => {
    config = c;
    document.querySelectorAll('.store-name').forEach((el) => (el.textContent = c.storeName));
  }).catch(() => {});
  loadCart();
  loadShelf();
  loadHistory();
}

// =========================================================
// 1) CART
// =========================================================
async function loadCart() {
  try {
    renderCart((await api('/cart')).cart);
  } catch (err) { toast(err.message, 'bad'); }
}

function renderCart(newCart) {
  cart = newCart;
  $('cartCount').textContent = cart.count;
  $('sumItems').textContent = cart.count;
  $('sumSubtotal').textContent = money(cart.subtotal);
  $('sumTax').textContent = money(cart.tax);
  $('sumTotal').textContent = money(cart.total);
  $('checkoutBtn').disabled = cart.items.length === 0;
  $('checkoutBtn').textContent = cart.items.length ? `💳 Checkout · ${money(cart.total)}` : '💳 Checkout';

  $('cartList').innerHTML = cart.items.length
    ? cart.items.map((i) => `
      <div class="cart-item">
        ${thumb(i.product, 48)}
        <div>
          <div class="name">${escapeHtml(i.product.name)}</div>
          <div class="price">${money(i.product.price)} each · GST ${i.product.taxRate}%</div>
          ${i.inStock ? '' : `<div class="warn">Only ${i.product.stock} left. Please reduce the quantity.</div>`}
        </div>
        <div class="qty">
          <button onclick="changeQty('${i.product._id}', ${i.quantity - 1})" aria-label="Decrease">−</button>
          <span>${i.quantity}</span>
          <button onclick="changeQty('${i.product._id}', ${i.quantity + 1})" aria-label="Increase">+</button>
        </div>
        <div class="row" style="gap:4px">
          <span class="subtotal">${money(i.subtotal)}</span>
          <button class="remove" onclick="removeItem('${i.product._id}')" title="Remove" aria-label="Remove">✕</button>
        </div>
      </div>`).join('')
    : `<div class="empty"><div class="big">🛒</div>Your cart is empty.<br/>Scan a product to begin.</div>`;
  loadRecommendations();
}

async function changeQty(productId, quantity) {
  if (quantity < 1) return removeItem(productId);
  try {
    renderCart((await api('/cart/' + productId, { method: 'PATCH', body: { quantity } })).cart);
  } catch (err) { toast(err.message, 'warn'); }
}

async function removeItem(productId) {
  try {
    renderCart((await api('/cart/' + productId, { method: 'DELETE' })).cart);
    toast('Item removed.');
  } catch (err) { toast(err.message, 'bad'); }
}

$('clearBtn').addEventListener('click', async () => {
  if (!cart.items.length) return;
  try { renderCart((await api('/cart', { method: 'DELETE' })).cart); toast('Cart cleared.'); }
  catch (err) { toast(err.message, 'bad'); }
});

// Add a product by barcode. The backend checks it against the database.
async function addByBarcode(barcode, source = 'scan') {
  try {
    const data = await api('/cart/scan', { method: 'POST', body: { barcode, source } });
    renderCart(data.cart);
    showLastScan(data.product);
    toast(data.message);
    if (navigator.vibrate) navigator.vibrate(60); // haptic feedback on phones
    return true;
  } catch (err) {
    toast(err.message, err.status === 429 ? 'warn' : 'bad');
    if (navigator.vibrate && err.status !== 429) navigator.vibrate([80, 60, 80]);
    return false;
  }
}

// Show product details after scanning
function showLastScan(p) {
  $('lastScan').innerHTML = `
    <div class="last-scan">
      ${thumb(p, 56)}
      <div class="meta"><b>${escapeHtml(p.name)}</b><span>${escapeHtml(p.category)} · <span class="mono">${escapeHtml(p.barcode)}</span> · ${p.stock} in stock</span></div>
      <b>${money(p.price)}</b>
    </div>`;
}

$('manualForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('manualCode').value.trim();
  if (!code) return toast('Type a barcode first.', 'warn');
  if (await addByBarcode(code, 'manual')) $('manualCode').value = '';
});

// =========================================================
// 2) CAMERA BARCODE SCANNER (html5-qrcode) + DEBOUNCE
// =========================================================
let scanner = null;
let scanning = false;
let busy = false;              // ignore new scans while one is being sent
let lastCode = '';
let lastCodeTime = 0;
const DEBOUNCE_MS = 2500;      // the same barcode is ignored for 2.5 seconds

async function onBarcodeDetected(code) {
  const now = Date.now();
  if (busy) return;
  if (code === lastCode && now - lastCodeTime < DEBOUNCE_MS) return; // duplicate scan
  lastCode = code;
  lastCodeTime = now;
  busy = true;
  await addByBarcode(code, 'scan');
  busy = false;
}

async function startCamera() {
  if (typeof Html5Qrcode === 'undefined') return toast('Scanner could not load (are you offline?). Type the barcode instead.', 'warn');
  try {
    const F = Html5QrcodeSupportedFormats;
    scanner = scanner || new Html5Qrcode('reader', {
      formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39],
      experimentalFeatures: { useBarCodeDetectorIfSupported: true }, // faster native detector when available
      verbose: false
    });
    // facingMode "environment" = back camera on phones
    await scanner.start({ facingMode: 'environment' }, { fps: 12, aspectRatio: 1.6 }, onBarcodeDetected, () => {});
    scanning = true;
    $('scanPlaceholder').classList.add('hidden');
    $('scanFrame').classList.remove('hidden');
    $('cameraBtn').textContent = '⏹ Stop camera';
  } catch (err) {
    toast('Camera not available: ' + (err.message || err) + '. Type the barcode instead.', 'warn');
  }
}

async function stopCamera() {
  if (scanner && scanning) { try { await scanner.stop(); } catch {} }
  scanning = false;
  $('scanPlaceholder').classList.remove('hidden');
  $('scanFrame').classList.add('hidden');
  $('cameraBtn').textContent = '📷 Start camera';
}

$('cameraBtn').addEventListener('click', () => (scanning ? stopCamera() : startCamera()));
// Save battery: stop the camera when the tab is hidden
document.addEventListener('visibilitychange', () => { if (document.hidden && scanning) stopCamera(); });

// =========================================================
// 3) STORE SHELF + RECOMMENDATIONS
// =========================================================
async function loadShelf() {
  try {
    allProducts = (await api('/products')).products;
    const cats = [...new Set(allProducts.map((p) => p.category))].sort();
    const sel = $('categoryFilter');
    const current = sel.value;
    sel.innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option ${c === current ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');
    renderShelf();
  } catch (err) { toast(err.message, 'bad'); }
}

function renderShelf() {
  const cat = $('categoryFilter').value;
  const list = allProducts.filter((p) => !cat || p.category === cat);
  $('shelf').innerHTML = list.map((p) => `
    <button class="tile ${p.stock < 1 ? 'out' : ''}" ${p.stock < 1 ? 'disabled' : ''} onclick="addByBarcode('${escapeHtml(p.barcode)}','manual')">
      <div class="e">${thumb(p, 44)}</div>
      <div class="n">${escapeHtml(p.name)}</div>
      <div class="p">${p.stock < 1 ? 'Out of stock' : money(p.price)}</div>
    </button>`).join('') || '<p class="muted">No products.</p>';
}
$('categoryFilter').addEventListener('change', renderShelf);

async function loadRecommendations() {
  try {
    const { recommendations } = await api('/cart/recommendations');
    $('recs').innerHTML = recommendations.length
      ? recommendations.map(({ product: p, reason }) => `
        <div class="rec">
          ${thumb(p, 36)}
          <div class="info"><b>${escapeHtml(p.name)}</b><span>${escapeHtml(reason)}</span></div>
          <button class="btn small icon" title="Add" aria-label="Add ${escapeHtml(p.name)}" onclick="addByBarcode('${escapeHtml(p.barcode)}','manual')">+</button>
        </div>`).join('')
      : '<p class="muted">Nothing to suggest right now.</p>';
  } catch { /* suggestions are optional, so ignore errors */ }
}

// =========================================================
// 4) CHECKOUT + PAYMENT
//    Step 1: create order (server reserves the stock for 10 minutes)
//    Step 2: pay with Razorpay, or with the demo gateway (card / UPI form)
//    Step 3: success callback -> receipt   |   failure callback -> stock released, cart kept
// =========================================================
let order = null;     // the current pending order
let timer = null;     // countdown timer
let payTab = 'card';

$('checkoutBtn').addEventListener('click', startCheckout);

async function startCheckout() {
  if (!cart.items.length) return toast('Your cart is empty.', 'warn');
  if (cart.items.some((i) => !i.inStock)) return toast('Some items are no longer in stock. Please update your cart.', 'warn');

  $('checkoutBtn').disabled = true;
  try {
    const data = await api('/checkout/create', { method: 'POST', body: { paymentMethod: payTab } });
    order = data.order;
    loadShelf(); // stock is now held for us
    if (data.gateway === 'razorpay') payWithRazorpay(data.razorpay);
    else showPaymentForm();
  } catch (err) {
    toast(err.message, 'bad');
    loadCart();
  } finally {
    $('checkoutBtn').disabled = cart.items.length === 0;
  }
}

// Shopper closed the payment window: cancel the order so the stock goes back
async function cancelOrder(reason = 'Cancelled by shopper.') {
  stopTimer();
  if (!order) return;
  const id = order._id;
  order = null;
  try { await api(`/checkout/${id}/cancel`, { method: 'POST', body: { reason } }); } catch {}
  loadShelf();
}

function startTimer() {
  stopTimer();
  const tick = () => {
    const left = Math.max(0, new Date(order.expiresAt) - Date.now());
    const el = $('payTimer');
    if (el) el.textContent = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`;
    if (left <= 0) {
      stopTimer();
      order = null;
      onPaymentFailure({ status: 410, message: 'Payment time ran out. Your items are back on the shelf.' });
    }
  };
  tick();
  timer = setInterval(tick, 1000);
}
function stopTimer() { clearInterval(timer); timer = null; }

// ---------- Demo gateway form ----------
function showPaymentForm(errorMsg = '') {
  openModal(`
    <div class="pay-head">
      <div><h2>Pay ${money(order.total)}</h2><p class="sub muted">${order.items.length} product(s) · GST ${money(order.tax)} included</p></div>
      <div class="timer" title="Your items are held for you until the timer ends">⏱ <span id="payTimer">10:00</span></div>
    </div>
    <div class="segment" id="payTabs">
      <button type="button" data-tab="card" class="${payTab === 'card' ? 'active' : ''}">💳 Card</button>
      <button type="button" data-tab="upi" class="${payTab === 'upi' ? 'active' : ''}">📱 UPI</button>
    </div>
    <form id="payForm" class="mt" novalidate>
      <div id="cardFields" class="${payTab === 'card' ? '' : 'hidden'}">
        <label class="field">Name on card<input class="input" name="name" autocomplete="cc-name" value="${escapeHtml(user.name)}" /></label>
        <label class="field">Card number<input class="input mono-input" name="number" inputmode="numeric" autocomplete="cc-number" placeholder="4111 1111 1111 1111" maxlength="23" /></label>
        <div class="row">
          <label class="field">Expiry<input class="input" name="expiry" inputmode="numeric" autocomplete="cc-exp" placeholder="MM/YY" maxlength="5" /></label>
          <label class="field">CVV<input class="input" name="cvv" type="password" inputmode="numeric" autocomplete="cc-csc" placeholder="123" maxlength="4" /></label>
        </div>
      </div>
      <div id="upiFields" class="${payTab === 'upi' ? '' : 'hidden'}">
        <label class="field">UPI ID<input class="input" name="upiId" placeholder="yourname@okbank" autocomplete="off" /></label>
      </div>
      <div class="form-error ${errorMsg ? '' : 'hidden'}" id="payError">${escapeHtml(errorMsg)}</div>
      <details class="test-hint">
        <summary>Test payment details</summary>
        <div>Card <b class="mono">4111 1111 1111 1111</b> → success<br/>
        Card <b class="mono">4000 0000 0000 0002</b> → declined<br/>
        Card <b class="mono">4000 0000 0000 9995</b> → insufficient funds<br/>
        Any future expiry, any CVV · UPI <b class="mono">name@okbank</b> → success, <b class="mono">failure@upi</b> → declined</div>
      </details>
      <div class="row mt">
        <button type="button" class="btn" id="cancelPay">Cancel</button>
        <button type="submit" class="btn primary">🔒 Pay ${money(order.total)}</button>
      </div>
      <p class="secure-note">🔒 Card details go straight to the payment gateway and are never stored.</p>
    </form>`, { onClose: () => cancelOrder() });

  startTimer();

  document.querySelectorAll('#payTabs button').forEach((b) => b.addEventListener('click', () => {
    payTab = b.dataset.tab;
    document.querySelectorAll('#payTabs button').forEach((x) => x.classList.toggle('active', x === b));
    $('cardFields').classList.toggle('hidden', payTab !== 'card');
    $('upiFields').classList.toggle('hidden', payTab !== 'upi');
  }));

  // Auto-format card number "4111 1111 ..." and expiry "MM/YY"
  const f = $('payForm');
  f.number.addEventListener('input', () => { f.number.value = f.number.value.replace(/\D/g, '').slice(0, 19).replace(/(.{4})/g, '$1 ').trim(); });
  f.expiry.addEventListener('input', () => {
    const d = f.expiry.value.replace(/\D/g, '').slice(0, 4);
    f.expiry.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d;
  });
  f.cvv.addEventListener('input', () => { f.cvv.value = f.cvv.value.replace(/\D/g, ''); });
  $('cancelPay').addEventListener('click', () => closeModal());
  f.addEventListener('submit', (e) => { e.preventDefault(); payDemo(f); });
}

async function payDemo(f) {
  const body = payTab === 'card'
    ? { method: 'card', card: { name: f.name.value, number: f.number.value, expiry: f.expiry.value, cvv: f.cvv.value } }
    : { method: 'upi', upiId: f.upiId.value };

  const btn = f.querySelector('button[type=submit]');
  btn.disabled = true;
  btn.innerHTML = '<span class="mini-spinner"></span> Processing…';
  try {
    const data = await api(`/checkout/${order._id}/pay`, { method: 'POST', body });
    onPaymentSuccess(data.order);
  } catch (err) {
    if (err.status === 400) {
      // bad card details: the order is still pending, so let the shopper fix them
      $('payError').textContent = err.message;
      $('payError').classList.remove('hidden');
      btn.disabled = false;
      btn.textContent = `🔒 Pay ${money(order.total)}`;
      return;
    }
    onPaymentFailure(err);
  }
}

// ---------- Razorpay ----------
async function payWithRazorpay(rzp) {
  try {
    await loadScript('https://checkout.razorpay.com/v1/checkout.js');
  } catch {
    await cancelOrder('Payment page could not load.');
    return toast('Could not load Razorpay. Check your internet connection.', 'bad');
  }
  const rp = new window.Razorpay({
    key: rzp.keyId,
    amount: rzp.amount,
    currency: rzp.currency,
    order_id: rzp.orderId,
    name: config.storeName,
    description: 'Self-checkout order',
    prefill: { name: user.name, email: user.email },
    theme: { color: '#7c8cff' },
    // success callback -> verify the signature on OUR server
    handler: async (resp) => {
      openModal('<div class="spinner"></div><p class="center muted">Verifying payment…</p>');
      try {
        const data = await api(`/checkout/${order._id}/razorpay-verify`, { method: 'POST', body: resp });
        onPaymentSuccess(data.order);
      } catch (err) { onPaymentFailure(err); }
    },
    modal: { ondismiss: () => { if (order) cancelOrder('Payment window closed.'); } }
  });
  // failure callback
  rp.on('payment.failed', async (resp) => {
    const reason = resp.error?.description || 'Payment failed.';
    await cancelOrder(reason);
    onPaymentFailure({ status: 402, message: reason });
  });
  rp.open();
}

// ---------- Callbacks ----------
function onPaymentSuccess(paid) {
  stopTimer();
  order = null;
  $('modalBg')._onClose = null;
  renderCart({ items: [], count: 0, subtotal: 0, tax: 0, total: 0 });
  loadShelf();
  loadHistory();
  if (navigator.vibrate) navigator.vibrate([40, 40, 120]);
  openModal(`
    <div class="result-icon ok">✓</div>
    <h2 class="center">Payment successful</h2>
    <p class="muted center" style="margin:0">Invoice <b class="mono">${escapeHtml(paid.invoiceNo)}</b></p>
    <div class="receipt">
      ${paid.items.map((i) => `<div class="line"><span>${escapeHtml(i.name)} × ${i.quantity}</span><span>${money(i.lineTotal + i.tax)}</span></div>`).join('')}
      <div class="line total-line"><b>Total paid</b><b>${money(paid.total)}</b></div>
      <div class="line mono"><span>${paid.paymentMethod.toUpperCase()}</span><span>${escapeHtml(paid.paymentId)}</span></div>
    </div>
    <p class="muted center" style="font-size:13px">Show the QR code on your receipt at the exit.</p>
    <div class="row"><button class="btn" onclick="closeModal()">Done</button><a class="btn primary" href="/receipt.html?id=${paid._id}">🧾 Open receipt + QR</a></div>`);
}

function onPaymentFailure(err) {
  stopTimer();
  order = null;
  $('modalBg')._onClose = null;
  loadCart();
  loadShelf();
  loadHistory();
  const title = err.status === 402 ? 'Payment failed' : err.status === 410 ? 'Time ran out' : 'Checkout problem';
  openModal(`
    <div class="result-icon bad">✕</div>
    <h2 class="center">${title}</h2>
    <p class="muted center">${escapeHtml(err.message)}</p>
    <p class="muted center" style="font-size:13px">No money was taken. Your cart is still here.</p>
    <div class="row mt"><button class="btn" onclick="closeModal()">Close</button><button class="btn primary" onclick="closeModal();startCheckout()">Try again</button></div>`);
}

// If the shopper leaves the page during payment, release the stock
window.addEventListener('pagehide', () => {
  if (order) fetch(`/api/checkout/${order._id}/cancel`, {
    method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + localStorage.getItem('token') },
    body: JSON.stringify({ reason: 'Shopper left the page.' })
  });
});

// =========================================================
// 5) ORDER HISTORY
// =========================================================
async function loadHistory() {
  try {
    const { transactions } = await api('/transactions/my');
    $('historyList').innerHTML = transactions.length
      ? transactions.map((t) => `
        <div class="order">
          <div class="order-head">
            <div><b>${money(t.total)}</b> <span class="muted small-text">· ${when(t.createdAt)}${t.invoiceNo ? ` · <span class="mono">${t.invoiceNo}</span>` : ''}</span></div>
            <div class="row" style="gap:6px;flex:0 0 auto">
              ${t.exitVerifiedAt ? '<span class="badge info">Exit ✓</span>' : ''}
              ${statusBadge(t.status)}
              ${t.invoiceNo ? `<a class="btn small" href="/receipt.html?id=${t._id}">Receipt</a>` : ''}
            </div>
          </div>
          <div class="order-items">${t.items.map((i) => `${escapeHtml(i.name)} × ${i.quantity}`).join(' · ')}${t.failureReason && t.status !== 'paid' ? ` — <span class="bad-text">${escapeHtml(t.failureReason)}</span>` : ''}${t.refundReason ? ` — <span class="info-text">Refunded: ${escapeHtml(t.refundReason)}</span>` : ''}</div>
        </div>`).join('')
      : '<div class="empty"><div class="big">🧾</div>No orders yet.</div>';
  } catch (err) { toast(err.message, 'bad'); }
}

// =========================================================
// START
// =========================================================
if (user) init();
