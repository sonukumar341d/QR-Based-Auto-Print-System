// backend/utils/upiHelper.js

/**
 * Standard NPCI UPI URI Specification ke hisab se dynamic UPI URL generate karta hai
 * @param {Object} order - Order object jisme pricing.finalAmount aur orderId ho
 * @param {string} cafeUpiId - Shop ka UPI VPA (e.g. yourname@upi)
 * @param {string} [cafeName='Sonu Cyber Cafe'] - Merchant/Shop name
 * @returns {string} upi://pay URI string
 */
function generateUpiPaymentPayload(order, cafeUpiId, cafeName = 'Sonu Cyber Cafe') {
  if (!order || !order.pricing || typeof order.pricing.finalAmount !== 'number') {
    throw new Error('Valid order with pricing.finalAmount is required');
  }
  if (!cafeUpiId) {
    throw new Error('cafeUpiId is required to generate UPI payload');
  }

  const amount = Number(order.pricing.finalAmount).toFixed(2);
  const orderRef = order.orderId;

  const upiUrl = `upi://pay?pa=${encodeURIComponent(cafeUpiId)}&pn=${encodeURIComponent(cafeName)}&am=${amount}&cu=INR&tn=${encodeURIComponent(`Print Order ${orderRef}`)}`;

  return upiUrl;
}

module.exports = {
  generateUpiPaymentPayload
};