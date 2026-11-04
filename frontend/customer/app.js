const API = (
  (window.QRPRINT_CONFIG && window.QRPRINT_CONFIG.API_BASE) ||
  window.QRPRINT_API ||
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:8080/api'
    : `${window.location.origin}/api`)
).replace(/\/+$/, '');

let current = null;
let shopCfg = {};

const $ = (id) => document.getElementById(id);
const quoteButton = $('quoteBtn');

// ================= RESET BILL =================

function resetQuote() {
  current = null;

  $('quote').classList.add('hidden');
  $('status').textContent = '';

  quoteButton.textContent = 'Calculate bill →';
  quoteButton.disabled = false;
  quoteButton.onclick = calculateQuote;
}

// ================= FILE SELECTION =================

function applySelectedFile(files) {
  resetQuote();

  if (!files || !files.length) {
    $('fileName').textContent = '';
    return;
  }

  const dt = new DataTransfer();

  Array.from(files).forEach((file) => {
    dt.items.add(file);
  });

  $('file').files = dt.files;
  $('fileName').textContent = files[0].name || '';
}

// ================= SHOP CONFIG =================

fetch(API + '/public/config')
  .then((response) => response.json())
  .then((config) => {
    shopCfg = config;
    $('shopName').textContent = config.shopName;
  })
  .catch(() => {
    console.log('Shop configuration unavailable');
  });

// ================= FILE EVENTS =================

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

// ================= BILL RESET EVENTS =================

['type', 'sides', 'copies', 'range'].forEach((id) => {
  $(id).addEventListener('input', resetQuote);
});

// ================= CALCULATE BILL =================

async function calculateQuote() {
  try {
    const file = $('file').files[0];

    if (!file) {
      throw new Error('Please select a PDF first.');
    }

    quoteButton.disabled = true;
    $('status').textContent = 'Calculating your bill...';

    const formData = new FormData();

    formData.append('file', file);
    formData.append('type', $('type').value);
    formData.append('sides', $('sides').value);
    formData.append('copies', $('copies').value);
    formData.append('pageRange', $('range').value);

    const response = await fetch(API + '/orders/quote', {
      method: 'POST',
      body: formData,
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || 'Could not generate the bill.');
    }

    current = result;

    $('quote').classList.remove('hidden');

    $('quote').innerHTML = `
            <h3>Your Bill</h3>

            <p><b>${result.filename}</b></p>

            <p>
                ${result.selectedPages} pages ×
                ${result.copies} copies
                · ${result.printType}
            </p>

            <p>Rate: ₹${result.rate}</p>

            <h2>
                Total: ₹${Number(result.amount).toFixed(2)}
            </h2>

            <hr>

            <h3>Choose a Payment Method</h3>

            <label class="pay-choice">
                <input
                    type="radio"
                    name="payMethod"
                    value="UPI"
                    checked
                >
                UPI Payment – Admin Approval Required
            </label>

            <label class="pay-choice">
                <input
                    type="radio"
                    name="payMethod"
                    value="CASH"
                >
                Cash at Shop – Admin Approval
            </label>

            <div id="upiArea">

                <h3>Pay Using UPI</h3>

                <p>
                    UPI ID:
                    <b>${shopCfg.upiId || 'UPI ID not configured'}</b>
                </p>

                <img
                    id="upiQr"
                    width="180"
                    alt="UPI Payment QR"
                >

                <p>
                    Scan the QR code to pay
                    ₹${Number(result.amount).toFixed(2)}.
                </p>

                <input
                    id="utr"
                    placeholder="UTR / Transaction ID"
                    autocomplete="off"
                >

                <p class="muted">
                    After completing your payment, enter the UTR and submit your order. The shop
                    admin will verify your payment before printing.
                </p>

            </div>

            <div id="cashArea" style="display:none">
                <p>
                    Pay in cash at the shop. The shop admin will approve your order before printing.
                </p>
            </div>

            <button
                class="primary"
                id="submitOrder"
                type="button"
            >
                Submit UPI Order
            </button>
        `;

    // UPI QR

    if (shopCfg.upiId) {
      $('upiQr').src =
        API +
        `/public/upi-qr?amount=${encodeURIComponent(result.amount)}&orderId=${encodeURIComponent(result.orderId)}`;
    } else {
      $('upiQr').classList.add('hidden');
    }

    // PAYMENT METHOD CHANGE

    document.querySelectorAll('input[name="payMethod"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        const method = document.querySelector('input[name="payMethod"]:checked').value;

        const isUPI = method === 'UPI';

        $('upiArea').style.display = isUPI ? 'block' : 'none';

        $('cashArea').style.display = isUPI ? 'none' : 'block';

        $('submitOrder').textContent = isUPI ? 'Submit UPI Order' : 'Submit Cash Order';
      });
    });

    $('submitOrder').onclick = submitOrder;

    quoteButton.textContent = 'Bill generated ✓';
    quoteButton.disabled = true;

    $('status').textContent = 'Your bill is ready. Choose a payment method.';
  } catch (error) {
    $('status').textContent = error.message;

    quoteButton.disabled = false;
  }
}

// ================= SUBMIT ORDER =================

async function submitOrder() {
  const button = $('submitOrder');

  try {
    if (!current || !current.orderId) {
      throw new Error('Order details are unavailable.');
    }

    const method = document.querySelector('input[name="payMethod"]:checked').value;

    const utr = method === 'UPI' ? ($('utr').value || '').trim() : '';

    button.disabled = true;
    button.textContent = 'Submitting Order...';

    const response = await fetch(API + '/orders/submit/' + current.orderId, {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json',
      },

      body: JSON.stringify({
        paymentMethod: method,

        utr: utr,

        // UPI: direct print request
        // CASH: admin approval required

        autoPrint: method === 'UPI',
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || 'Could not submit the order.');
    }

    // ================= SUCCESS MESSAGE =================

    if (method === 'UPI') {
      $('quote').innerHTML = `
                <h2>UPI Order Submitted ✓</h2>

                <p>
                    Order ID:
                    <b>${result.orderId}</b>
                </p>

                <h3>Payment Verification Pending</h3>

                <p>
                    Your order has been submitted to the shop admin for payment verification.
                </p>

                <p>
                    Printing will begin after the shop admin approves your payment.
                </p>
            `;

      $('status').textContent = 'Your UPI order was submitted for payment verification.';
    } else {
      $('quote').innerHTML = `
                <h2>Cash Order Submitted ✓</h2>

                <p>
                    Order ID:
                    <b>${result.orderId}</b>
                </p>

                <p>
                    Please pay in cash at the shop.
                </p>

                <p>
                    The shop admin will approve your order before printing.
                </p>
            `;

      $('status').textContent = 'Your cash order was submitted to the shop admin.';
    }

    quoteButton.disabled = false;
    quoteButton.textContent = 'Upload Another PDF';

    quoteButton.onclick = () => {
      location.reload();
    };
  } catch (error) {
    $('status').textContent = error.message;

    button.disabled = false;

    button.textContent = 'Submit Order';
  }
}

// ================= INITIALIZE =================

quoteButton.onclick = calculateQuote;
