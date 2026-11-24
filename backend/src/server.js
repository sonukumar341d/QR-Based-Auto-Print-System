const fs = require('fs');
const path = require('path');
const backendEnv = path.resolve(__dirname, '../.env');
const rootEnv = path.resolve(__dirname, '../../.env');
require('dotenv').config({ path: fs.existsSync(backendEnv) ? backendEnv : rootEnv });
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const cfg = require('./config');
const { PrintOrder, PrintJob, Pricing } = require('./models');
const { adminAuth, agentAuth } = require('./security');
const svc = require('./services');

const app = express();
app.disable('x-powered-by');

const allowedOrigins = [...new Set([
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  ...(cfg.frontendOrigins || []),
])];

const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin.replace(/\/+$/, ''))) {
      return callback(null, true);
    }
    console.error('CORS BLOCKED:', origin);
    return callback(null, false);
  },
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Agent-Token'],
  optionsSuccessStatus: 204,
  maxAge: 86400,
};

app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(express.json({ limit: '1mb' }));
app.use(
  rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: cfg.maxFileMb * 1024 * 1024, files: 1 },
});
const api = express.Router();

api.get('/health', (req, res) => res.json({ ok: true, service: 'qr-auto-print-node' }));
api.get('/public/config', (req, res) =>
  res.json({
    shopName: cfg.shopName,
    upiId: cfg.upiId,
    upiName: cfg.upiName,
    shopUrl: cfg.shopPublicUrl,
  }),
);
api.get('/public/qr.png', async (req, res, next) => {
  try {
    res.type('png').send(await svc.qrPng());
  } catch (error) {
    next(error);
  }
});
api.get('/public/upi-qr', async (req, res, next) => {
  try {
    res.type('png').send(await svc.upiQrPng(req.query.amount, req.query.orderId));
  } catch (error) {
    next(error);
  }
});
api.post('/orders/quote', upload.single('file'), async (req, res, next) => {
  try {
    res.json(await svc.createQuote(req.file, req.body));
  } catch (error) {
    next(error);
  }
});
api.get('/orders/:id', async (req, res, next) => {
  try {
    const order = await PrintOrder.findOne({
      $or: [{ orderCode: req.params.id.toUpperCase() }, ...(mongoose.Types.ObjectId.isValid(req.params.id) ? [{ _id: req.params.id }] : [])],
      deletedAt: { $exists: false }
    }).select(
      '-storedName -razorpayPaymentId -razorpayOrderId',
    );
    if (!order) return res.status(404).json({ message: 'Order not found' });
    res.json({
      orderId: order.orderCode || order.id,
      paymentStatus: order.paymentStatus,
      printStatus: order.printStatus,
      amount: order.amount,
      filename: order.filename,
      // New fields for customer tracking
      estimatedPrintTime: order.estimatedPrintTime,
      estimatedCompletionAt: order.estimatedCompletionAt,
      queuePosition: order.queuePosition,
      refundRequested: order.refundRequested,
      refundStatus: order.refundStatus,
      refundAmount: order.refundAmount,
    });
  } catch (error) {
    next(error);
  }
});
api.post('/orders/submit/:id', async (req, res, next) => {
  try {
    res.json(await svc.submitOrder(req.params.id, req.body));
  } catch (error) {
    next(error);
  }
});

api.post('/orders/:id/refund-request', async (req, res, next) => {
  try {
    const order = await PrintOrder.findOne({
      $or: [{ orderCode: req.params.id.toUpperCase() }, ...(mongoose.Types.ObjectId.isValid(req.params.id) ? [{ _id: req.params.id }] : [])],
      deletedAt: { $exists: false }
    });
    if (!order) return res.sendStatus(404);

    const paid = ['PAID','CASH_PAID'].includes(order.paymentStatus);
    const refundableStatuses = ['REJECTED','CANCELLED','PRINT_FAILED','AWAITING_APPROVAL'];
    if (!paid || !refundableStatuses.includes(order.printStatus)) {
      return res.status(400).json({message:'Order is not eligible for refund.'});
    }
    if (order.refundRequested) {
      return res.status(400).json({message:'Refund already requested.'});
    }

    order.refundRequested = true;
    order.refundRequestedAt = new Date();
    order.refundReason = String(req.body.reason || '').slice(0, 500);
    order.refundStatus = 'REQUESTED';
    order.refundAmount = order.amount;
    await order.save();

    res.json({ok:true,message:'Refund request submitted. Admin will review.'});
  } catch (error) {
    next(error);
  }
});

