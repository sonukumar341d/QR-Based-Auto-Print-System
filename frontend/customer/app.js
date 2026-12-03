
const API = (
  (window.QRPRINT_CONFIG && window.QRPRINT_CONFIG.API_BASE) ||
  window.QRPRINT_API ||
  (["localhost", "127.0.0.1"].includes(location.hostname)
    ? "http://localhost:8080/api"
    : "")
).replace(/\/+$/, "");

let current = null;
let shopCfg = {};
let statusTimer = null;
let shopConfigError = null;
let previewUrl = null;

const $ = id => document.getElementById(id);

const escapeHtml = value =>
  String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);

async function responseJson(response, fallback) {
  let data;

  try {
    data = await response.json();
  } catch {
    throw Error(fallback);
  }

  if (!response.ok) {
    throw Error(data.message || fallback);
  }

  return data;
}

// ORDER HISTORY

function savedOrders() {
  try {
    return JSON.parse(
      localStorage.getItem("sonu-print-orders") || "[]"
    );
  } catch {
    return [];
  }
}

function rememberOrder(id) {
  const orders = savedOrders().filter(order => order.id !== id);

  orders.unshift({
    id,
    at: new Date().toISOString()
  });

  localStorage.setItem(
    "sonu-print-orders",
    JSON.stringify(orders.slice(0, 30))
  );
}

function clearHistory() {
  localStorage.removeItem("sonu-print-orders");
  refreshHistory();
  $("status").textContent = "Order history cleared.";
}

// QUOTE RESET

function resetQuote() {
  current = null;
  clearTimeout(statusTimer);

  $("quote").classList.add("hidden");
  $("status").textContent = "";
  $("quoteBtn").textContent = "Calculate live price →";
  $("quoteBtn").disabled = false;
  $("quoteBtn").onclick = calculateQuote;
}

// FILE UPLOAD & PREVIEW

function applySelectedFile(files) {
  resetQuote();

  if (!files?.length) {
    $("fileName").textContent = "";
    $("pdfReview").classList.add("hidden");
    return;
  }

  const file = files[0];

  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
  }

  previewUrl = URL.createObjectURL(file);

  $("file").files = files;
  $("fileName").textContent = file.name;
  $("pdfFrame").src = previewUrl + "#toolbar=1&navpanes=0";

  $("pdfMeta").textContent =
    `${(file.size / 1024 / 1024).toFixed(2)} MB · Browser PDF preview`;

  $("pdfReview").classList.remove("hidden");
}

// SHOP CONFIGURATION

const shopConfigReady = API
  ? fetch(API + "/public/config")
      .then(response =>
        responseJson(response, "Could not load shop configuration.")
      )
      .then(config => {
        shopCfg = config;
        $("shopName").textContent =
          config.shopName || "Sonu Cyber Cafe";
      })
      .catch(error => {
        shopConfigError = error;
      })
  : Promise.resolve();

// EVENT LISTENERS

$("file").addEventListener("change", event => {
  applySelectedFile(event.target.files);
});

$("drop").addEventListener("dragover", event => {
  event.preventDefault();
});

$("drop").addEventListener("drop", event => {
  event.preventDefault();
  applySelectedFile(event.dataTransfer.files);
});

[
  "type",
  "pageSize",
  "orientation",
  "sides",
  "copies",
  "range",
  "customerName",
  "customerMobile"
].forEach(id => {
  $(id).addEventListener("input", resetQuote);
});

// CALCULATE QUOTE

