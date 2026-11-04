(function () {
  const configuredBase =
    (window.QRPRINT_CONFIG && window.QRPRINT_CONFIG.API_BASE) || window.QRPRINT_API;
  const fallbackBase =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      ? 'http://localhost:8080/api'
      : `${window.location.origin}/api`;

  window.QRPRINT_CONFIG = {
    API_BASE: (configuredBase || fallbackBase).replace(/\/$/, ''),
    CURRENCY: 'INR',
  };
})();
