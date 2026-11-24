const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema(
  {
    orderCode: { type: String, unique: true, sparse: true, index: true },
    filename: { type: String, required: true },
    customerName: { type: String, default: '' },
    customerMobile: { type: String, default: '' },
    pageSize: { type: String, default: 'A4' },
    storedName: { type: String, required: true },
    printType: { type: String, enum: ['BW', 'COLOR'], default: 'BW' },
    sides: { type: String, enum: ['SINGLE', 'DOUBLE'], default: 'SINGLE' },
    orientation: { type: String, default: 'PORTRAIT' },
    pageRange: { type: String, default: 'ALL' },
    totalPages: Number,
    selectedPages: Number,
    copies: Number,
    printablePages: Number,
    rate: Number,
    amount: Number,
    paymentMethod: { type: String, enum: ['UPI', 'CASH'], default: null },
    utr: String,
    customerSubmitted: { type: Boolean, default: false },
    paymentStatus: {
      type: String,
      enum: ['NOT_SUBMITTED', 'UPI_PENDING', 'CASH_PENDING', 'PAID', 'CASH_PAID', 'REJECTED'],
      default: 'NOT_SUBMITTED',
    },
    printStatus: {
      type: String,
      enum: [
        'QUOTE_READY',
        'AWAITING_APPROVAL',
        'READY_TO_PRINT',
        'QUEUED',
        'PRINTING',
        'PRINTED',
        'PRINT_FAILED',
        'CANCELLED',
        'REJECTED',
      ],
      default: 'QUOTE_READY',
    },
    razorpayOrderId: String,
    razorpayPaymentId: String,
    failureReason: String,
    createdAt: { type: Date, default: Date.now },
    paidAt: Date,
    printedAt: Date,

    // Refund tracking fields
    refundRequested: { type: Boolean, default: false },
    refundRequestedAt: Date,
    refundReason: String,
    refundStatus: { type: String, enum: ['REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSED'], default: null },
    refundAmount: Number,
    refundProcessedAt: Date,
    refundApprovedBy: String,

    // Time estimation fields
    estimatedPrintTime: Number, // in minutes
    estimatedCompletionAt: Date,
    queuePosition: Number,

    // Soft delete fields
    deletedAt: Date,
    deletedBy: String,
    deleteReason: String,
  },
  { timestamps: false },
);

const printJobSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintOrder', unique: true },
    status: { type: String, enum: ['QUEUED', 'PRINTING', 'PRINTED', 'FAILED'], default: 'QUEUED' },
    claimedBy: String,
    claimedAt: Date,
    completedAt: Date,
    attempts: { type: Number, default: 0 },

    // Time estimation fields
    estimatedDuration: Number, // in minutes
    actualDuration: Number, // in minutes
    startedAt: Date,
    printerSpeed: Number, // pages per minute
  },
  { timestamps: true },
);

const PrintOrder = mongoose.models.PrintOrder || mongoose.model('PrintOrder', orderSchema, 'printorders');
const PrintJob = mongoose.models.PrintJob || mongoose.model('PrintJob', printJobSchema);

module.exports = { Order: PrintOrder, PrintOrder, PrintJob };
