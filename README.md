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
$env:PRINT_AGENT_TOKEN="same-token-as-backend"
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
