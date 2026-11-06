# Node.js Backend

Requires Node.js 20+ and MongoDB. From this directory:

```powershell
Copy-Item .env.example .env
# Replace the placeholder password and token; set UPI_ID if UPI payments are accepted.
npm install
npm run dev
```

The backend loads `backend/.env` when present; otherwise it loads the project-root `.env`.
`FRONTEND_ORIGIN` accepts a comma-separated list; include the exact browser origin
(for example, both `http://localhost:5500` and `http://127.0.0.1:5500` if you use either).
Start MongoDB before starting the API.

API: `http://localhost:8080/api`

The backend binds to `0.0.0.0` and uses Render's `PORT` when deployed. Set production
`MONGODB_URI`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `PRINT_AGENT_TOKEN`, and both exact
frontend origins. Production rejects missing or placeholder credentials.

Do not expose the upload directory publicly. Use HTTPS in deployment and keep production
secrets in Render environment variables, never in the repository.