async function calculateQuote() {
  try {
    if (!API) {
      throw Error("Backend URL config.js me set karein.");
    }

    const file = $("file").files[0];

    if (!file) {
      throw Error("Please select a PDF first.");
    }

    $("quoteBtn").disabled = true;
    $("status").textContent = "Calculating pages and price…";

    await shopConfigReady;

    if (shopConfigError) {
      throw shopConfigError;
    }

    const formData = new FormData();

    formData.append("file", file);

    [
      "type",
      "sides",
      "copies",
      "range",
      "pageSize",
      "orientation"
    ].forEach(id => {
      formData.append(
        id === "range" ? "pageRange" : id,
        $(id).value
      );
    });

    const result = await responseJson(
      await fetch(API + "/orders/quote", {
        method: "POST",
        body: formData
      }),
      "Could not calculate bill."
    );

    current = result;

    $("quote").classList.remove("hidden");

    $("quote").innerHTML = `
      <h3>Review your order</h3>

      <p><b>${escapeHtml(result.filename)}</b></p>

      <p>
        ${result.totalPages} total PDF pages ·
        ${result.selectedPages} selected ×
        ${result.copies} copies
      </p>

      <p>
        ${escapeHtml(result.pageSize || $("pageSize").value)} ·
        ${escapeHtml(result.orientation || $("orientation").value)} ·
        ${escapeHtml(result.printType)} ·
        ${escapeHtml(result.sides)}
      </p>

      <p>Rate: ₹${Number(result.rate).toFixed(2)} per page</p>

      <h2>Total: ₹${Number(result.amount).toFixed(2)}</h2>

      <hr>

      <h3>Choose payment method</h3>

      <label>
        Payment method

        <select id="paymentMethod">
          <option value="UPI">UPI payment</option>
          <option value="CASH">Cash at shop</option>
        </select>
      </label>

      <div id="upiPayment">
        <div class="upi-box">
          <img
            src="payment-qr.png"
            alt="Sonu Kumar UPI payment QR"
          >

          <div>
            <b>Sonu Kumar</b>
            <p>UPI ID: 9304456123@ptaxis</p>

            <p>
              Scan and pay
              <b>₹${Number(result.amount).toFixed(2)}</b>.
            </p>
          </div>
        </div>

        <label class="utr-label">
          UTR / Transaction ID

          <input
            id="utr"
            placeholder="Enter UTR after payment"
            inputmode="numeric"
            autocomplete="off"
          >
        </label>
      </div>

      <p class="muted">
        Cash orders will remain pending until the shop admin confirms receipt.
      </p>

      <button class="primary" id="submitOrder" type="button">
        Submit order
      </button>

      <p class="tiny-note">
        Order number is generated now:
        ${escapeHtml(result.orderId)}
      </p>
    `;

    $("paymentMethod").addEventListener("change", () => {
      $("upiPayment").classList.toggle(
        "hidden",
        $("paymentMethod").value !== "UPI"
      );
    });

    $("submitOrder").onclick = submitOrder;

    $("quoteBtn").textContent = "Price calculated ✓";
    $("status").textContent =
      "Bill ready. Check the PDF and pay using the QR code.";

  } catch (error) {
    $("status").textContent = error.message;
    $("quoteBtn").disabled = false;
  }
}

// ORDER STATUS LABELS

function labels(order) {
  const payment = {
    UPI_PENDING: "UPI verification pending",
    CASH_PENDING: "Cash pending",
    PAID: "Paid",
    CASH_PAID: "Cash received",
    REJECTED: "Payment rejected"
  };

  const printing = {
    AWAITING_APPROVAL: "Pending admin approval",
    READY_TO_PRINT: "Approved · Ready to print",
    QUEUED: "In print queue",
    PRINTING: "Printing",
    PRINTED: "Completed",
    PRINT_FAILED: "Print failed",
    CANCELLED: "Cancelled",
    REJECTED: "Rejected"
  };

  return {
    payment: payment[order.paymentStatus] || order.paymentStatus,
    printing: printing[order.printStatus] || order.printStatus
  };
}

function refundLabel(order) {
  if (!order.refundRequested) {
    return null;
  }

  const map = {
    REQUESTED: "Refund requested",
    APPROVED: "Refund approved",
    REJECTED: "Refund rejected",
    PROCESSED: "Refund processed"
  };

  return map[order.refundStatus] || order.refundStatus;
}

// TRACK ORDER

async function trackOrder(id, quiet = false) {
  try {
    const order = await responseJson(
      await fetch(API + "/orders/" + encodeURIComponent(id), {
        cache: "no-store"
      }),
      "Could not refresh order."
    );

    const status = labels(order);
    const refund = refundLabel(order);

    let message =
      `Order ${order.orderId}: ${status.payment} · ${status.printing}`;

    if (order.estimatedPrintTime) {
      message += ` · Est. ${order.estimatedPrintTime} min`;
    }

    if (order.queuePosition) {
      message += ` · Queue: ${order.queuePosition}`;
    }

    if (refund) {
      message += ` · ${refund}`;
    }

    if (!quiet) {
      $("status").textContent = message;
    }

    return order;

  } catch (error) {
    if (!quiet) {
      $("status").textContent = error.message;
    }

    return null;
  }
}

