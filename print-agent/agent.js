const axios = require('axios');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { URL } = require('url');
const { print } = require('pdf-to-printer');
const configuredApi = process.env.QRPRINT_API || 'http://localhost:8080/api';
const TOKEN = process.env.PRINT_AGENT_TOKEN;
const PRINTER = process.env.PRINT_QUEUE || undefined;
const apiUrl = new URL(configuredApi);
if (
  (apiUrl.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1'].includes(apiUrl.hostname)) ||
  apiUrl.username ||
  apiUrl.password
) {
  throw new Error('QRPRINT_API must use HTTPS except for a local development URL.');
}
if (!TOKEN || TOKEN === 'CHANGE_THIS' || TOKEN.startsWith('REPLACE_WITH_') || TOKEN.length < 32) {
  throw new Error(
    'Set PRINT_AGENT_TOKEN to the same unique token (at least 32 characters) as the backend.',
  );
}
const API = configuredApi.replace(/\/+$/, '');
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
    const options = { copies: Math.max(1, Math.min(50, Number(data.copies) || 1)), paperSize: data.pageSize || 'A4', orientation: String(data.orientation || 'PORTRAIT').toLowerCase(), monochrome: data.printType !== 'COLOR', duplex: data.sides === 'DOUBLE' };
    if (PRINTER) options.printer = PRINTER;
    if (data.pageRange && data.pageRange !== 'ALL') options.pages = data.pageRange;
    // The print agent passes the selected paper, orientation, colour and duplex preferences to the Windows print driver.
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
  let delay = 5000;
  let stopping = false;
  const stop = (signal) => {
    console.log(`\\n${signal} received. Stopping after the current operation.`);
    stopping = true;
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));

  while (!stopping) {
    try {
      await once();
      delay = 5000;
    } catch (e) {
      const status = e.response?.status ? `HTTP ${e.response.status}` : e.code || 'connection error';
      console.error(`Agent connection/job error (${status}):`, e.response?.data || e.message);
      delay = Math.min(Math.max(delay * 2, 5000), 60000);
    }
    if (!stopping) await sleep(delay);
  }
  console.log('QR Print Local Agent stopped.');
}
main().catch((error) => {
  console.error('Print agent stopped unexpectedly:', error);
  process.exitCode = 1;
});
