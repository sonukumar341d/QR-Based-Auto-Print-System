const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PDFDocument } = require('pdf-lib');
const QRCode = require('qrcode');
const cfg = require('./config');
const { PrintOrder, PrintJob, Pricing } = require('./models');
const { hmac, safeEqual } = require('./security');

function clientError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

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
    if (!m) throw clientError('Invalid page range. Example: 1-3,5');
    const a = Number(m[1]),
      b = Number(m[2] || m[1]);
    if (a < 1 || b < a || b > total) throw clientError('Page range is outside the PDF page count.');
    for (let n = a; n <= b; n++) seen.add(n);
  }
  if (!seen.size) throw clientError('No pages selected.');
  return seen.size;
}
async function createQuote(file, opts) {
  if (!file) throw clientError('Please upload a PDF file.');
  if (file.mimetype !== 'application/pdf' && !file.originalname.toLowerCase().endsWith('.pdf'))
    throw clientError('Only PDF files are accepted.');
  let pdf;
  try {
    pdf = await PDFDocument.load(file.buffer, { ignoreEncryption: false });
  } catch {
    throw clientError('Invalid, corrupted or password-protected PDF.');
  }
  const total = pdf.getPageCount();
  if (total < 1) throw clientError('PDF has no pages.');
  const selected = countRange(opts.pageRange, total);
  const copies = Math.max(1, Math.min(50, Number.parseInt(opts.copies || '1', 10) || 1));
  const sides = opts.sides === 'DOUBLE' ? 'DOUBLE' : 'SINGLE';
  const pageSize = ['A4','A3','A5','LETTER','LEGAL'].includes(opts.pageSize) ? opts.pageSize : 'A4';
  const orientation = opts.orientation === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT';
  const type = opts.type === 'COLOR' ? 'COLOR' : 'BW';
  const pricing = await getPricing();
  const rate = type === 'COLOR' ? pricing.color : pricing.bw;
  const impressions = selected * copies;
  const amount = Math.max(pricing.minimum, impressions * rate);

  // Estimate print time: ~20 pages/min for BW, ~12 pages/min for COLOR (adjustable)
  const ppm = type === 'COLOR' ? 12 : 20;
  const estimatedPrintTime = Math.ceil(impressions / ppm); // minutes
  const estimatedCompletionAt = new Date(Date.now() + estimatedPrintTime * 60 * 1000);

  await fs.promises.mkdir(cfg.uploadDir, { recursive: true });
  const storedName = crypto.randomUUID() + '.pdf';
  const storedPath = path.join(cfg.uploadDir, storedName);
  await fs.promises.writeFile(storedPath, file.buffer, { flag: 'wx' });
  let order;
  try {
    const nextNumber = (await PrintOrder.countDocuments({})) + 1;
    const orderCode = `SP${String(nextNumber).padStart(3, '0')}`;
    order = await PrintOrder.create({
      orderCode,
      filename: path.basename(file.originalname),
      storedName,
      printType: type,
      sides,
      pageSize,
      orientation,
      pageRange: opts.pageRange || 'ALL',
      totalPages: total,
      selectedPages: selected,
      copies,
      printablePages: impressions,
      rate,
      amount,
      estimatedPrintTime,
      estimatedCompletionAt,
    });
  } catch (error) {
    await fs.promises.unlink(storedPath);
    throw error;
  }
  return {
    orderId: order.orderCode || String(order._id),
    filename: order.filename,
    totalPages: total,
    selectedPages: selected,
    copies,
    printType: type,
    sides,
    pageSize,
    orientation,
    rate,
    amount,
    estimatedPrintTime,
    estimatedCompletionAt,
  };
}
async function submitOrder(orderId, body) {
  const order = await PrintOrder.findOne({
  $or: [
    { orderCode: String(orderId).toUpperCase() },
    ...(require('mongoose').Types.ObjectId.isValid(orderId)
      ? [{ _id: orderId }]
      : [])
  ]
});
  if (!order) throw clientError('Order not found.', 404);
  if (order.customerSubmitted) throw clientError('This order has already been submitted.');
  const method =
    body.paymentMethod === 'CASH' ? 'CASH' : body.paymentMethod === 'UPI' ? 'UPI' : null;
  if (!method) throw clientError('Please select UPI or Cash.');
  const customerName = String(body.customerName || '').trim().slice(0, 80);
  const customerMobile = String(body.customerMobile || '').replace(/\D/g, '').slice(0, 10);
  if (!customerName || customerMobile.length !== 10) throw clientError('Enter customer name and valid 10-digit mobile number.');
  const utr = String(body.utr || '').trim();
  if (method === 'UPI' && utr.length < 6)
    throw clientError('After completing the UPI payment, enter a valid UTR / Transaction ID.');
  order.customerName = customerName;
  order.customerMobile = customerMobile;
  order.paymentMethod = method;
  order.utr = method === 'UPI' ? utr : '';
  order.customerSubmitted = true;
  order.paymentStatus = method === 'UPI' ? 'UPI_PENDING' : 'CASH_PENDING';
  order.printStatus = 'AWAITING_APPROVAL';
  await order.save();
  return {
    orderId: order.orderCode || String(order._id),
    paymentStatus: order.paymentStatus,
    printStatus: order.printStatus,
    message: 'Order submitted to the shop admin. Printing will begin after approval.',
  };
}
async function queuePrintJob(orderId) {
  const order = await PrintOrder.findById(orderId);
  const ppm = order?.printType === 'COLOR' ? 12 : 20;
  const estimatedDuration = order ? Math.ceil((order.printablePages || 0) / ppm) : 0;
  await PrintJob.updateOne(
    { orderId },
    {
      $set: {
        status: 'QUEUED',
        claimedAt: null,
        completedAt: null,
        estimatedDuration,
        printerSpeed: ppm
      },
      $setOnInsert: { orderId }
    },
    { upsert: true },
  );
}
async function approveOrder(orderId) {
  const order = await PrintOrder.findById(orderId);
  if (!order) throw clientError('Order not found.', 404);
  if (!order.customerSubmitted || !['UPI_PENDING', 'CASH_PENDING'].includes(order.paymentStatus))
    throw clientError('This order is not awaiting approval.');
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
  if (!order) throw clientError('Order not found.', 404);
  if (!['PAID', 'CASH_PAID'].includes(order.paymentStatus))
    throw clientError('Approve the payment or confirm cash payment before printing.');
  if (order.printStatus === 'PRINTING' || order.printStatus === 'PRINTED')
    throw clientError('This order is already printing or has been printed.');
  order.printStatus = 'QUEUED';
  await order.save();
  await queuePrintJob(order._id);

  // Update queue positions for all queued orders
  const queuedOrders = await PrintOrder.find({ printStatus: 'QUEUED' }).sort({ createdAt: 1 });
  for (let i = 0; i < queuedOrders.length; i++) {
    queuedOrders[i].queuePosition = i + 1;
    await queuedOrders[i].save();
  }

  return order;
}
async function qrPng() {
  return QRCode.toBuffer(cfg.shopPublicUrl, { type: 'png', width: 600, margin: 2 });
}
async function upiQrPng(amount, orderId) {
  if (!cfg.upiId) throw clientError('Shop UPI ID is not configured.', 503);
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw clientError('Valid amount is required.');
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
