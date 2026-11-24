const crypto = require('crypto');
const cfg = require('./config');
function safeEqual(a, b) {
  const x = Buffer.from(String(a || '')),
    y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function adminAuth(req, res, next) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic '))
    return res
      .status(401)
      .set('WWW-Authenticate', 'Basic realm="QR Print Admin"')
      .json({ message: 'Admin login required' });
  let decoded = '';
  try {
    decoded = Buffer.from(h.slice(6), 'base64').toString('utf8');
  } catch {}
  const i = decoded.indexOf(':');
  const user = decoded.slice(0, i),
    pass = decoded.slice(i + 1);
  if (i < 0 || !safeEqual(user, cfg.adminUsername) || !safeEqual(pass, cfg.adminPassword))
    return res.status(401).json({ message: 'Invalid admin credentials' });
  next();
}
function agentAuth(req, res, next) {
  if (!safeEqual(req.get('X-Agent-Token'), cfg.agentToken))
    return res.status(401).json({ message: 'Agent authentication failed' });
  next();
}
function hmac(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}
module.exports = { adminAuth, agentAuth, hmac, safeEqual };
