# Node.js Backend

Requires Node.js 20+ and MongoDB. From this directory:

```powershell
Copy-Item .env.example .env
# Edit .env: MongoDB URI, admin password, agent token, UPI_ID and UPI_NAME
npm install
npm run dev
```

The backend loads `backend/.env` when present; otherwise it loads the project-root `.env`.
`FRONTEND_ORIGIN` accepts a comma-separated list; include the exact browser origin
(for example, both `http://localhost:5500` and `http://127.0.0.1:5500` if you use either).
Start MongoDB before starting the API.

API: `http://localhost:8080/api`

Do not expose the upload directory publicly. Use HTTPS in deployment and change all default secrets.
