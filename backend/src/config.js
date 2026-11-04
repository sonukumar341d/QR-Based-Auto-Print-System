const path = require('path');
const frontendOrigins = (process.env.FRONTEND_ORIGIN || 'http://localhost:5500')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)
  .map((origin) => new URL(origin).origin);

module.exports = {
  port: Number(process.env.PORT || 8080),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/qrprint',
  frontendOrigins,
  production: process.env.NODE_ENV === 'production',
  shopName: process.env.SHOP_NAME || 'My Print Shop',
  shopPublicUrl: process.env.SHOP_PUBLIC_URL || 'http://localhost:5500/customer/',
  uploadDir: path.resolve(process.env.UPLOAD_DIR || './private-uploads'),
  maxFileMb: Number(process.env.MAX_FILE_MB || 20),
  adminUsername: process.env.ADMIN_USERNAME || 'admin',
  adminPassword: process.env.ADMIN_PASSWORD || 'CHANGE_THIS',
  agentToken: process.env.PRINT_AGENT_TOKEN || 'CHANGE_THIS',
  priceBw: Number(process.env.PRICE_BW || 2),
  priceColor: Number(process.env.PRICE_COLOR || 10),
  minOrder: Number(process.env.MIN_ORDER_AMOUNT || 2),
  upiId: process.env.UPI_ID || '',
  upiName: process.env.UPI_NAME || process.env.SHOP_NAME || 'Print Shop',
};
