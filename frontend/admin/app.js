const API = (
  (window.QRPRINT_CONFIG && window.QRPRINT_CONFIG.API_BASE) ||
  window.QRPRINT_API ||
  (['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:8080/api' : '')
).replace(/\/+$/, '');

let auth = '';

const $ = (id) => document.getElementById(id);
const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return entities[character];
  });

async function readJson(response, fallbackMessage) {
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(fallbackMessage);
  }
  if (!response.ok) throw new Error(result.message || fallbackMessage);
  return result;
}

function headers() {
  return {
    Authorization: auth,
    'Content-Type': 'application/json',
  };
}

async function apiGet(url, fallbackMessage) {
  const response = await fetch(API + url, { headers: headers() });
  return readJson(response, fallbackMessage);
}

async function apiPost(url) {
  const response = await fetch(API + url, {
    method: 'POST',
    headers: headers(),
  });
  return readJson(response, 'Action failed.');
}

async function show() {
  if (!API) throw new Error('Set the backend URL in config.js before using the admin site.');

  const [dashboard, orders, pricing] = await Promise.all([
    apiGet('/admin/dashboard', 'Could not load the dashboard.'),
    apiGet('/admin/orders', 'Could not load orders.'),
    apiGet('/admin/pricing', 'Could not load pricing.'),
  ]);

  const labels = {
    totalOrders: 'Total Orders',
    pending: 'Payment Verification Pending',
    failed: 'Print Failed',
    completed: 'Printed',
    revenueRecent: 'Approved Sales',
  };

  $('stats').innerHTML = Object.entries(dashboard)
    .map(
      ([key, value]) => `
        <div class="stat">
          <b>${escapeHtml(value)}</b>
          <small>${escapeHtml(labels[key] || key)}</small>
        </div>
      `,
    )
    .join('');

  $('rows').innerHTML = orders
    .map((order) => {
      const upiPending = order.paymentStatus === 'UPI_PENDING';
      const cashPending = order.paymentStatus === 'CASH_PENDING';
      const paymentApproved = ['PAID', 'CASH_PAID'].includes(order.paymentStatus);
      const approveButton =
        upiPending || cashPending
          ? `
              <button class="action" data-action="approve" data-id="${escapeHtml(order._id)}">
                ${upiPending ? 'Verify UPI & Print' : 'Approve Cash'}
              </button>
            `
          : '';
      const canPrint =
        paymentApproved && ['READY_TO_PRINT', 'PRINT_FAILED'].includes(order.printStatus);
      const printButton = canPrint
        ? `
              <button class="action" data-action="print" data-id="${escapeHtml(order._id)}">
                Print Now
              </button>
            `
        : '';

      return `
        <tr>
          <td>${escapeHtml(order._id)}</td>
          <td>${escapeHtml(order.filename || '-')}</td>
          <td>${escapeHtml(order.selectedPages || 0)} × ${escapeHtml(order.copies || 1)}</td>
          <td>₹${escapeHtml(order.amount || 0)}</td>
          <td>
            ${escapeHtml(order.paymentMethod || '-')}
            <br>
            ${escapeHtml(order.paymentStatus || '-')}
            <br>
            <small>${escapeHtml(order.utr || '')}</small>
          </td>
          <td>${escapeHtml(order.printStatus || '-')}</td>
          <td>${approveButton}${printButton}</td>
        </tr>
      `;
    })
    .join('');

  $('bw').value = pricing.bw;
  $('color').value = pricing.color;
  $('minimum').value = pricing.minimum;
  $('qr').src = API + '/public/qr.png';
  $('qrDownload').href = API + '/public/qr.png';
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');
}

$('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('signin');
  button.disabled = true;
  $('error').textContent = 'Signing in...';

  try {
    if (!API) throw new Error('Set the backend URL in config.js before using the admin site.');
    const credentials = new TextEncoder().encode(`${$('user').value}:${$('pass').value}`);
    const binary = Array.from(credentials, (byte) => String.fromCharCode(byte)).join('');
    auth = `Basic ${btoa(binary)}`;
    await show();
    sessionStorage.setItem('qrprint-auth', auth);
    $('error').textContent = '';
  } catch (error) {
    auth = '';
    sessionStorage.removeItem('qrprint-auth');
    $('login').classList.remove('hidden');
    $('app').classList.add('hidden');
    $('error').textContent =
      error instanceof TypeError
        ? 'Could not connect to the backend. Check the API URL and backend CORS settings.'
        : error.message;
    button.disabled = false;
  }
});

$('logout').onclick = () => {
  sessionStorage.removeItem('qrprint-auth');
  location.reload();
};

$('rows').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const action = button.dataset.action;
  const orderId = button.dataset.id;
  try {
    button.disabled = true;
    $('saved').textContent =
      action === 'approve' ? 'Payment approval request sending...' : 'Print request sending...';
    const result = await apiPost(`/admin/orders/${encodeURIComponent(orderId)}/${action}`);
    $('saved').textContent = result.message || 'Action successful.';
    await show();
  } catch (error) {
    $('saved').textContent = error.message;
    button.disabled = false;
  }
});

$('save').onclick = async () => {
  try {
    const rawPrices = [$('bw').value, $('color').value, $('minimum').value];
    if (rawPrices.some((value) => value.trim() === '')) throw new Error('Enter all three prices.');

    const prices = {
      bw: Number(rawPrices[0]),
      color: Number(rawPrices[1]),
      minimum: Number(rawPrices[2]),
    };
    if (Object.values(prices).some((value) => !Number.isFinite(value) || value < 0))
      throw new Error('Enter valid non-negative prices.');

    const response = await fetch(API + '/admin/pricing', {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify(prices),
    });
    await readJson(response, 'Could not save pricing.');
    $('saved').textContent = 'Pricing successfully saved!';
  } catch (error) {
    $('saved').textContent = error.message;
  }
};

auth = sessionStorage.getItem('qrprint-auth') || '';
if (auth) {
  show().catch((error) => {
    sessionStorage.removeItem('qrprint-auth');
    auth = '';
    $('login').classList.remove('hidden');
    $('error').textContent = error.message;
  });
}
