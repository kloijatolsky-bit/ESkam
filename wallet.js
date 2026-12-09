import {
  parseMajorToCentavos,
  formatMoney,
  formatSignedMoney,
  computeCashInFeeCentavos,
  computeCashOutFeeCentavos,
} from './money.js';
import { LedgerService } from './ledgerStore.js';

const SESSION_KEY = 'paypulse_session_token_v1';

const state = {
  token: sessionStorage.getItem(SESSION_KEY) || null,
  currency: 'PHP',
  balanceMasked: false,
  activeRoute: 'dashboard',
  snapshot: null,
  isSubmitting: false,
};

const service = new LedgerService();

const el = {
  authView: document.getElementById('auth-view'),
  appShell: document.getElementById('app-shell'),
  tabLogin: document.getElementById('tab-login'),
  tabRegister: document.getElementById('tab-register'),
  loginForm: document.getElementById('login-form'),
  registerForm: document.getElementById('register-form'),
  loginError: document.getElementById('login-error'),
  registerError: document.getElementById('register-error'),
  btnDemoLogin: document.getElementById('btn-demo-login'),
  currencySelect: document.getElementById('currency-select'),
  logoutBtn: document.getElementById('logout-btn'),
  dashGreeting: document.getElementById('dash-greeting'),
  dashKycBadge: document.getElementById('dash-kyc-badge'),
  dashBalance: document.getElementById('dash-balance'),
  dashWalletId: document.getElementById('dash-wallet-id'),
  dashLimitText: document.getElementById('dash-limit-text'),
  dashLimitFill: document.getElementById('dash-limit-fill'),
  toggleBalanceBtn: document.getElementById('toggle-balance-btn'),
  copyWalletIdBtn: document.getElementById('copy-wallet-id-btn'),
  recentActivityList: document.getElementById('recent-activity-list'),
  fullActivityList: document.getElementById('full-activity-list'),
  seeAllActivityBtn: document.getElementById('see-all-activity-btn'),
  filterSearch: document.getElementById('filter-search'),
  filterType: document.getElementById('filter-type'),
  filterStatus: document.getElementById('filter-status'),
  profileAvatar: document.getElementById('profile-avatar'),
  profileDisplayName: document.getElementById('profile-display-name'),
  profileMeta: document.getElementById('profile-meta'),
  profileKycStatus: document.getElementById('profile-kyc-status'),
  toggleKycBtn: document.getElementById('toggle-kyc-btn'),
  profileForm: document.getElementById('profile-form'),
  profFullname: document.getElementById('prof-fullname'),
  profPhone: document.getElementById('prof-phone'),
  profEmail: document.getElementById('prof-email'),
  profileMsg: document.getElementById('profile-msg'),
  pinForm: document.getElementById('pin-form'),
  pinMsg: document.getElementById('pin-msg'),
  modalBackdrop: document.getElementById('modal-backdrop'),
  modalTitle: document.getElementById('modal-title'),
  modalBody: document.getElementById('modal-body'),
  modalCloseBtn: document.getElementById('modal-close-btn'),
  toastContainer: document.getElementById('toast-container'),
};

function showToast(message, variant = 'info') {
  const div = document.createElement('div');
  div.className = `toast ${variant}`;
  div.textContent = message;
  el.toastContainer.appendChild(div);
  setTimeout(() => div.remove(), 3200);
}

function getInitials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || 'PP';
}

function formatDateTime(isoString) {
  return new Date(isoString).toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function setRoute(routeName) {
  state.activeRoute = routeName;
  document.querySelectorAll('.route-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `route-${routeName}`);
  });
  document.querySelectorAll('.nav-pill, .bottom-nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === routeName);
  });
}

function syncViewVisibility() {
  const authed = Boolean(state.token && state.snapshot);
  el.authView.classList.toggle('hidden', authed);
  el.appShell.classList.toggle('hidden', !authed);
}