// REFRESH ORDER HISTORY

async function refreshHistory() {
  const ids = savedOrders();

  if (!ids.length) {
    $("historyRows").innerHTML = `
      <tr>
        <td colspan="5" class="empty-state">
          No orders yet.
        </td>
      </tr>
    `;

    return;
  }

  const rows = await Promise.all(
    ids.map(async saved => ({
      saved,
      order: await trackOrder(saved.id, true)
    }))
  );

  $("historyRows").innerHTML = rows.map(({ saved, order }) => {
    if (!order) {
      return `
        <tr>
          <td><b>${escapeHtml(saved.id)}</b></td>
          <td>${new Date(saved.at).toLocaleString()}</td>
          <td>—</td>
          <td>Unavailable</td>
          <td>Could not load</td>
        </tr>
      `;
    }

    const status = labels(order);
    const refund = refundLabel(order);

    let printStatus = escapeHtml(status.printing);

    if (refund) {
      printStatus += `
        <br>
        <small style="color:#f2c14e">
          ${escapeHtml(refund)}
        </small>
      `;
    }

    return `
      <tr>
        <td><b>${escapeHtml(order.orderId)}</b></td>

        <td>${new Date(saved.at).toLocaleString()}</td>

        <td>₹${Number(order.amount || 0).toFixed(2)}</td>

        <td>${escapeHtml(status.payment)}</td>

        <td>${printStatus}</td>
      </tr>
    `;
  }).join("");
}

// SUBMIT ORDER

async function submitOrder() {
  const method = $("paymentMethod").value;
  const button = $("submitOrder");

  try {
    if (!$("customerName").value.trim()) {
      throw Error("Please enter your name.");
    }

    if (!/^\d{10}$/.test($("customerMobile").value.trim())) {
      throw Error("Enter a valid 10-digit mobile number.");
    }

    const utr = $("utr")
      ? $("utr").value.trim()
      : "";

    if (method === "UPI" && !/^\d{6,}$/.test(utr)) {
      throw Error("Enter a valid UTR / Transaction ID after payment.");
    }

    button.disabled = true;
    button.textContent = "Submitting order…";

    const result = await responseJson(
      await fetch(
        API + "/orders/submit/" + encodeURIComponent(current.orderId),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            paymentMethod: method,
            utr,
            customerName: $("customerName").value.trim(),
            customerMobile: $("customerMobile").value.trim()
          })
        }
      ),
      "Could not submit order."
    );

    rememberOrder(result.orderId);

    $("quote").innerHTML = `
      <h2>Order submitted ✓</h2>

      <p>
        Order ID:
        <b>${escapeHtml(result.orderId)}</b>
      </p>

      <p>
        Payment:
        <b>
          ${method === "CASH"
            ? "Cash pending at shop"
            : "UPI verification pending"}
        </b>
      </p>

      <p>
        Print status:
        <b>Waiting for admin approval</b>
      </p>

      <p>
        Estimated delivery: usually 15–30 minutes after approval.
        Queue may affect timing.
      </p>

      <button class="btn-secondary" id="trackNow" type="button">
        Track this order
      </button>

      <button class="btn-secondary" id="receiptNow" type="button">
        Print / Save receipt
      </button>
    `;

    $("trackNow").onclick = () => trackOrder(result.orderId);

    $("receiptNow").onclick = () => {
      const windowRef = window.open("", "_blank");

      if (!windowRef) {
        $("status").textContent =
          "Please allow pop-ups to print your receipt.";
        return;
      }

      windowRef.document.write(`
        <h1>Sonu Cyber Cafe</h1>
        <h2>Order Receipt</h2>

        <p>Order ID: ${escapeHtml(result.orderId)}</p>
        <p>Customer: ${escapeHtml($("customerName").value)}</p>
        <p>Mobile: ${escapeHtml($("customerMobile").value)}</p>
        <p>File: ${escapeHtml(current.filename)}</p>
        <p>Amount: ₹${Number(current.amount).toFixed(2)}</p>
        <p>Payment: ${method}</p>
        <p>Status: Pending admin confirmation</p>
        <p>Thank you!</p>

        <script>
          window.print();
        <\/script>
      `);

      windowRef.document.close();
    };

    $("quoteBtn").textContent = "Upload another PDF";
    $("quoteBtn").disabled = false;
    $("quoteBtn").onclick = () => location.reload();

    await refreshHistory();
    await trackOrder(result.orderId);

  } catch (error) {
    $("status").textContent = error.message;
    button.disabled = false;
    button.textContent = "I have paid — Submit order";
  }
}

