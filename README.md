# QR Based Auto Print System — Node.js Backend Edition

This edition uses **Node.js + Express + MongoDB** for the backend. The Windows print agent is also Node.js, so Java/Maven are not needed.

## Architecture
Customer mobile/browser → QR website → Express API → MongoDB/private PDF storage → Manual UPI / Cash verified payment → authenticated print queue → Node.js Windows Local Print Agent → installed printer.

## Requirements
- Node.js 20+
- MongoDB 6/7 (local or Atlas)
- Windows 10/11 and printer driver
- Your shop UPI ID (optional if you only accept cash)

## Install dependencies and format code
From the project root, install the locked dependencies for both runtime systems:
```powershell
npm ci
npm run install:all
```

Format each subsystem separately, or format all code at once:
```powershell
npm run format:backend
npm run format:frontend
npm run format:print-agent
npm run format
npm run format:check
```

## Run on Windows

### 1. Start MongoDB
If installed locally, start MongoDB service. Or from project root:
```powershell
docker compose up -d
```

### 2. Backend
```powershell
cd backend
Copy-Item .env.example .env
notepad .env
npm ci
npm run dev
```
Set a strong `ADMIN_PASSWORD`, a long random `PRINT_AGENT_TOKEN`, and Manual UPI / Cash Test Mode credentials. `.env` is loaded by dotenv.

Health check: `http://localhost:8080/api/health`

### 3. Frontend
Open a second PowerShell at project root:
```powershell
cd frontend
python -m http.server 5500
```
Customer: `http://localhost:5500/customer/`
Admin: `http://localhost:5500/admin/`

### 4. Local Print Agent
Open a third PowerShell:
```powershell
cd print-agent
npm ci
$env:QRPRINT_API="http://localhost:8080/api"
$env:PRINT_AGENT_TOKEN = Read-Host "Enter the backend PRINT_AGENT_TOKEN"
$env:PRINT_QUEUE="Canon G2030 series"
npm start
```
Use the exact printer queue name shown in Windows Settings → Bluetooth & devices → Printers & scanners. Omit `PRINT_QUEUE` to use the Windows default.

## Payment
Set `UPI_ID` and `UPI_NAME` in `backend/.env`. UPI receipt is verified manually by the admin.

## Important limitations / production checklist
- This is an implementation starter; test every flow with test payments and a non-critical print before live use.
- Configure HTTPS, exact CORS origin, strong secrets, backups, monitoring, file retention/deletion, privacy notice, refund workflow and payment reconciliation before production.
- The agent uses Windows printer defaults for colour/duplex. Those settings vary by printer driver.
- Physical printing cannot be made perfectly exactly-once across sudden power loss; inspect an interrupted job before retrying.
- For internet-hosted backend, the shop agent must use the public HTTPS API URL in `QRPRINT_API`, and the backend must be reachable from the agent. Never expose printer ports to the internet.


## Customer payment workflow
1. Customer uploads PDF and receives a bill before submitting an order.
2. Customer selects UPI or Cash. UPI customer pays the displayed dynamic UPI QR and enters the UTR; Cash customer selects pay-at-shop.
3. Submitted orders appear in Admin as Awaiting approval. Verify UPI UTR or receive cash, then click Approve.
4. After approval, the order becomes Ready to print. Admin clicks Print now to send it to the local print agent.

UPI QR payment is manual verification; this project does not receive automatic bank confirmation. Never approve a UPI order until you verify the credit in your own UPI/bank app.

## Deploy to Render

The root `render.yaml` defines three services:

| Service | Root directory | Build command | Start / publish |
| --- | --- | --- | --- |
| Backend Web Service | `backend` | `npm install` | `npm start` |
| Admin Static Site | `frontend/admin` | none | `.` |
| Customer Static Site | `frontend/customer` | none | `.` |

Deploy the Blueprint, then set the backend's `MONGODB_URI`, `ADMIN_USERNAME`,
`ADMIN_PASSWORD`, and `PRINT_AGENT_TOKEN` in Render. The password must be at least
12 characters; the agent token must be a unique random value of at least 32 characters.
Do not use the placeholders in `backend/.env.example`.

The Blueprint uses service names `sonu-cyber-qr-print-api`,
`sonu-cyber-qr-print-admin`, and `sonu-cyber-qr-print-customer`. The two frontends are
configured to call `sonu-cyber-qr-print-api.onrender.com/api`; the backend CORS
allowlist and `SHOP_PUBLIC_URL` use the corresponding frontend service URLs. If Render
requires different service names, update both frontend `config.js` API URLs and the
backend's `FRONTEND_ORIGIN` / `SHOP_PUBLIC_URL` values to match.