function renderTxItem(tx) {
  const isPos = tx.direction === 'IN';
  const badgeChar = tx.type === 'CASH_IN' ? '+' : tx.type === 'RECEIVE' ? '↙' : tx.type === 'SEND' ? '↗' : '↓';
  const badgeStyle = isPos
    ? 'background: #ccfbf1; color: #0f766e;'
    : 'background: #f1f5f9; color: #0f172a;';

  return `
    <button type="button" class="tx-item" data-tx-id="${tx.id}" aria-label="View receipt for ${tx.counterparty}">
      <div class="tx-left">
        <span class="tx-badge" style="${badgeStyle}" aria-hidden="true">${badgeChar}</span>
        <div style="min-width:0">
          <div class="tx-title">${tx.counterparty}</div>
          <div class="tx-sub">${tx.type.replace('_', ' ')} · ${formatDateTime(tx.createdAt)} · ${tx.id}</div>
        </div>
      </div>
      <div class="tx-right">
        <div class="tx-amount tabular ${isPos ? 'pos' : 'neg'}">${formatSignedMoney(tx.amountCentavos, tx.direction, state.currency)}</div>
        <div class="tx-status ${tx.status}">${tx.status}</div>
      </div>
    </button>
  `;
}

function renderDashboard() {
  const { user, transactions, dailyOutgoingCentavos, dailyLimitCentavos } = state.snapshot;
  el.dashGreeting.textContent = user.fullName;
  el.dashKycBadge.textContent = user.verified ? 'Verified' : 'Unverified';
  el.dashKycBadge.className = `badge ${user.verified ? 'badge-success' : 'badge-warning'}`;

  el.dashBalance.textContent = formatMoney(user.balanceCentavos, state.currency, state.balanceMasked);
  el.dashWalletId.textContent = user.walletId;

  const pct = Math.min(100, Math.round((dailyOutgoingCentavos / dailyLimitCentavos) * 100));
  el.dashLimitFill.style.width = `${pct}%`;
  el.dashLimitText.textContent = `${formatMoney(dailyOutgoingCentavos, state.currency, false)} / ${formatMoney(dailyLimitCentavos, state.currency, false)} used`;

  const recent = transactions.slice(0, 5);
  el.recentActivityList.innerHTML = recent.length
    ? recent.map(renderTxItem).join('')
    : '<div class="empty-state">No wallet activity yet. Use Cash In or Receive to get started.</div>';
}

