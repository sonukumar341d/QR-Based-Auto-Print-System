(() => {
  'use strict';
  const API = String(
    window.QRPRINT_CONFIG?.API_BASE ||
    window.QRPRINT_API ||
    (['localhost', '127.0.0.1'].includes(location.hostname)
      ? 'http://localhost:8080/api'
      : 'https://sonu-cyber-print-api.onrender.com/api')
  ).replace(/\/+$/, '');

  let auth = sessionStorage.getItem('qrprint-auth') || '';
  let refreshTimer = null;
  let refreshing = false;
  let ordersCache = [];
  let pricingDirty = false;
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
  const money = (v) => `₹${Number(v || 0).toFixed(2)}`;

  async function readJson(response, fallback) {
    let data;
    try { data = await response.json(); } catch { throw new Error(fallback); }
    if (!response.ok) {
      if (response.status === 401) {
        sessionStorage.removeItem('qrprint-auth');
        auth = '';
      }
      throw new Error(data.message || fallback);
    }
    return data;
  }
  function headers(json = true) {
    return { ...(auth ? { Authorization: auth } : {}), ...(json ? {'Content-Type':'application/json'} : {}) };
  }
  async function api(path, options = {}, fallback = 'Request failed.') {
    const response = await fetch(API + path, {
      ...options, headers: { ...headers(options.body !== undefined), ...(options.headers || {}) },
      cache: 'no-store'
    });
    return readJson(response, fallback);
  }

  function renderStats(data) {
    const items = [
      ['Total Orders', data.totalOrders, 'All customer orders', '◫'],
      ['Awaiting Approval', data.pending, 'Payment review required', '◷'],
      ['Printed', data.completed, 'Successfully completed', '✓'],
      ['Print Failed', data.failed, 'Needs attention', '!'],
      ['Approved Sales', money(data.revenueRecent), 'All approved payments', '₹']
    ];
    $('stats').innerHTML = items.map(([label, value, hint, icon]) => `
      <article class="stat-card">
        <div class="stat-top"><span>${label}</span><i>${icon}</i></div>
        <strong>${escapeHtml(value)}</strong><small>${hint}</small>
      </article>`).join('');
  }

  function renderOrders() {
    const query = ($('orderSearch')?.value || '').trim().toLowerCase();
    const payment = $('paymentFilter')?.value || 'ALL';
    const printing = $('printFilter')?.value || 'ALL';
    const filtered = ordersCache.filter(o => {
      const searchable = [o._id, o.filename, o.utr, o.paymentMethod].join(' ').toLowerCase();
      return (!query || searchable.includes(query)) &&
        (payment === 'ALL' || o.paymentStatus === payment) &&
        (printing === 'ALL' || o.printStatus === printing);
    });
    $('rows').innerHTML = filtered.length ? filtered.map(order => {
      const upiPending = order.paymentStatus === 'UPI_PENDING';
      const cashPending = order.paymentStatus === 'CASH_PENDING';
      const paid = ['PAID','CASH_PAID'].includes(order.paymentStatus);
      const actions = [
        (upiPending || cashPending) ? `<button class="btn btn-primary" data-action="approve" data-id="${escapeHtml(order._id)}">${upiPending ? 'Verify UPI' : 'Approve Cash'}</button>` : '',
        (paid && ['READY_TO_PRINT','PRINT_FAILED'].includes(order.printStatus)) ? `<button class="btn btn-secondary" data-action="print" data-id="${escapeHtml(order._id)}">Print now</button>` : ''
      ].filter(Boolean).join('');
      return `<tr>
        <td><strong class="order-id">${escapeHtml(String(order._id).slice(-8).toUpperCase())}</strong><small>${new Date(order.createdAt).toLocaleString()}</small></td>
        <td class="file-cell">${escapeHtml(order.filename || 'PDF file')}<small>${escapeHtml(order.selectedPages || 0)} pages × ${escapeHtml(order.copies || 1)} copies</small></td>
        <td><strong>${money(order.amount)}</strong></td>
        <td><span class="badge ${upiPending || cashPending ? 'warning' : paid ? 'success' : 'neutral'}">${escapeHtml(order.paymentStatus)}</span><small>${escapeHtml(order.paymentMethod || '-')} · ${escapeHtml(order.utr || 'No UTR')}</small></td>
        <td><span class="badge ${order.printStatus === 'PRINTED' ? 'success' : order.printStatus === 'PRINT_FAILED' ? 'danger' : 'neutral'}">${escapeHtml(order.printStatus)}</span></td>
        <td><div class="action-group">${actions || '<span class="muted">No action</span>'}</div></td>
      </tr>`;
    }).join('') : `<tr><td colspan="6" class="empty-state">No orders match these filters.</td></tr>`;
    $('orderCount').textContent = `${filtered.length} of ${ordersCache.length} orders`;
  }

  async function refreshDashboard({initial = false} = {}) {
    if (!auth || refreshing || document.hidden) return;
    refreshing = true;
    if (initial) $('connectionState').textContent = 'Connecting…';
    try {
      const [dashboard, orders] = await Promise.all([
        api('/admin/dashboard', {}, 'Could not load dashboard.'),
        api('/admin/orders', {}, 'Could not load orders.')
      ]);
      renderStats(dashboard);
      ordersCache = Array.isArray(orders) ? orders : [];
      renderOrders();
      if (!pricingDirty) {
        const pricing = await api('/admin/pricing', {}, 'Could not load pricing.');
        $('bw').value = pricing.bw;
        $('color').value = pricing.color;
        $('minimum').value = pricing.minimum;
      }
      $('login').classList.add('hidden');
      $('app').classList.remove('hidden');
      $('connectionState').textContent = '● Live · Updated ' + new Date().toLocaleTimeString();
      $('connectionState').classList.add('is-live');
      $('error').textContent = '';
    } catch (error) {
      $('connectionState').textContent = 'Connection issue';
      $('connectionState').classList.remove('is-live');
      if (initial || !auth) throw error;
      $('saved').textContent = error.message;
    } finally {
      refreshing = false;
    }
  }

  function startAutoRefresh() {
    stopAutoRefresh();
    refreshTimer = setInterval(() => {
      if (!document.hidden) refreshDashboard().catch(() => {});
    }, 10000);
  }
  function stopAutoRefresh() {
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = null;
  }

  $('loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('signin');
    button.disabled = true;
    $('error').textContent = 'Signing in securely…';
    const credentials = new TextEncoder().encode(`${$('user').value}:${$('pass').value}`);
    auth = `Basic ${btoa(Array.from(credentials, b => String.fromCharCode(b)).join(''))}`;
    try {
      await refreshDashboard({initial:true});
      sessionStorage.setItem('qrprint-auth', auth);
      $('pass').value = '';
      startAutoRefresh();
    } catch (error) {
      auth = '';
      sessionStorage.removeItem('qrprint-auth');
      $('error').textContent = error.message;
      $('login').classList.remove('hidden');
      $('app').classList.add('hidden');
      button.disabled = false;
    }
  });

  $('logout').addEventListener('click', () => {
    stopAutoRefresh();
    sessionStorage.removeItem('qrprint-auth');
    auth = '';
    location.reload();
  });

  $('refreshNow').addEventListener('click', () => refreshDashboard().catch(e => $('saved').textContent = e.message));
  ['orderSearch','paymentFilter','printFilter'].forEach(id => $(id).addEventListener(id === 'orderSearch' ? 'input' : 'change', renderOrders));
  ['bw','color','minimum'].forEach(id => $(id).addEventListener('input', () => { pricingDirty = true; }));

  $('rows').addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    button.disabled = true;
    try {
      const result = await api(`/admin/orders/${encodeURIComponent(button.dataset.id)}/${button.dataset.action}`, {method:'POST'}, 'Order action failed.');
      $('saved').textContent = result.message || 'Order updated successfully.';
      await refreshDashboard();
    } catch (error) {
      $('saved').textContent = error.message;
      button.disabled = false;
    }
  });

  $('save').addEventListener('click', async () => {
    const values = [$('bw').value, $('color').value, $('minimum').value].map(Number);
    if (values.some(v => !Number.isFinite(v) || v < 0)) {
      $('saved').textContent = 'Please enter valid non-negative prices.';
      return;
    }
    $('save').disabled = true;
    try {
      await api('/admin/pricing', {method:'PUT', body:JSON.stringify({bw:values[0],color:values[1],minimum:values[2]})}, 'Could not save pricing.');
      pricingDirty = false;
      $('saved').textContent = 'Pricing saved successfully.';
      await refreshDashboard();
    } catch (error) { $('saved').textContent = error.message; }
    finally { $('save').disabled = false; }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAutoRefresh();
    else if (auth) { refreshDashboard().catch(() => {}); startAutoRefresh(); }
  });
  window.addEventListener('beforeunload', stopAutoRefresh);

  $('qr').src = API + '/public/qr.png';
  $('qrDownload').href = API + '/public/qr.png';
  if (auth) {
    refreshDashboard({initial:true}).then(startAutoRefresh).catch(error => {
      sessionStorage.removeItem('qrprint-auth');
      auth = '';
      $('error').textContent = error.message;
      $('login').classList.remove('hidden');
    });
  }
})();
