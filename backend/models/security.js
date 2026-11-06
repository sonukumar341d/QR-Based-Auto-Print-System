const fs = require('fs');
const rateLimit = require('express-rate-limit');

// Rate limiting for public file uploads
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { success: false, message: 'Upload limit exceeded. Please wait a few minutes.' },
  standardHeaders: true,
  legacyHeaders: false
});

// Rate limiting for UTR submissions to prevent brute-forcing transaction IDs
const utrSubmissionLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  message: { success: false, message: 'Too many payment submissions. Please wait.' }
});

// Rate limiting for admin authentication
const adminAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Too many login attempts. Access temporarily suspended.' }
});

// PDF Header Magic-Byte Verification (Checks for %PDF-)
const verifyPdfMagicBytes = (filePath) => {
  return new Promise((resolve, reject) => {
    const buffer = Buffer.alloc(5);
    fs.open(filePath, 'r', (err, fd) => {
      if (err) return reject(err);
      fs.read(fd, buffer, 0, 5, 0, (readErr) => {
        fs.close(fd, () => {});
        if (readErr) return reject(readErr);
        // %PDF- in ASCII hex is 25 50 44 46 2d
        const isPdf = buffer.toString('utf-8') === '%PDF-';
        resolve(isPdf);
      });
    });
  });
};

module.exports = {
  uploadLimiter,
  utrSubmissionLimiter,
  adminAuthLimiter,
  verifyPdfMagicBytes
};