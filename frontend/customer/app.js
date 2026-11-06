const API = (
  (window.QRPRINT_CONFIG && window.QRPRINT_CONFIG.API_BASE) ||
  window.QRPRINT_API ||
  (['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:8080/api' : '')
).replace(/\/+$/, '');

let current = null;
let shopCfg = {};
let statusTimer = null;
let shopConfigError = null;

const $ = (id) => document.getElementById(id);
const quoteButton = $('quoteBtn');
const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return entities[character];
  });

async function responseJson(response, fallbackMessage) {
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(fallbackMessage);
  }
  if (!response.ok) throw new Error(result.message || fallbackMessage);
  return result;
}

function resetQuote() {
  current = null;
  clearTimeout(statusTimer);
  $('quote').classList.add('hidden');
  $('status').textContent = '';
  quoteButton.textContent = 'Calculate bill →';
  quoteButton.disabled = false;
  quoteButton.onclick = calculateQuote;
}

function applySelectedFile(files) {
  resetQuote();
  if (!files || !files.length) {
    $('fileName').textContent = '';
    return;
  }

  const dataTransfer = new DataTransfer();
  Array.from(files).forEach((file) => dataTransfer.items.add(file));
  $('file').files = dataTransfer.files;
  $('fileName').textContent = files[0].name || '';
}

const shopConfigReady = API
  ? fetch(API + '/public/config')
      .then((response) => responseJson(response, 'Could not load shop configuration.'))
      .then((config) => {
        shopCfg = config;
        $('shopName').textContent = config.shopName || 'Print Shop';
      })
      .catch((error) => {
        shopConfigError = error;
        $('status').textContent = error.message;
      })
  : Promise.resolve();

$('file').addEventListener('change', (event) => {
  applySelectedFile(event.target.files);
});

$('drop').addEventListener('dragover', (event) => {
  event.preventDefault();
});

$('drop').addEventListener('drop', (event) => {
  event.preventDefault();
  applySelectedFile(event.dataTransfer.files);
});

['type', 'sides', 'copies', 'range'].forEach((id) => {
  $(id).addEventListener('input', resetQuote);
});

async function calculateQuote() {
  try {
    if (!API) throw new Error('Set the backend URL in config.js before using the customer site.');
    const file = $('file').files[0];
    if (!file) throw new Error('Please select a PDF first.');

    quoteButton.disabled = true;
    $('status').textContent = 'Calculating your bill...';
    await shopConfigReady;
    if (shopConfigError) throw shopConfigError;

    const formData = new FormData();
    formData.append('file', file);
    formData.append('type', $('type').value);
    formData.append('sides', $('sides').value);
    formData.append('copies', $('copies').value);
    formData.append('pageRange', $('range').value);

    const response = await fetch(API + '/orders/quote', { method: 'POST', body: formData });
    const result = await responseJson(response, 'Could not generate the bill.');
    current = result;
    const hasUpi = Boolean(shopCfg.upiId);

    $('quote').classList.remove('hidden');
    $('quote').innerHTML = `
      <h3>Your Bill</h3>
      <p><b>${escapeHtml(result.filename)}</b></p>
      <p>
        ${escapeHtml(result.selectedPages)} pages × ${escapeHtml(result.copies)} copies
        · ${escapeHtml(result.printType)}
      </p>
      <p>Rate: ₹${escapeHtml(result.rate)} per printed page</p>
      <h2>Total: ₹${Number(result.amount).toFixed(2)}</h2>
      <hr>
      <h3>Choose a Payment Method</h3>
      <label class="pay-choice">
        <input type="radio" name="payMethod" value="UPI" ${hasUpi ? 'checked' : 'disabled'}>
        UPI Payment – Admin Approval Required
      </label>
      <label class="pay-choice">
        <input type="radio" name="payMethod" value="CASH" ${hasUpi ? '' : 'checked'}>
        Cash at Shop – Admin Approval
      </label>
      <div id="upiArea" style="${hasUpi ? '' : 'display:none'}">
        <h3>Pay Using UPI</h3>
        <p>UPI ID: <b>${escapeHtml(shopCfg.upiId || 'UPI ID not configured')}</b></p>
        <img id="upiQr" width="180" alt="UPI Payment QR">
        <p>Scan the QR code to pay ₹${Number(result.amount).toFixed(2)}.</p>
        <input id="utr" placeholder="UTR / Transaction ID" autocomplete="off">
        <p class="muted">
          After completing your payment, enter the UTR and submit your order. The shop admin will
          verify your payment before printing.
        </p>
      </div>
      <div id="cashArea" style="${hasUpi ? 'display:none' : ''}">
        <p>Pay in cash at the shop. The shop admin will approve your order before printing.</p>
      </div>
      <button class="primary" id="submitOrder" type="button">
        ${hasUpi ? 'Submit UPI Order' : 'Submit Cash Order'}
      </button>
    `;

    if (shopCfg.upiId) {
      $('upiQr').src =
        API +
        `/public/upi-qr?amount=${encodeURIComponent(result.amount)}&orderId=${encodeURIComponent(result.orderId)}`;
    } else {
      $('upiQr').classList.add('hidden');
    }

    document.querySelectorAll('input[name="payMethod"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        const isUpi = document.querySelector('input[name="payMethod"]:checked').value === 'UPI';
        $('upiArea').style.display = isUpi ? 'block' : 'none';
        $('cashArea').style.display = isUpi ? 'none' : 'block';
        $('submitOrder').textContent = isUpi ? 'Submit UPI Order' : 'Submit Cash Order';
      });
    });

    $('submitOrder').onclick = submitOrder;
    quoteButton.textContent = 'Bill generated ✓';
    quoteButton.disabled = true;
    $('status').textContent = 'Your bill is ready. Choose a payment method.';
  } catch (error) {
    $('status').textContent =
      error instanceof TypeError
        ? 'Could not connect to the backend. Check the API URL and backend CORS settings.'
        : error.message;
    quoteButton.disabled = false;
  }
}