The backend Blueprint attaches a 1 GB persistent disk at `/var/data` and stores uploads
under `/var/data/private-uploads`, so print files survive backend restarts and deploys.
Render persistent disks require a paid Web Service plan; review Render's current pricing
before deploying. Connect a MongoDB service (for example MongoDB Atlas) and set its
connection string as `MONGODB_URI`; URL-encode special characters in credentials.

Also set `UPI_ID` and `UPI_NAME` if accepting UPI. `FRONTEND_ORIGIN` must contain the
exact admin and customer site origins, separated by a comma. Render supplies `PORT`.
Check `GET https://<backend-host>/api/health` after deploy.

### Connect the Windows print agent to Render

Run the print agent only on the shop's Windows PC, not on Render. In a PowerShell window:

```powershell
cd print-agent
npm ci
$env:QRPRINT_API="https://sonu-cyber-print-api.onrender.com/api"
$env:PRINT_AGENT_TOKEN = Read-Host "Enter the Render PRINT_AGENT_TOKEN"
$env:PRINT_QUEUE="<exact Windows printer queue name>"
npm start
```

For local development use `http://localhost:8080/api`. The remote connection must use
HTTPS. Keep `PRINT_AGENT_TOKEN` private; never include it in frontend files or Git.


## Personal shop UI and reliability update

The current release remains a **single-shop Sonu Cyber Cafe installation**. It does not include Super Admin, SaaS registration, subscriptions, or multi-tenant functionality.

- Admin dashboard now uses the configured production API base URL, includes order search/status filters, and refreshes dashboard/order data every 10 seconds without reloading the page.
- Auto-refresh pauses while the browser tab is hidden and resumes when it becomes active.
- Customer and admin pages use a consistent responsive visual system.
- Legacy, unreferenced admin sync and customer scripts were removed so they cannot be mistaken for active application entry points.
- Print Agent uses bounded exponential backoff when the backend is unreachable and handles shutdown signals.
- Backend CORS now relies on exact configured frontend origins plus local development origins. On Render, `FRONTEND_ORIGIN` must contain both exact HTTPS origins separated by a comma.

### Render environment values

Set these in the backend Web Service (do not put secrets in frontend Static Sites):

- `FRONTEND_ORIGIN=https://sonu-cyber-print.onrender.com,https://sonu-cyber-admin.onrender.com`
- `SHOP_PUBLIC_URL=https://sonu-cyber-print.onrender.com/`
- `SHOP_NAME=Sonu Cyber Cafe`
- `MONGODB_URI` = your existing MongoDB Atlas connection string
- `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `PRINT_AGENT_TOKEN` = your existing private values
- `UPI_ID`, `UPI_NAME` = your shop's UPI details
- `UPLOAD_DIR=/var/data/private-uploads` only if a persistent disk is mounted at `/var/data`; otherwise configure a persistent storage solution before relying on uploaded files across deploys.

After changing frontend files, push the commit and wait for both Render Static Sites to deploy. Use a hard refresh (`Ctrl+Shift+R`) after deployment.

### Important production notes

- This update has been syntax-checked, but it has not been tested against your live Render services, MongoDB data, UPI account, or physical printer from this environment.
- The Windows printer driver's default colour/duplex settings still control colour and double-sided output. The agent does not yet dynamically switch driver settings for each job.
- Manual UPI verification is intentional. Never approve a payment based only on a screenshot or customer-entered UTR.
- Do not deploy until the existing MongoDB database and uploaded PDFs have a backup.
- Keep `backend/.env`, MongoDB credentials, admin password, and print-agent token private.


## Sonu Cyber Cafe feature update (November 2026)

Customer portal now includes a browser PDF preview, page-range selection, paper size, orientation, print type, single/double-sided preference, copies, customer name/mobile, live quote, fixed UPI QR image (`frontend/customer/payment-qr.png`), UTR submission, order ID, delivery-time estimate and browser-local order history/status tracking. The supplied Sonu Kumar QR image is used as-is; customers must enter the exact quoted amount in their UPI app. UTR submission is **not** automatic payment confirmation: the admin must verify the transaction in the bank/UPI app.

Admin portal includes four KPI cards (today revenue, total orders, pending orders and completed orders), pending revenue, customer contact details, UTR, PDF download, approve/reject/cancel actions, print queue prioritisation, pricing management and daily CSV report. The order table also serves as print history. The dashboard refreshes automatically.

Print preferences (paper size, orientation, colour and duplex) are sent to the Windows print agent. Actual output still depends on the installed printer driver supporting those options. The delivery estimate is informational and can vary with the shop queue.
