# Node.js Windows Local Print Agent

Install Node.js 20+ on the shop Windows PC. Install the printer driver and verify a Windows test page.

```powershell
cd print-agent
npm ci
$env:QRPRINT_API="https://sonu-cyber-qr-print-api.onrender.com/api"
$env:PRINT_AGENT_TOKEN = Read-Host "Enter the backend PRINT_AGENT_TOKEN"
$env:PRINT_QUEUE="Canon G2030 series"
npm start
```

For local development set `QRPRINT_API` to `http://localhost:8080/api`. The agent requires
HTTPS for non-local API URLs and refuses placeholder/short tokens. Keep the token private;
configure the same unique 32+ character token as `PRINT_AGENT_TOKEN` in the backend and the
local agent environment. The agent polls the backend, downloads authorized jobs and prints
through `pdf-to-printer` (SumatraPDF). If the printer queue name is uncertain, omit
`PRINT_QUEUE` to use the Windows default printer.

Colour and duplex are controlled by the installed driver defaults; the agent does not guarantee per-job colour/duplex switching for every printer. Test page ranges, copies, paper size and driver preferences before production. A physical print interrupted by power loss can be ambiguous; inspect output before retrying.