function statusMessage(order) {
  const payment =
    {
      UPI_PENDING: 'UPI payment verification pending',
      CASH_PENDING: 'Cash payment pending at the shop',
      PAID: 'UPI payment approved',
      CASH_PAID: 'Cash payment approved',
      REJECTED: 'Payment rejected; contact the shop',
    }[order.paymentStatus] || order.paymentStatus;
  const printing =
    {
      AWAITING_APPROVAL: 'Waiting for shop approval',
      READY_TO_PRINT: 'Ready to print',
      QUEUED: 'Print job queued',
      PRINTING: 'Printing',
      PRINTED: 'Printed',
      PRINT_FAILED: 'Printing failed; contact the shop',
    }[order.printStatus] || order.printStatus;
  return `Order ${order.orderId}: ${payment}. ${printing}.`;
}

async function trackOrder(orderId) {
  try {
    const response = await fetch(API + '/orders/' + encodeURIComponent(orderId));
    const order = await responseJson(response, 'Could not refresh the order status.');
    $('status').textContent = statusMessage(order);
    if (!['PRINTED', 'PRINT_FAILED'].includes(order.printStatus)) {
      statusTimer = setTimeout(() => {
        trackOrder(orderId);
      }, 8000);
    }
  } catch (error) {
    $('status').textContent = `${error.message} Retrying order status shortly.`;
    statusTimer = setTimeout(() => {
      trackOrder(orderId);
    }, 15000);
  }
}

async function submitOrder() {
  const button = $('submitOrder');
  try {
    if (!current || !current.orderId) throw new Error('Order details are unavailable.');
    const method = document.querySelector('input[name="payMethod"]:checked').value;
    const utr = method === 'UPI' ? ($('utr').value || '').trim() : '';

    button.disabled = true;
    button.textContent = 'Submitting Order...';
    const response = await fetch(API + '/orders/submit/' + encodeURIComponent(current.orderId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentMethod: method, utr }),
    });
    const result = await responseJson(response, 'Could not submit the order.');

    $('quote').innerHTML = `
      <h2>${method === 'UPI' ? 'UPI' : 'Cash'} Order Submitted ✓</h2>
      <p>Order ID: <b>${escapeHtml(result.orderId)}</b></p>
      <p>
        ${
          method === 'UPI'
            ? 'The shop admin will verify your payment before printing.'
            : 'Please pay in cash at the shop. The shop admin will approve your order before printing.'
        }
      </p>
    `;
    quoteButton.disabled = false;
    quoteButton.textContent = 'Upload Another PDF';
    quoteButton.onclick = () => location.reload();
    await trackOrder(result.orderId);
  } catch (error) {
    $('status').textContent =
      error instanceof TypeError
        ? 'Could not connect to the backend. Check the API URL and backend CORS settings.'
        : error.message;
    button.disabled = false;
  }
}
