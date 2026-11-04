const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PDFDocument } = require('pdf-lib');
const QRCode = require('qrcode');
const cfg = require('./config');
const { PrintOrder, PrintJob, Pricing } = require('./models');
const { hmac, safeEqual } = require('./security');

async function getPricing() {
  let p = await Pricing.findById('default');
  if (!p)
    p = await Pricing.create({
      _id: 'default',
      bw: cfg.priceBw,
      color: cfg.priceColor,
      minimum: cfg.minOrder,
    });
  return p;
}
function countRange(range, total) {
  if (!range || range.trim().toUpperCase() === 'ALL') return total;
  const seen = new Set();
  for (const raw of range.split(',')) {
    const part = raw.trim();
    if (!part) continue;
    const m = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) throw new Error('Invalid page range. Example: 1-3,5');
    const a = Number(m[1]),
      b = Number(m[2] || m[1]);
    if (a < 1 || b < a || b > total) throw new Error('Page range is outside the PDF page count.');
    for (let n = a; n <= b; n++) seen.add(n);
  }
  if (!seen.size) throw new Error('No pages selected.');
  return seen.size;
}
async function createQuote(file, opts) {
  if (!file) throw new Error('Please upload a PDF file.');
  if (file.mimetype !== 'application/pdf' && !file.originalname.toLowerCase().endsWith('.pdf'))
    throw new Error('Only PDF files are accepted.');
  let pdf;
  try {
    pdf = await PDFDocument.load(file.buffer, { ignoreEncryption: false });
  } catch {
    throw new Error('Invalid, corrupted or password-protected PDF.');
  }
  const total = pdf.getPageCount();
  if (total < 1) throw new Error('PDF has no pages.');
  const selected = countRange(opts.pageRange, total);
  const copies = Math.max(1, Math.min(50, Number.parseInt(opts.copies || '1', 10) || 1));
  const sides = opts.sides === 'DOUBLE' ? 'DOUBLE' : 'SINGLE';
  const type = opts.type === 'COLOR' ? 'COLOR' : 'BW';
  const pricing = await getPricing();
  const rate = type === 'COLOR' ? pricing.color : pricing.bw;
  const impressions = Math.ceil(selected * (sides === 'DOUBLE' ? 0.5 : 1)) * copies;
  const amount = Math.max(pricing.minimum, impressions * rate);
  await fs.promises.mkdir(cfg.uploadDir, { recursive: true });
  const storedName = crypto.randomUUID() + '.pdf';
  await fs.promises.writeFile(path.join(cfg.uploadDir, storedName), file.buffer, { flag: 'wx' });
  const order = await PrintOrder.create({
    filename: path.basename(file.originalname),
    storedName,
    printType: type,
    sides,
    pageRange: opts.pageRange || 'ALL',
    totalPages: total,
    selectedPages: selected,
    copies,
    printablePages: impressions,
    rate,
    amount,
  });
  return {
    orderId: String(order._id),
    filename: order.filename,
    totalPages: total,
    selectedPages: selected,
    copies,
    printType: type,
    sides,
    rate,
    amount,
  };
}
async function submitOrder(orderId, body) {
  const order = await PrintOrder.findById(orderId);
  if (!order) throw new Error('Order not found.');
  if (order.customerSubmitted) throw new Error('This order has already been submitted.');
  const method =
    body.paymentMethod === 'CASH' ? 'CASH' : body.paymentMethod === 'UPI' ? 'UPI' : null;
  if (!method) throw new Error('Please select UPI or Cash.');
  const utr = String(body.utr || '').trim();
  if (method === 'UPI' && utr.length < 6)
    throw new Error('After completing the UPI payment, enter a valid UTR / Transaction ID.');
  order.paymentMethod = method;
  order.utr = method === 'UPI' ? utr : '';
  order.customerSubmitted = true;
  order.paymentStatus = method === 'UPI' ? 'UPI_PENDING' : 'CASH_PENDING';
  order.printStatus = 'AWAITING_APPROVAL';
  await order.save();
  return {
    orderId: String(order._id),
    paymentStatus: order.paymentStatus,
    printStatus: order.printStatus,
    message: 'Order submitted to the shop admin. Printing will begin after approval.',
  };
}
async function queuePrintJob(orderId) {
  await PrintJob.updateOne(
    { orderId },
    { $set: { status: 'QUEUED', claimedAt: null, completedAt: null }, $setOnInsert: { orderId } },
    { upsert: true },
  );
}
async function approveOrder(orderId) {
  const order = await PrintOrder.findById(orderId);
  if (!order) throw new Error('Order not found.');
  if (!order.customerSubmitted || !['UPI_PENDING', 'CASH_PENDING'].includes(order.paymentStatus))
    throw new Error('This order is not awaiting approval.');
  const isUpi = order.paymentMethod === 'UPI';
  order.paymentStatus = isUpi ? 'PAID' : 'CASH_PAID';
  order.paidAt = new Date();
  order.printStatus = 'READY_TO_PRINT';
  await order.save();
  if (isUpi) {
    await queuePrintJob(order._id);
    await PrintOrder.updateOne(
      { _id: order._id, printStatus: 'READY_TO_PRINT' },
      { $set: { printStatus: 'QUEUED' } },
    );
    return PrintOrder.findById(order._id);
  }
  return order;
}
async function queueManualPrint(orderId) {
  const order = await PrintOrder.findById(orderId);
  if (!order) throw new Error('Order not found.');
  if (!['PAID', 'CASH_PAID'].includes(order.paymentStatus))
    throw new Error('Approve the payment or confirm cash payment before printing.');
  if (order.printStatus === 'PRINTING' || order.printStatus === 'PRINTED')
    throw new Error('This order is already printing or has been printed.');
  order.printStatus = 'QUEUED';
  await order.save();
  await queuePrintJob(order._id);
  return order;
}
async function qrPng() {
  return QRCode.toBuffer(cfg.shopPublicUrl, { type: 'png', width: 600, margin: 2 });
}
async function upiQrPng(amount, orderId) {
  if (!cfg.upiId) throw new Error('Shop UPI ID is not configured.');
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new Error('Valid amount is required.');
  const params = new URLSearchParams({
    pa: cfg.upiId,
    pn: cfg.upiName,
    am: value.toFixed(2),
    cu: 'INR',
    tn: `Print order ${String(orderId || '').slice(0, 24)}`,
  });
  return QRCode.toBuffer(`upi://pay?${params.toString()}`, { type: 'png', width: 420, margin: 2 });
}
module.exports = {
  getPricing,
  countRange,
  createQuote,
  submitOrder,
  approveOrder,
  queueManualPrint,
  qrPng,
  upiQrPng,
};