const agent = express.Router();
agent.use(agentAuth);
agent.get('/jobs/next', async (req, res, next) => {
  try {
    const job = await PrintJob.findOneAndUpdate(
      { status: 'QUEUED' },
      {
        $set: { status: 'PRINTING', claimedAt: new Date(), claimedBy: 'local-agent', startedAt: new Date() },
        $inc: { attempts: 1 },
      },
      { new: true, sort: { createdAt: 1 } },
    );
    if (!job) return res.json({ available: false });

    const order = await PrintOrder.findById(job.orderId);
    if (!order) {
      job.status = 'FAILED';
      job.completedAt = new Date();
      await job.save();
      return res.json({ available: false });
    }

    order.printStatus = 'PRINTING';
    await order.save();
    res.json({
      available: true,
      jobId: String(job._id),
      orderId: String(order._id),
      copies: order.copies,
      printType: order.printType,
      sides: order.sides,
      pageSize: order.pageSize || 'A4',
      orientation: order.orientation || 'PORTRAIT',
      pageRange: order.pageRange,
    });
  } catch (error) {
    next(error);
  }
});
agent.get('/jobs/:id/file', async (req, res, next) => {
  try {
    const job = await PrintJob.findById(req.params.id);
    if (!job || job.status !== 'PRINTING') {
      return res.status(404).json({ message: 'Active print job not found' });
    }
    const order = await PrintOrder.findById(job.orderId);
    if (!order) return res.sendStatus(404);

    const file = path.join(cfg.uploadDir, order.storedName);
    if (!fs.existsSync(file)) return res.sendStatus(404);
    res.type('pdf').download(file, 'print.pdf');
  } catch (error) {
    next(error);
  }
});
agent.post('/jobs/:id/result', async (req, res, next) => {
  try {
    const job = await PrintJob.findById(req.params.id);
    if (!job) return res.sendStatus(404);
    if (job.status === 'PRINTED') return res.json({ updated: true, duplicate: true });

    const order = await PrintOrder.findById(job.orderId);
    const success = req.body.success === true;
    const now = new Date();
    job.status = success ? 'PRINTED' : 'FAILED';
    job.completedAt = now;
    if (job.startedAt) {
      job.actualDuration = Math.round((now - job.startedAt) / 60000); // minutes
    }
    await job.save();
    if (order) {
      order.printStatus = success ? 'PRINTED' : 'PRINT_FAILED';
      order.failureReason = String(req.body.message || '').slice(0, 500);
      if (success) order.printedAt = now;
      await order.save();

      // Update queue positions after job completes
      const queuedOrders = await PrintOrder.find({ printStatus: 'QUEUED', deletedAt: { $exists: false } }).sort({ createdAt: 1 });
      for (let i = 0; i < queuedOrders.length; i++) {
        queuedOrders[i].queuePosition = i + 1;
        await queuedOrders[i].save();
      }
    }
    res.json({ updated: true });
  } catch (error) {
    next(error);
  }
});
api.use('/agent', agent);

