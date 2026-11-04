const API = (
  window.QRPRINT_API ||
  (window.QRPRINT_CONFIG && window.QRPRINT_CONFIG.API_BASE) ||
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:8080/api'
    : `${window.location.origin}/api`)
).replace(/\/+$/, '');

let auth = '';

const $ = (id) => document.getElementById(id);

// ================= LOGIN =================

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();

  const button = $('signin');
  button.disabled = true;
  $('error').textContent = 'Signing in...';

  try {
    auth = 'Basic ' + btoa($('user').value + ':' + $('pass').value);

    const response = await fetch(API + '/admin/dashboard', {
      headers: { Authorization: auth },
    });

    if (!response.ok) {
      throw new Error(
        response.status === 401
          ? 'Incorrect username or password.'
          : `Login failed (${response.status})`,
      );
    }

    sessionStorage.setItem('qrprint-auth', auth);

    await show();
  } catch (error) {
    auth = '';
    sessionStorage.removeItem('qrprint-auth');

    $('error').textContent =
      error instanceof TypeError
        ? 'Could not connect to the backend. Start the backend and MongoDB.'
        : error.message;

    button.disabled = false;
  }
});

// ================= LOGOUT =================

$('logout').onclick = () => {
  sessionStorage.removeItem('qrprint-auth');
  location.reload();
};

// ================= API HEADERS =================

function headers() {
  return {
    Authorization: auth,
    'Content-Type': 'application/json',
  };
}

// ================= POST REQUEST =================

async function apiPost(url) {
  const response = await fetch(API + url, {
    method: 'POST',
    headers: headers(),
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.message || 'Action failed');
  }

  return result;
}

// ================= DASHBOARD =================

async function show() {
  $('login').classList.add('hidden');
  $('app').classList.remove('hidden');

  const dashboardResponse = await fetch(API + '/admin/dashboard', { headers: headers() });

  if (!dashboardResponse.ok) {
    throw new Error('Could not load the dashboard.');
  }

  const dashboard = await dashboardResponse.json();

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
                <b>${value}</b>
                <small>${labels[key] || key}</small>
            </div>
        `,
    )
    .join('');

  // ================= ORDERS =================

  const ordersResponse = await fetch(API + '/admin/orders', { headers: headers() });

  if (!ordersResponse.ok) {
    throw new Error('Could not load orders.');
  }

  const orders = await ordersResponse.json();

  $('rows').innerHTML = orders
    .map((order) => {
      const upiPending = order.paymentStatus === 'UPI_PENDING';

      const cashPending = order.paymentStatus === 'CASH_PENDING';

      const paymentApproved = ['PAID', 'CASH_PAID'].includes(order.paymentStatus);

      const approveButton =
        upiPending || cashPending
          ? `
                <button
                    class="action"
                    data-action="approve"
                    data-id="${order._id}">
                    ${upiPending ? 'Verify UPI & Print' : 'Approve Cash'}
                </button>
            `
          : '';

      const canPrint =
        paymentApproved && ['READY_TO_PRINT', 'PRINT_FAILED'].includes(order.printStatus);

      const printButton = canPrint
        ? `
                <button
                    class="action"
                    data-action="print"
                    data-id="${order._id}">
                    Print Now
                </button>
            `
        : '';

      return `
            <tr>
                <td>${order._id}</td>

                <td>${order.filename || '-'}</td>

                <td>
                    ${order.selectedPages || 0}
                    ×
                    ${order.copies || 1}
                </td>

                <td>₹${order.amount || 0}</td>

                <td>
                    ${order.paymentMethod || '-'}
                    <br>
                    ${order.paymentStatus || '-'}
                    <br>
                    <small>${order.utr || ''}</small>
                </td>

                <td>${order.printStatus || '-'}</td>

                <td>
                    ${approveButton}
                    ${printButton}
                </td>
            </tr>
        `;
    })
    .join('');

  // ================= PRICING =================

  const pricingResponse = await fetch(API + '/admin/pricing', { headers: headers() });

  if (pricingResponse.ok) {
    const pricing = await pricingResponse.json();

    $('bw').value = pricing.bw;
    $('color').value = pricing.color;
    $('minimum').value = pricing.minimum;
  }

  // ================= SHOP QR =================

  $('qr').src = API + '/public/qr.png';
  $('qrDownload').href = API + '/public/qr.png';
}

// ================= ORDER ACTIONS =================

$('rows').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');

  if (!button) return;

  const action = button.dataset.action;
  const orderId = button.dataset.id;

  try {
    button.disabled = true;

    $('saved').textContent =
      action === 'approve'
        ? 'Payment approval and print queue request sending...'
        : 'Print request sending...';

    const result = await apiPost(`/admin/orders/${orderId}/${action}`);

    $('saved').textContent = result.message || 'Action successful';

    await show();
  } catch (error) {
    $('saved').textContent = error.message;

    button.disabled = false;
  }
});

// ================= SAVE PRICING =================

$('save').onclick = async () => {
  try {
    const response = await fetch(API + '/admin/pricing', {
      method: 'PUT',
      headers: headers(),

      body: JSON.stringify({
        bw: Number($('bw').value),
        color: Number($('color').value),
        minimum: Number($('minimum').value),
      }),
    });

    if (!response.ok) {
      throw new Error('Could not save pricing.');
    }

    $('saved').textContent = 'Pricing successfully saved!';
  } catch (error) {
    $('saved').textContent = error.message;
  }
};

// ================= AUTO LOGIN =================

auth = sessionStorage.getItem('qrprint-auth') || '';

if (auth) {
  show().catch((error) => {
    sessionStorage.removeItem('qrprint-auth');
    auth = '';

    $('login').classList.remove('hidden');
    $('error').textContent = error.message;
  });
}
