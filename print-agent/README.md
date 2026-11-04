# Node.js Windows Local Print Agent

Install Node.js 20+ on the shop Windows PC. Install the printer driver and verify a Windows test page.

```powershell
cd print-agent
npm install
$env:QRPRINT_API="http://localhost:8080/api"
$env:PRINT_AGENT_TOKEN="same-token-as-backend"
$env:PRINT_QUEUE="Canon G2030 series"
npm start
```

The agent polls the backend, downloads authorized paid jobs and prints with the installed Windows printer through `pdf-to-printer` (SumatraPDF). If the printer queue name is uncertain, omit `PRINT_QUEUE` to use the Windows default printer.

Colour and duplex are controlled by the installed driver defaults; the agent does not guarantee per-job colour/duplex switching for every printer. Test page ranges, copies, paper size and driver preferences before production. A physical print interrupted by power loss can be ambiguous; inspect output before retrying.
