(function () {
  const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);

  const configuredBase =
    window.QRPRINT_API ||
    (window.QRPRINT_CONFIG && window.QRPRINT_CONFIG.API_BASE) ||
    (isLocal
      ? 'http://localhost:8080/api'
      : 'https://sonu-cyber-print-api.onrender.com/api');

  window.QRPRINT_CONFIG = {
    ...(window.QRPRINT_CONFIG || {}),
    API_BASE: configuredBase.replace(/\/+$/, ''),
  };
})();