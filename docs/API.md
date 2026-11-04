# API overview

- `POST /orders/quote` — upload PDF and calculate bill. The order is a private draft until customer submits a payment choice.
- `GET /public/upi-qr?amount=...&orderId=...` — generate a payment QR for the configured shop UPI ID.
- `POST /orders/submit/{orderId}` — submit `paymentMethod` (`UPI` or `CASH`) and UTR for UPI.
- `POST /admin/orders/{orderId}/approve` — admin confirms UPI receipt or cash received.
- `POST /admin/orders/{orderId}/print` — admin manually sends an approved order to the local print queue.
- `GET /admin/orders` — submitted customer orders for admin review.

UPI payments are manually verified. Do not approve until the payment is visible in the shop's own bank/UPI account. The local print agent must be running for queued jobs to reach the Windows printer.
