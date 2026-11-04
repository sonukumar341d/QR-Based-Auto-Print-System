const axios = require('axios');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { print } = require('pdf-to-printer');
const API = (process.env.QRPRINT_API || 'http://localhost:8080/api').replace(/\/$/, '');
const TOKEN = process.env.PRINT_AGENT_TOKEN || 'CHANGE_THIS';
const PRINTER = process.env.PRINT_QUEUE || undefined;
const headers = { 'X-Agent-Token': TOKEN };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function once() {
  const { data } = await axios.get(`${API}/agent/jobs/next`, { headers, timeout: 20000 });
  if (!data.available) return;
  const jobId = data.jobId;
  const file = path.join(os.tmpdir(), `qrprint-${jobId}.pdf`);
  let success = false,
    message = '';
  try {
    const response = await axios.get(`${API}/agent/jobs/${jobId}/file`, {
      headers,
      responseType: 'arraybuffer',
      timeout: 120000,
    });
    fs.writeFileSync(file, response.data);
    const options = { copies: Math.max(1, Math.min(50, Number(data.copies) || 1)) };
    if (PRINTER) options.printer = PRINTER;
    if (data.pageRange && data.pageRange !== 'ALL') options.pages = data.pageRange;
    // The Windows printer driver's defaults control colour and duplex options.
    await print(file, options);
    success = true;
    console.log(`Printed order ${data.orderId}`);
  } catch (err) {
    message = err.response?.data?.message || err.message || 'Print failed';
    console.error(`Print job ${jobId} failed: ${message}`);
  } finally {
    try {
      await axios.post(
        `${API}/agent/jobs/${jobId}/result`,
        { success, message },
        { headers, timeout: 20000 },
      );
    } catch (e) {
      console.error('Could not report print result:', e.message);
    }
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch {}
  }
}
async function main() {
  console.log(`QR Print Local Agent running. API=${API}`);
  for (;;) {
    try {
      await once();
    } catch (e) {
      console.error('Agent connection error:', e.response?.data || e.message);
    }
    await sleep(5000);
  }
}
main();
