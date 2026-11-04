# API overview

- `GET /health` — API health check (`/api/health` in deployed/local URLs).
- `GET /public/config` — public shop name, UPI details and shop URL.
- `GET /admin/dashboard` — authenticated admin summary.
- `GET /admin/pricing` — authenticated current prices.
- `PUT /admin/pricing` — authenticated price update.
- `GET /admin/orders` — authenticated submitted orders.
- `POST /orders/quote` — upload PDF and calculate bill. The order is a private draft until customer submits a payment choice.
- `GET /public/upi-qr?amount=...&orderId=...` — generate a payment QR for the configured shop UPI ID.
- `POST /orders/submit/{orderId}` — submit `paymentMethod` (`UPI` or `CASH`) and UTR for UPI.
- `POST /admin/orders/{orderId}/approve` — admin confirms UPI receipt or cash received.
- `POST /admin/orders/{orderId}/print` — admin manually sends an approved order to the local print queue.
- `GET /admin/orders` — submitted customer orders for admin review.
- `GET /orders/{orderId}` — customer-safe order/payment/print status.
- `GET /agent/jobs/next`, `GET /agent/jobs/{jobId}/file`, and
  `POST /agent/jobs/{jobId}/result` — print-agent endpoints requiring `X-Agent-Token`.

Admin endpoints require the existing HTTP Basic authentication. UPI payments are manually
verified; do not approve until payment is visible in the shop's bank/UPI account. The local
print agent must be running for queued jobs to reach the Windows printer.