// REFUND SYSTEM

function refundEligible(order) {
  const paid = ["PAID", "CASH_PAID"].includes(order.paymentStatus);

  const refundable = [
    "REJECTED",
    "CANCELLED",
    "PRINT_FAILED",
    "AWAITING_APPROVAL"
  ].includes(order.printStatus);

  return paid && refundable && !order.refundRequested;
}

function showRefundModal(order) {
  const reasons = [
    "Wrong file uploaded",
    "Duplicate order",
    "Payment failed",
    "Print quality issue",
    "Admin rejected",
    "Cancelled by me",
    "Other"
  ];

  $("quote").innerHTML = `
    <h2>Request Refund</h2>

    <p>Order ID: <b>${escapeHtml(order.orderId)}</b></p>

    <p>Amount: <b>₹${Number(order.amount || 0).toFixed(2)}</b></p>

    <p>
      Eligibility:
      ${escapeHtml(order.paymentStatus)} +
      ${escapeHtml(order.printStatus)}
    </p>

    <hr>

    <label>
      Reason

      <select id="refundReason">
        ${reasons.map(reason =>
          `<option>${escapeHtml(reason)}</option>`
        ).join("")}
      </select>
    </label>

    <label>
      Details

      <textarea
        id="refundDetails"
        rows="3"
        placeholder="Optional details..."
      ></textarea>
    </label>

    <button class="primary" id="submitRefund" type="button">
      Submit refund request
    </button>

    <p class="muted">
      Refund will be processed after admin review.
    </p>
  `;

  $("submitRefund").onclick = async () => {
    const reason = $("refundReason").value;
    const details = $("refundDetails").value;

    const fullReason =
      reason + (details ? `: ${details}` : "");

    const button = $("submitRefund");

    button.disabled = true;
    button.textContent = "Submitting…";

    try {
      await responseJson(
        await fetch(
          API + "/orders/" +
          encodeURIComponent(order.orderId) +
          "/refund-request",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              reason: fullReason
            })
          }
        ),
        "Could not submit refund request."
      );

      $("status").textContent =
        "Refund request submitted! Admin will review.";

      await trackOrder(order.orderId);
      await refreshHistory();

    } catch (error) {
      $("status").textContent = error.message;

      button.disabled = false;
      button.textContent = "Submit refund request";
    }
  };
}

// SEARCH ORDER

$("searchOrder").addEventListener("click", async () => {
  const id = $("trackOrderId").value.trim().toUpperCase();

  if (!id) {
    $("trackResult").textContent = "Please enter order ID.";
    return;
  }

  const order = await trackOrder(id, true);

  if (!order) {
    $("trackResult").textContent =
      "Order not found. Check the ID.";
    return;
  }

  let message =
    `Order ${order.orderId}: ` +
    `${labels(order).payment} · ` +
    `${labels(order).printing} · ` +
    `₹${Number(order.amount || 0).toFixed(2)}`;

  if (order.estimatedPrintTime) {
    message += ` · Est. ${order.estimatedPrintTime} min`;
  }

  if (order.queuePosition) {
    message += ` · Queue: ${order.queuePosition}`;
  }

  const refund = refundLabel(order);

  if (refund) {
    message += ` · ${refund}`;
  }

  if (refundEligible(order)) {
    message += `
      · <button class="btn-secondary" id="refundBtn" type="button">
          Request Refund
        </button>
    `;
  }

  $("trackResult").innerHTML = message;

  if (refundEligible(order)) {
    $("refundBtn")?.addEventListener("click", () => {
      showRefundModal(order);
    });
  }
});

// FINAL EVENT LISTENERS

$("trackOrderId").addEventListener("keydown", event => {
  if (event.key === "Enter") {
    $("searchOrder").click();
  }
});

$("refreshHistory").addEventListener("click", refreshHistory);

$("clearHistory").addEventListener("click", () => {
  if (
    confirm(
      "Clear all order history from this browser? This cannot be undone."
    )
  ) {
    clearHistory();
  }
});

$("quoteBtn").addEventListener("click", calculateQuote);

refreshHistory();