function renderActivityLedger() {
  const query = el.filterSearch.value.trim().toLowerCase();
  const typeFilter = el.filterType.value;
  const statusFilter = el.filterStatus.value;

  const filtered = state.snapshot.transactions.filter((tx) => {
    if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
    if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;
    if (query) {
      const hay = `${tx.id} ${tx.counterparty} ${tx.note} ${tx.type}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  el.fullActivityList.innerHTML = filtered.length
    ? filtered.map(renderTxItem).join('')
    : '<div class="empty-state">No matching transactions found.</div>';
}

function renderProfile() {
  const { user } = state.snapshot;
  el.profileAvatar.textContent = getInitials(user.fullName);
  el.profileDisplayName.textContent = user.fullName;
  el.profileMeta.textContent = `${user.handle} · ${user.walletId}`;
  el.profileKycStatus.textContent = user.verified ? 'Verified' : 'Unverified';
  el.profileKycStatus.className = `badge ${user.verified ? 'badge-success' : 'badge-warning'}`;
  el.profFullname.value = user.fullName;
  el.profPhone.value = user.phone;
  el.profEmail.value = user.email;
}

function refreshAll() {
  if (!state.token) {
    state.snapshot = null;
    syncViewVisibility();
    return;
  }
  try {
    state.snapshot = service.getWalletSnapshot(state.token);
    syncViewVisibility();
    renderDashboard();
    renderActivityLedger();
    renderProfile();
  } catch (err) {
    state.token = null;
    sessionStorage.removeItem(SESSION_KEY);
    syncViewVisibility();
    showToast(err.message, 'error');
  }
}

/* MODAL HELPERS */
function openModal(title, htmlContent) {
  el.modalTitle.textContent = title;
  el.modalBody.innerHTML = htmlContent;
  el.modalBackdrop.classList.remove('hidden');
}

function closeModal() {
  el.modalBackdrop.classList.add('hidden');
  el.modalBody.innerHTML = '';
}

function openReceiptModal(txId) {
  const tx = state.snapshot.transactions.find((t) => t.id === txId);
  if (!tx) return;
  openModal('Digital Receipt', `
    <div class="summary-box">
      <div class="summary-row"><span>Reference ID</span><code>${tx.id}</code></div>
      <div class="summary-row"><span>Type</span><strong>${tx.type.replace('_', ' ')}</strong></div>
      <div class="summary-row"><span>Counterparty</span><span>${tx.counterparty}</span></div>
      <div class="summary-row"><span>Date &amp; Time</span><span>${new Date(tx.createdAt).toLocaleString()}</span></div>
      <div class="summary-row"><span>Status</span><span class="tx-status ${tx.status}">${tx.status}</span></div>
      <div class="summary-row"><span>Amount</span><span class="tabular">${formatMoney(tx.amountCentavos, state.currency, false)}</span></div>
      <div class="summary-row"><span>Fee</span><span class="tabular">${formatMoney(tx.feeCentavos, state.currency, false)}</span></div>
      <div class="summary-row total"><span>Total / Net</span><span class="tabular">${formatSignedMoney(tx.netCentavos, tx.direction, state.currency)}</span></div>
      <div class="summary-row"><span>Memo</span><span>${tx.note}</span></div>
    </div>
  `);
}

function openSendModal() {
  const peers = service.getSuggestedPeers(state.token);
  openModal('Send Money (P2P)', `
    <form id="send-form" class="stack-form" novalidate>
      <div class="field">
        <label for="send-recipient">Recipient (@handle, Wallet ID, or Email)</label>
        <div style="display:flex;gap:0.4rem">
          <input id="send-recipient" name="recipient" type="text" placeholder="@elenar or WLT-551904" required />
          <button type="button" id="verify-recipient-btn" class="btn btn-secondary btn-sm">Lookup</button>
        </div>
        <div class="peer-chips">
          ${peers.map((p) => `<button type="button" class="peer-chip" data-peer="${p.handle}">${p.fullName} (${p.handle})</button>`).join('')}
        </div>
      </div>
      <div id="recipient-preview" class="lookup-preview hidden"></div>
      <div class="field">
        <label for="send-amount">Amount (PHP ₱)</label>
        <input id="send-amount" name="amount" type="text" inputmode="decimal" placeholder="0.00" required />
      </div>
      <div class="field">
        <label for="send-note">Note (optional)</label>
        <input id="send-note" name="note" type="text" placeholder="Lunch, rent, or invoice #" />
      </div>
      <div class="field">
        <label for="send-pin">4-Digit Transaction PIN</label>
        <input id="send-pin" name="pin" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" placeholder="••••" required />
      </div>
      <p id="send-error" class="form-error" role="alert"></p>
      <button type="submit" id="send-submit-btn" class="btn btn-primary btn-block">Review &amp; Send Money</button>
    </form>
  `);

  const form = document.getElementById('send-form');
  const recInput = document.getElementById('send-recipient');
  const preview = document.getElementById('recipient-preview');
  const errEl = document.getElementById('send-error');

  function runLookup() {
    errEl.textContent = '';
    try {
      const found = service.lookupRecipient(state.token, recInput.value);
      preview.classList.remove('hidden');
      preview.innerHTML = `<strong>${found.fullName}</strong> (${found.handle}) · <code>${found.walletId}</code> · ${found.verified ? 'Verified' : 'Unverified'}`;
      return found;
    } catch (e) {
      preview.classList.add('hidden');
      errEl.textContent = e.message;
      return null;
    }
  }

  document.getElementById('verify-recipient-btn').addEventListener('click', runLookup);
  form.querySelectorAll('.peer-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      recInput.value = chip.dataset.peer;
      runLookup();
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.isSubmitting) return;
    errEl.textContent = '';

    const recipient = runLookup();
    if (!recipient) return;

    const amountCentavos = parseMajorToCentavos(form.amount.value);
    if (!Number.isFinite(amountCentavos) || amountCentavos <= 0) {
      errEl.textContent = 'Enter a valid positive amount (up to 2 decimal places).';
      return;
    }
    if (amountCentavos > state.snapshot.user.balanceCentavos) {
      errEl.textContent = 'Amount exceeds your available balance.';
      return;
    }
    if (!/^\d{4}$/.test(form.pin.value)) {
      errEl.textContent = 'Enter your 4-digit PIN to authorize.';
      return;
    }

    state.isSubmitting = true;
    const submitBtn = document.getElementById('send-submit-btn');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Processing Transfer...';

    try {
      const tx = await service.executeP2PTransfer(state.token, {
        recipientHandleOrId: recipient.handle,
        amountCentavos,
        note: form.note.value,
        pin: form.pin.value,
      });
      refreshAll();
      closeModal();
      showToast(`Sent ${formatMoney(tx.amountCentavos, state.currency, false)} to ${recipient.fullName}`, 'success');
    } catch (err) {
      errEl.textContent = err.message;
      submitBtn.disabled = false;
      submitBtn.textContent = 'Review & Send Money';
    } finally {
      state.isSubmitting = false;
    }
  });
}

function openCashInModal() {
  openModal('Cash In (Top-Up)', `
    <form id="cashin-form" class="stack-form" novalidate>
      <div class="field">
        <label for="cashin-channel">Top-Up Channel</label>
        <select id="cashin-channel" name="channel">
          <option value="INSTAPAY">InstaPay Bank Transfer (₱10.00 fee)</option>
          <option value="CARD">Debit / Credit Card (1.5%, min ₱15.00)</option>
          <option value="OTC">Over-the-Counter Partner (₱15.00 fee)</option>
        </select>
      </div>
      <div class="field">
        <label for="cashin-source">Source Account / Reference</label>
        <input id="cashin-source" name="source" type="text" value="BPI *4821" required />
      </div>
      <div class="field">
        <label for="cashin-amount">Top-Up Amount (PHP ₱)</label>
        <input id="cashin-amount" name="amount" type="text" inputmode="decimal" placeholder="1000.00" required />
      </div>
      <div class="summary-box">
        <div class="summary-row"><span>Fee</span><span id="cashin-fee" class="tabular">₱10.00</span></div>
        <div class="summary-row total"><span>Credited to Wallet</span><span id="cashin-credit" class="tabular">₱0.00</span></div>
      </div>
      <p id="cashin-error" class="form-error" role="alert"></p>
      <button type="submit" id="cashin-submit" class="btn btn-primary btn-block">Confirm Cash In</button>
    </form>
  `);

  const form = document.getElementById('cashin-form');
  const feeEl = document.getElementById('cashin-fee');
  const creditEl = document.getElementById('cashin-credit');
  const errEl = document.getElementById('cashin-error');

  function updateBreakdown() {
    const amt = parseMajorToCentavos(form.amount.value);
    const safeAmt = Number.isFinite(amt) && amt > 0 ? amt : 0;
    const fee = computeCashInFeeCentavos(safeAmt, form.channel.value);
    feeEl.textContent = formatMoney(fee, state.currency, false);
    creditEl.textContent = formatMoney(safeAmt, state.currency, false);
  }

  form.channel.addEventListener('change', updateBreakdown);
  form.amount.addEventListener('input', updateBreakdown);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.isSubmitting) return;
    errEl.textContent = '';

    const amountCentavos = parseMajorToCentavos(form.amount.value);
    if (!Number.isFinite(amountCentavos) || amountCentavos <= 0) {
      errEl.textContent = 'Enter a valid positive cash-in amount.';
      return;
    }

    state.isSubmitting = true;
    const btn = document.getElementById('cashin-submit');
    btn.disabled = true;
    btn.textContent = 'Crediting Wallet...';

    try {
      const tx = service.executeCashIn(state.token, {
        channel: form.channel.value,
        sourceLabel: form.source.value,
        amountCentavos,
      });
      refreshAll();
      closeModal();
      showToast(`Added ${formatMoney(tx.amountCentavos, state.currency, false)} to your wallet`, 'success');
    } catch (err) {
      errEl.textContent = err.message;
      btn.disabled = false;
      btn.textContent = 'Confirm Cash In';
    } finally {
      state.isSubmitting = false;
    }
  });
}

function openCashOutModal() {
  openModal('Cash Out to Bank', `
    <form id="cashout-form" class="stack-form" novalidate>
      <div class="field">
        <label for="cashout-channel">Settlement Rail</label>
        <select id="cashout-channel" name="channel">
          <option value="INSTAPAY_BANK">InstaPay Instant (₱15.00 · Completed)</option>
          <option value="PESONET_BANK">PESONet Clearing (₱10.00 · Pending)</option>
        </select>
      </div>
      <div class="field">
        <label for="cashout-account">Destination Bank / Account</label>
        <input id="cashout-account" name="account" type="text" value="UnionBank *1094" required />
      </div>
      <div class="field">
        <label for="cashout-amount">Withdrawal Amount (PHP ₱)</label>
        <input id="cashout-amount" name="amount" type="text" inputmode="decimal" placeholder="500.00" required />
      </div>
      <div class="summary-box">
        <div class="summary-row"><span>Withdrawal</span><span id="cashout-amt" class="tabular">₱0.00</span></div>
        <div class="summary-row"><span>Fee</span><span id="cashout-fee" class="tabular">₱15.00</span></div>
        <div class="summary-row total"><span>Total Deducted</span><span id="cashout-total" class="tabular">₱15.00</span></div>
      </div>
      <div class="field">
        <label for="cashout-pin">4-Digit Transaction PIN</label>
        <input id="cashout-pin" name="pin" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" placeholder="••••" required />
      </div>
      <p id="cashout-error" class="form-error" role="alert"></p>
      <button type="submit" id="cashout-submit" class="btn btn-primary btn-block">Authorize Withdrawal</button>
    </form>
  `);

  const form = document.getElementById('cashout-form');
  const amtEl = document.getElementById('cashout-amt');
  const feeEl = document.getElementById('cashout-fee');
  const totalEl = document.getElementById('cashout-total');
  const errEl = document.getElementById('cashout-error');

  function updateSummary() {
    const amt = parseMajorToCentavos(form.amount.value);
    const safeAmt = Number.isFinite(amt) && amt > 0 ? amt : 0;
    const fee = computeCashOutFeeCentavos(safeAmt, form.channel.value);
    amtEl.textContent = formatMoney(safeAmt, state.currency, false);
    feeEl.textContent = formatMoney(fee, state.currency, false);
    totalEl.textContent = formatMoney(safeAmt + fee, state.currency, false);
  }

  form.channel.addEventListener('change', updateSummary);
  form.amount.addEventListener('input', updateSummary);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.isSubmitting) return;
    errEl.textContent = '';

    const amountCentavos = parseMajorToCentavos(form.amount.value);
    if (!Number.isFinite(amountCentavos) || amountCentavos <= 0) {
      errEl.textContent = 'Enter a valid positive withdrawal amount.';
      return;
    }

    state.isSubmitting = true;
    const btn = document.getElementById('cashout-submit');
    btn.disabled = true;
    btn.textContent = 'Submitting Withdrawal...';

    try {
      const tx = await service.executeCashOut(state.token, {
        channel: form.channel.value,
        accountLabel: form.account.value,
        amountCentavos,
        pin: form.pin.value,
      });
      refreshAll();
      closeModal();
      showToast(`Cash out ${tx.status.toLowerCase()} (${tx.id})`, 'success');
    } catch (err) {
      errEl.textContent = err.message;
      btn.disabled = false;
      btn.textContent = 'Authorize Withdrawal';
    } finally {
      state.isSubmitting = false;
    }
  });
}

function openReceiveModal() {
  const { user } = state.snapshot;
  const payLink = `https://paypulse.app/pay/${encodeURIComponent(user.handle)}?wallet=${encodeURIComponent(user.walletId)}`;

  openModal('Receive Money', `
    <div class="qr-box">
      <svg width="136" height="136" viewBox="0 0 120 120" role="img" aria-label="QR Code for ${user.handle}">
        <rect width="120" height="120" rx="12" fill="#ffffff" />
        <rect x="12" y="12" width="28" height="28" rx="4" fill="none" stroke="#0f172a" stroke-width="5" />
        <rect x="21" y="21" width="10" height="10" fill="#0d9488" />
        <rect x="80" y="12" width="28" height="28" rx="4" fill="none" stroke="#0f172a" stroke-width="5" />
        <rect x="89" y="21" width="10" height="10" fill="#0d9488" />
        <rect x="12" y="80" width="28" height="28" rx="4" fill="none" stroke="#0f172a" stroke-width="5" />
        <rect x="21" y="89" width="10" height="10" fill="#0d9488" />
        <rect x="52" y="16" width="8" height="8" fill="#0f172a" />
        <rect x="64" y="28" width="8" height="8" fill="#0f172a" />
        <rect x="52" y="48" width="16" height="16" rx="3" fill="#0d9488" />
        <rect x="76" y="52" width="10" height="10" fill="#0f172a" />
        <rect x="52" y="76" width="10" height="10" fill="#0f172a" />
        <rect x="72" y="72" width="12" height="12" fill="#0f172a" />
        <rect x="92" y="84" width="14" height="14" fill="#0f172a" />
      </svg>
      <div>
        <strong>${user.fullName}</strong>
        <div class="muted" style="font-size:0.84rem">${user.handle} · <code>${user.walletId}</code></div>
      </div>
      <div class="share-link-row">
        <input id="receive-link-input" type="text" readonly value="${payLink}" />
        <button type="button" id="copy-pay-link-btn" class="btn btn-primary btn-sm">Copy Link</button>
      </div>
    </div>
  `);

  document.getElementById('copy-pay-link-btn').addEventListener('click', () => {
    navigator.clipboard?.writeText(payLink);
    showToast('Payment request link copied!', 'success');
  });
}

/* EVENT BINDINGS */
el.tabLogin.addEventListener('click', () => {
  el.tabLogin.classList.add('active');
  el.tabRegister.classList.remove('active');
  el.loginForm.classList.remove('hidden');
  el.registerForm.classList.add('hidden');
});

el.tabRegister.addEventListener('click', () => {
  el.tabRegister.classList.add('active');
  el.tabLogin.classList.remove('active');
  el.registerForm.classList.remove('hidden');
  el.loginForm.classList.add('hidden');
});

el.btnDemoLogin.addEventListener('click', async () => {
  document.getElementById('login-identifier').value = 'alex@paypulse.ph';
  document.getElementById('login-password').value = 'Wallet123!';
  el.loginForm.requestSubmit();
});

el.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  el.loginError.textContent = '';
  const btn = document.getElementById('login-submit');
  btn.disabled = true;
  try {
    const res = await service.login(el.loginForm.identifier.value, el.loginForm.password.value);
    state.token = res.token;
    sessionStorage.setItem(SESSION_KEY, res.token);
    refreshAll();
    showToast(`Signed in as ${res.user.fullName}`, 'success');
  } catch (err) {
    el.loginError.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

el.registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  el.registerError.textContent = '';
  const btn = document.getElementById('register-submit');
  btn.disabled = true;
  try {
    const res = await service.register({
      fullName: el.registerForm.fullName.value,
      handle: el.registerForm.handle.value,
      phone: el.registerForm.phone.value,
      email: el.registerForm.email.value,
      password: el.registerForm.password.value,
      pin: el.registerForm.pin.value,
    });
    state.token = res.token;
    sessionStorage.setItem(SESSION_KEY, res.token);
    refreshAll();
    showToast('Wallet created with ₱5,000.00 starter balance!', 'success');
  } catch (err) {
    el.registerError.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

el.logoutBtn.addEventListener('click', () => {
  service.logout(state.token);
  state.token = null;
  sessionStorage.removeItem(SESSION_KEY);
  refreshAll();
  showToast('Signed out securely');
});

el.currencySelect.addEventListener('change', (e) => {
  state.currency = e.target.value;
  if (state.snapshot) {
    renderDashboard();
    renderActivityLedger();
  }
});

el.toggleBalanceBtn.addEventListener('click', () => {
  state.balanceMasked = !state.balanceMasked;
  renderDashboard();
});

el.copyWalletIdBtn.addEventListener('click', () => {
  navigator.clipboard?.writeText(state.snapshot.user.walletId);
  showToast('Wallet ID copied', 'success');
});

document.querySelectorAll('[data-route]').forEach((btn) => {
  btn.addEventListener('click', () => setRoute(btn.dataset.route));
});
el.brandHomeBtn.addEventListener('click', () => setRoute('dashboard'));
el.seeAllActivityBtn.addEventListener('click', () => setRoute('activity'));

document.querySelectorAll('[data-open-modal]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const action = btn.dataset.openModal;
    if (action === 'send') openSendModal();
    if (action === 'cash-in') openCashInModal();
    if (action === 'cash-out') openCashOutModal();
    if (action === 'receive') openReceiveModal();
  });
});

document.addEventListener('click', (e) => {
  const txBtn = e.target.closest('[data-tx-id]');
  if (txBtn) openReceiptModal(txBtn.dataset.txId);
});

[el.filterSearch, el.filterType, el.filterStatus].forEach((input) => {
  input.addEventListener('input', renderActivityLedger);
  input.addEventListener('change', renderActivityLedger);
});

el.profileForm.addEventListener('submit', (e) => {
  e.preventDefault();
  el.profileMsg.className = 'form-feedback';
  try {
    service.updateProfile(state.token, {
      fullName: el.profFullname.value,
      phone: el.profPhone.value,
      email: el.profEmail.value,
    });
    refreshAll();
    el.profileMsg.textContent = 'Profile updated.';
  } catch (err) {
    el.profileMsg.classList.add('error');
    el.profileMsg.textContent = err.message;
  }
});

el.toggleKycBtn.addEventListener('click', () => {
  service.toggleVerification(state.token);
  refreshAll();
  showToast('Account verification status updated', 'success');
});

el.pinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  el.pinMsg.className = 'form-feedback';
  try {
    await service.changePin(state.token, el.pinForm.currentPin.value, el.pinForm.newPin.value);
    el.pinForm.reset();
    el.pinMsg.textContent = 'Transaction PIN updated.';
  } catch (err) {
    el.pinMsg.classList.add('error');
    el.pinMsg.textContent = err.message;
  }
});

el.modalCloseBtn.addEventListener('click', closeModal);
el.modalBackdrop.addEventListener('click', (e) => {
  if (e.target === el.modalBackdrop) closeModal();
});

(async function boot() {
  await service.init();
  refreshAll();
})();