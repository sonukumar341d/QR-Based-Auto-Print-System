const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
const { PrintOrder, PrintJob } = require('../models/Order');
const cfg = require('../src/config');

// 1. Submit UTR with Duplicate-Check Protection
exports.submitUtr = async (req, res) => {
  const { id } = req.params;
  const { utr } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid Order ID format.' });
  }

  if (!utr || typeof utr !== 'string' || utr.trim().length < 8) {
    return res.status(400).json({
      success: false,
      message: 'A valid transaction UTR (minimum 8 digits) is required.'
    });
  }

  const cleanUtr = utr.trim();

  try {
    // Check if this UTR has already been used in another verified or pending order
    const existingUtr = await PrintOrder.findOne({
      _id: { $ne: id },
      utr: cleanUtr,
      paymentStatus: { $in: ['UPI_PENDING', 'PAID', 'CASH_PAID'] }
    });

    if (existingUtr) {
      return res.status(409).json({
        success: false,
        message: 'This UTR has already been submitted for another order. Please contact the cafe counter.'
      });
    }

    const order = await PrintOrder.findOneAndUpdate(
      {
        _id: id,
        paymentStatus: { $in: ['NOT_SUBMITTED', 'REJECTED'] }
      },
      {
        $set: {
          utr: cleanUtr,
          paymentMethod: 'UPI',
          customerSubmitted: true,
          paymentStatus: 'UPI_PENDING',
          printStatus: 'AWAITING_APPROVAL',
          failureReason: null
        }
      },
      { new: true }
    );

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order is either already verified or not eligible for payment submission.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'UTR submitted successfully. Awaiting counter confirmation.',
      order: {
        orderId: String(order._id),
        paymentStatus: order.paymentStatus,
        printStatus: order.printStatus,
        utr: order.utr
      }
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Database error updating payment status.',
      error: error.message
    });
  }
};

// 2. Admin Manual Payment Verification (Approves both UPI & Cash)
exports.verifyPayment = async (req, res) => {
  const { id } = req.params;
  const { approved, rejectionReason } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid Order ID format.' });
  }

  try {
    const order = await PrintOrder.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Target order record not found.' });
    }

    if (!order.customerSubmitted || !['UPI_PENDING', 'CASH_PENDING'].includes(order.paymentStatus)) {
      return res.status(409).json({
        success: false,
        message: 'Order is not awaiting payment approval.'
      });
    }

    const now = new Date();

    if (approved) {
      order.paymentStatus = order.paymentMethod === 'CASH' ? 'CASH_PAID' : 'PAID';
      order.paidAt = now;
      order.printStatus = 'QUEUED';
      order.failureReason = null;

      // Queue the print job for the Windows Print Agent (both UPI & Cash)
      await PrintJob.updateOne(
        { orderId: order._id },
        {
          $set: {
            status: 'QUEUED',
            claimedAt: null,
            claimedBy: null,
            completedAt: null,
            lastError: null
          },
          $setOnInsert: { orderId: order._id }
        },
        { upsert: true }
      );

      await order.save();
    } else {
      order.paymentStatus = 'REJECTED';
      order.printStatus = 'QUOTE_READY';
      order.customerSubmitted = false;
      order.paymentMethod = null;
      order.utr = '';
      order.failureReason = rejectionReason || 'Payment not credited at cafe counter';

      await order.save();
    }

    return res.status(200).json({
      success: true,
      message: approved ? 'Payment approved and print job queued.' : 'Payment rejected.',
      order
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to update payment verification status.',
      error: error.message
    });
  }
};

// 3. Agent Lock-and-Pull: Concurrency & Duplicate Printing Protected
exports.checkoutAgentJob = async (req, res) => {
  const { agentId } = req.body;
  const LOCK_EXPIRATION_MS = 4 * 60 * 1000; // 4-minute lock timeout for crashed agents

  try {
    const now = new Date();
    const lockThreshold = new Date(now.getTime() - LOCK_EXPIRATION_MS);

    // Only pick up jobs that are strictly QUEUED (or PRINTING but timed out/crashed)
    const job = await PrintJob.findOneAndUpdate(
      {
        $or: [
          { status: 'QUEUED' },
          { status: 'PRINTING', claimedAt: { $lt: lockThreshold } }
        ]
      },
      {
        $set: {
          status: 'PRINTING',
          claimedBy: agentId || 'WIN-AGENT-01',
          claimedAt: now
        },
        $inc: { attempts: 1 }
      },
      { sort: { createdAt: 1 }, new: true }
    );

    if (!job) {
      return res.status(200).json({ hasJob: false });
    }

    const order = await PrintOrder.findById(job.orderId);
    if (!order) {
      job.status = 'FAILED';
      job.lastError = 'Associated order file was deleted or not found.';
      job.completedAt = now;
      await job.save();
      return res.status(200).json({ hasJob: false });
    }

    const absoluteFilePath = path.join(cfg.uploadDir, order.storedName);

    // Verify physical file existence before dispatching to agent
    if (!fs.existsSync(absoluteFilePath)) {
      job.status = 'FAILED';
      job.lastError = 'Physical file missing from server upload directory.';
      job.completedAt = now;
      await job.save();

      order.printStatus = 'FAILED';
      order.failureReason = 'File not found on server.';
      await order.save();

      return res.status(200).json({ hasJob: false });
    }

    order.printStatus = 'PRINTING';
    await order.save();

    return res.status(200).json({
      hasJob: true,
      job: {
        orderId: String(order._id),
        jobId: String(job._id),
        copies: order.copies || 1,
        colorMode: order.printType === 'COLOR' ? 'color' : 'bw',
        sides: (order.sides || 'single').toLowerCase(),
        pageRange: order.pageRange || 'all',
        filePath: absoluteFilePath
      }
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Print queue acquisition failure.',
      error: error.message
    });
  }
};