const admin = express.Router();
admin.use(adminAuth);
admin.get('/dashboard', async (req, res, next) => {
  try {
    const start = new Date(); start.setHours(0,0,0,0);
    const baseQuery = { customerSubmitted: true, deletedAt: { $exists: false } };
    const [totalOrders, pending, failed, completed, paid, todayPaid, pendingRevenue] = await Promise.all([
      PrintOrder.countDocuments(baseQuery),
      PrintOrder.countDocuments({ ...baseQuery, printStatus: 'AWAITING_APPROVAL' }),
      PrintOrder.countDocuments({ ...baseQuery, printStatus: 'PRINT_FAILED' }),
      PrintOrder.countDocuments({ ...baseQuery, printStatus: 'PRINTED' }),
      PrintOrder.aggregate([{ $match: { ...baseQuery, paymentStatus: { $in: ['PAID', 'CASH_PAID'] } } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
      PrintOrder.aggregate([{ $match: { ...baseQuery, paymentStatus: { $in: ['PAID', 'CASH_PAID'] }, paidAt: { $gte: start } } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
      PrintOrder.aggregate([{ $match: { ...baseQuery, paymentStatus: { $in: ['UPI_PENDING','CASH_PENDING'] } } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
    ]);
    res.json({ totalOrders, pending, failed, completed, revenueRecent: paid[0]?.total || 0, todayRevenue: todayPaid[0]?.total || 0, pendingRevenue: pendingRevenue[0]?.total || 0 });
  } catch (error) {
    next(error);
  }
});
admin.get('/orders', async (req, res, next) => {
  try {
    const includeDeleted = req.query.includeDeleted === 'true';
    const query = { customerSubmitted: true };
    if (!includeDeleted) query.deletedAt = { $exists: false };
    res.json(
      await PrintOrder.find(query)
        .sort({ createdAt: -1 })
        .limit(500)
        .select('-storedName -razorpayPaymentId -razorpayOrderId'),
    );
  } catch (error) {
    next(error);
  }
});
admin.post('/orders/:id/approve', async (req, res, next) => {
  try {
    const order = await PrintOrder.findOne({ _id: req.params.id, deletedAt: { $exists: false } });
    if (!order) return res.sendStatus(404);
    const updated = await svc.approveOrder(req.params.id);
    res.json({ ok: true, paymentStatus: updated.paymentStatus, printStatus: updated.printStatus });
  } catch (error) {
    next(error);
  }
});
admin.post('/orders/:id/print', async (req, res, next) => {
  try {
    const order = await PrintOrder.findOne({ _id: req.params.id, deletedAt: { $exists: false } });
    if (!order) return res.sendStatus(404);
    const updated = await svc.queueManualPrint(req.params.id);

    // Update queue position for all queued orders
    const queuedOrders = await PrintOrder.find({ printStatus: 'QUEUED', deletedAt: { $exists: false } }).sort({ createdAt: 1 });
    for (let i = 0; i < queuedOrders.length; i++) {
      queuedOrders[i].queuePosition = i + 1;
      await queuedOrders[i].save();
    }

    res.json({
      ok: true,
      message: 'Print job added to the queue.',
      printStatus: updated.printStatus,
      queuePosition: updated.queuePosition,
    });
  } catch (error) {
    next(error);
  }
});
admin.get('/orders/:id/file', async (req, res, next) => {
  try { const order = await PrintOrder.findOne({ _id: req.params.id, deletedAt: { $exists: false } }); if (!order) return res.sendStatus(404); const file = path.join(cfg.uploadDir, order.storedName); if (!fs.existsSync(file)) return res.sendStatus(404); res.download(file, order.filename || 'document.pdf'); } catch (error) { next(error); }
});
admin.post('/orders/:id/reject', async (req, res, next) => {
  try { const order = await PrintOrder.findOne({ _id: req.params.id, deletedAt: { $exists: false } }); if (!order) return res.sendStatus(404); if (order.printStatus === 'PRINTED') return res.status(400).json({message:'Printed orders cannot be rejected.'}); order.paymentStatus='REJECTED'; order.printStatus='REJECTED'; await order.save(); await PrintJob.deleteOne({orderId:order._id}); res.json({ok:true,message:'Order rejected.'}); } catch(error) { next(error); }
});
admin.post('/orders/:id/cancel', async (req, res, next) => {
  try { const order = await PrintOrder.findOne({ _id: req.params.id, deletedAt: { $exists: false } }); if (!order) return res.sendStatus(404); if (order.printStatus === 'PRINTED') return res.status(400).json({message:'Printed orders cannot be cancelled.'}); order.printStatus='CANCELLED'; await order.save(); await PrintJob.deleteOne({orderId:order._id}); res.json({ok:true,message:'Order cancelled.'}); } catch(error) { next(error); }
});

admin.post('/orders/:id/refund', async (req, res, next) => {
  try {
    const order = await PrintOrder.findById(req.params.id);
    if (!order) return res.sendStatus(404);

    const paid = ['PAID','CASH_PAID'].includes(order.paymentStatus);
    const refundableStatuses = ['REJECTED','CANCELLED','PRINT_FAILED','AWAITING_APPROVAL'];
    if (!paid || !refundableStatuses.includes(order.printStatus)) {
      return res.status(400).json({message:'Order is not eligible for refund. Must be paid and rejected/cancelled/failed/awaiting approval.'});
    }

    if (order.refundRequested) {
      return res.status(400).json({message:'Refund already requested for this order.'});
    }

    order.refundRequested = true;
    order.refundRequestedAt = new Date();
    order.refundReason = String(req.body.reason || '').slice(0, 500);
    order.refundStatus = 'REQUESTED';
    order.refundAmount = order.amount;
    await order.save();

    res.json({ok:true,message:'Refund request submitted for admin approval.'});
  } catch(error) { next(error); }
});

admin.delete('/orders/clear-all', async (req, res, next) => {
  try {
    const now = new Date();
    await PrintOrder.updateMany(
      { deletedAt: { $exists: false } },
      { $set: { deletedAt: now, deletedBy: 'admin-bulk', deleteReason: 'Bulk delete via admin dashboard' } }
    );
    await PrintJob.updateMany(
      { deletedAt: { $exists: false } },
      { $set: { deletedAt: now, deletedBy: 'admin-bulk', deleteReason: 'Bulk delete via admin dashboard' } }
    );
    res.json({ok:true,message:'All orders soft-deleted (marked as deleted).'});
  } catch(error) { next(error); }
});

admin.get('/pricing', async (req, res, next) => {
  try {
    res.json(await svc.getPricing());
  } catch (error) {
    next(error);
  }
});
admin.put('/pricing', async (req, res, next) => {
  try {
    const { bw, color, minimum } = req.body;
    if (
      [bw, color, minimum].some(
        (value) =>
          value == null ||
          String(value).trim() === '' ||
          !Number.isFinite(Number(value)) ||
          Number(value) < 0,
      )
    ) {
      return res.status(400).json({ message: 'Prices must be non-negative numbers' });
    }

    const pricing = await Pricing.findByIdAndUpdate(
      'default',
      { _id: 'default', bw: Number(bw), color: Number(color), minimum: Number(minimum) },
      { upsert: true, new: true },
    );
    res.json(pricing);
  } catch (error) {
    next(error);
  }
});
admin.get('/printers', (req, res) =>
  res.json({
    message:
      'Printer discovery is performed on the Windows Local Print Agent. Set PRINT_QUEUE to the exact Windows queue name.',
  }),
);
api.use('/admin', admin);

app.use('/api', api);
app.use((error, req, res, next) => {
  console.error(error);
  if (error instanceof multer.MulterError) {
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ message: error.message || 'Invalid upload.' });
  }

  const status =
    Number.isInteger(error.status) && error.status >= 400 && error.status < 600
      ? error.status
      : 500;
  res.status(status).json({ message: status === 500 ? 'Internal server error.' : error.message });
});

function validateConfig() {
  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }
  if (!Number.isFinite(cfg.maxFileMb) || cfg.maxFileMb <= 0) {
    throw new Error('MAX_FILE_MB must be a positive number.');
  }
  if (cfg.production) {
    const required = ['MONGODB_URI', 'ADMIN_USERNAME', 'ADMIN_PASSWORD', 'PRINT_AGENT_TOKEN'];
    const missing = required.filter((name) => !process.env[name]);
    if (missing.length) {
      throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
    }
    if (
      cfg.adminPassword === 'CHANGE_THIS' ||
      cfg.adminPassword.startsWith('REPLACE_WITH_') ||
      cfg.adminPassword.length < 12
    ) {
      throw new Error('ADMIN_PASSWORD must be a unique password with at least 12 characters.');
    }
    if (
      cfg.agentToken === 'CHANGE_THIS' ||
      cfg.agentToken.startsWith('REPLACE_WITH_') ||
      cfg.agentToken.length < 32
    ) {
      throw new Error('PRINT_AGENT_TOKEN must be a unique token with at least 32 characters.');
    }
    const deployedOrigins = (process.env.FRONTEND_ORIGIN || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (
      deployedOrigins.length < 2 ||
      deployedOrigins.some((origin) => !origin.startsWith('https://'))
    ) {
      throw new Error(
        'Set FRONTEND_ORIGIN to both deployed HTTPS frontend origins (Customer and Admin), separated by commas.',
      );
    }
  }
}

async function start() {
  validateConfig();
  await fs.promises.mkdir(cfg.uploadDir, { recursive: true });
  await mongoose.connect(cfg.mongoUri);
  app.listen(cfg.port, '0.0.0.0', () =>
    console.log(`QR Auto Print API listening on 0.0.0.0:${cfg.port}`),
  );
}

start().catch((error) => {
  console.error('Startup failed:', error);
  if (error.name === 'MongoServerError' && error.code === 8000) {
    console.error(
      'MongoDB authentication failed. Check MONGODB_URI username/password and URL-encode any special characters in the password.',
    );
  }
  process.exit(1);
});
