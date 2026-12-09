/* PayPulse — Single-File E-Wallet Engine & UI Controller (wallet.js) */

const STORAGE_KEY = 'paypulse_fullstack_db_v1';
const SESSION_KEY = 'paypulse_session_token_v1';
const USD_PER_PHP = 0.0175;
const DAILY_OUTGOING_LIMIT_CENTAVOS = 10000000; // ₱100,000.00

/* ==========================================================================
   1. MONEY & FEE HELPERS (Integer Centavos / Minor Units)
   ========================================================================== */

function parseMajorToCentavos(rawValue) {
  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) return NaN;
    return Math.round(rawValue * 100);
  }
  const cleaned = String(rawValue ?? '').trim().replace(/,/g, '');
  if (!cleaned || !/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return NaN;
  }
  const [whole, frac = ''] = cleaned.split('.');
  const paddedFrac = (frac + '00').slice(0, 2);
  return Number(whole) * 100 + Number(paddedFrac);
}

function formatMoney(centavos, currency = 'PHP', masked = false) {
  if (masked) {
    return currency === 'USD' ? '$••••••' : '₱••••••';
  }
  const major = currency === 'USD'
    ? (centavos / 100) * USD_PER_PHP
    : centavos / 100;

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major);
}

function formatSignedMoney(centavos, direction, currency = 'PHP') {
  const sign = direction === 'IN' ? '+' : '-';
  return `${sign}${formatMoney(Math.abs(centavos), currency, false)}`;
}

function computeCashInFeeCentavos(amountCentavos, channel) {
  if (!Number.isFinite(amountCentavos) || amountCentavos <= 0) return 0;
  if (channel === 'INSTAPAY') return 1000; // ₱10.00 flat
  if (channel === 'CARD') return Math.max(1500, Math.round(amountCentavos * 0.015)); // 1.5%, min ₱15
  if (channel === 'OTC') return 1500; // ₱15.00 flat
  return 0;
}

function computeCashOutFeeCentavos(amountCentavos, channel) {
  if (!Number.isFinite(amountCentavos) || amountCentavos <= 0) return 0;
  if (channel === 'INSTAPAY_BANK') return 1500; // ₱15.00
  if (channel === 'PESONET_BANK') return 1000; // ₱10.00
  return 1000;
}

/* ==========================================================================
   2. CRYPTO, SEED DATA & LEDGER SERVICE
   ========================================================================== */

async function sha256Hex(plainText) {
  if (window.crypto && window.crypto.subtle) {
    const data = new TextEncoder().encode(plainText);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < plainText.length; i += 1) {
    h ^= plainText.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `fb_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

function createId(prefix) {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return `${prefix}-${window.crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.floor(100000 + Math.random() * 900000)}`;
}

function makeRef(prefix) {
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${rand}`;
}

function nowIso() {
  return new Date().toISOString();
}

async function createSeedDatabase() {
  const alexPassHash = await sha256Hex('Wallet123!');
  const alexPinHash = await sha256Hex('1234');
  const peerPassHash = await sha256Hex('PeerPass123!');
  const peerPinHash = await sha256Hex('9999');

  return {
    users: [
      {
        id: 'usr-alex',
        walletId: 'WLT-884120',
        fullName: 'Alex Morgan',
        handle: '@alexm',
        email: 'alex@paypulse.ph',
        phone: '+63 917 400 8821',
        passwordHash: alexPassHash,
        pinHash: alexPinHash,
        verified: true,
        balanceCentavos: 2485000, // ₱24,850.00
      },
      {
        id: 'usr-elena',
        walletId: 'WLT-551904',
        fullName: 'Elena Reyes',
        handle: '@elenar',
        email: 'elena@paypulse.ph',
        phone: '+63 918 220 4410',
        passwordHash: peerPassHash,
        pinHash: peerPinHash,
        verified: true,
        balanceCentavos: 1520000,
      },
      {
        id: 'usr-marco',
        walletId: 'WLT-309812',
        fullName: 'Marco Tan',
        handle: '@marcot',
        email: 'marco@paypulse.ph',
        phone: '+63 919 881 2033',
        passwordHash: peerPassHash,
        pinHash: peerPinHash,
        verified: false,
        balanceCentavos: 840000,
      },
    ],
    transactions: [
      {
        id: 'TXN-940112',
        userId: 'usr-alex',
        type: 'CASH_IN',
        direction: 'IN',
        counterparty: 'InstaPay · BPI *4821',
        note: 'Weekly wallet top-up',
        amountCentavos: 1500000,
        feeCentavos: 1000,
        netCentavos: 1500000,
        status: 'Completed',
        createdAt: new Date(Date.now() - 1000 * 60 * 60 * 28).toISOString(),
      },
      {
        id: 'TXN-940188',
        userId: 'usr-alex',
        type: 'RECEIVE',
        direction: 'IN',
        counterparty: 'Elena Reyes (@elenar)',
        note: 'Dinner split',
        amountCentavos: 185000,
        feeCentavos: 0,
        netCentavos: 185000,
        status: 'Completed',
        createdAt: new Date(Date.now() - 1000 * 60 * 60 * 14).toISOString(),
      },
      {
        id: 'TXN-940255',
        userId: 'usr-alex',
        type: 'SEND',
        direction: 'OUT',
        counterparty: 'Marco Tan (@marcot)',
        note: 'Coffee & coworking pass',
        amountCentavos: 190000,
        feeCentavos: 0,
        netCentavos: 190000,
        status: 'Completed',
        createdAt: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(),
      },
      {
        id: 'TXN-940301',
        userId: 'usr-alex',
        type: 'CASH_OUT',
        direction: 'OUT',
        counterparty: 'PESONet · UnionBank *1094',
        note: 'Supplier settlement',
        amountCentavos: 350000,
        feeCentavos: 1000,
        netCentavos: 351000,
        status: 'Pending',
        createdAt: new Date(Date.now() - 1000 * 60 * 50).toISOString(),
      },
    ],
    sessions: {},
  };
}

class LedgerService {
  constructor() {
    this.db = null;
    this.initPromise = null;
  }

  async init() {
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = (async () => {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.transactions)) {
            this.db = {
              users: parsed.users,
              transactions: parsed.transactions,
              sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
            };
            return;
          }
        } catch {
          localStorage.removeItem(STORAGE_KEY);
        }
      }
      this.db = await createSeedDatabase();
      this.persist();
    })();
    return this.initPromise;
  }

  async ensureDb() {
    if (!this.db) {
      await this.init();
    }
  }

  persist() {
    if (this.db) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.db));
    }
  }

  sanitizeUser(user) {
    if (!user) return null;
    const { passwordHash, pinHash, ...safe } = user;
    return safe;
  }

  requireSession(token) {
    if (!this.db || !this.db.sessions || !this.db.users) {
      throw new Error('Wallet database is still initializing. Please try again.');
    }
    const userId = this.db.sessions[token];
    if (!userId) {
      throw new Error('Session expired or unauthorized. Please sign in again.');
    }
    const user = this.db.users.find((u) => u.id === userId);
    if (!user) {
      throw new Error('Account record not found.');
    }
    return user;
  }

  async login(identifier, password) {
    await this.ensureDb();
    const norm = String(identifier || '').trim().toLowerCase();
    if (!norm || !password) {
      throw new Error('Please enter your email/handle/wallet ID and password.');
    }
    const user = this.db.users.find(
      (u) =>
        u.email.toLowerCase() === norm ||
        u.handle.toLowerCase() === norm ||
        u.walletId.toLowerCase() === norm
    );
    if (!user) {
      throw new Error('No wallet account matches that identifier.');
    }
    const hash = await sha256Hex(password);
    if (hash !== user.passwordHash) {
      throw new Error('Invalid password.');
    }
    const token = createId('tok');
    this.db.sessions[token] = user.id;
    this.persist();
    return { token, user: this.sanitizeUser(user) };
  }

  async register({ fullName, handle, phone, email, password, pin }) {
    await this.ensureDb();
    const cleanName = String(fullName || '').trim();
    let cleanHandle = String(handle || '').trim().toLowerCase();
    if (cleanHandle && !cleanHandle.startsWith('@')) cleanHandle = `@${cleanHandle}`;
    const cleanPhone = String(phone || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (cleanName.length < 2) throw new Error('Full name must be at least 2 characters.');
    if (!/^@[a-z0-9_]{3,16}$/.test(cleanHandle)) {
      throw new Error('Handle must be 3–16 letters, numbers, or underscores.');
    }
    if (!cleanEmail.includes('@')) throw new Error('Please provide a valid email address.');
    if (String(password || '').length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }
    if (!/^\d{4}$/.test(String(pin || ''))) {
      throw new Error('Transaction PIN must be exactly 4 digits.');
    }

    const exists = this.db.users.some(
      (u) => u.email.toLowerCase() === cleanEmail || u.handle.toLowerCase() === cleanHandle
    );
    if (exists) {
      throw new Error('An account with that email or handle already exists.');
    }

    const walletId = `WLT-${Math.floor(100000 + Math.random() * 900000)}`;
    const newUser = {
      id: createId('usr'),
      walletId,
      fullName: cleanName,
      handle: cleanHandle,
      email: cleanEmail,
      phone: cleanPhone,
      passwordHash: await sha256Hex(password),
      pinHash: await sha256Hex(String(pin)),
      verified: false,
      balanceCentavos: 500000, // ₱5,000.00 starter bonus
    };

    this.db.users.push(newUser);
    this.db.transactions.unshift({
      id: makeRef('TXN'),
      userId: newUser.id,
      type: 'CASH_IN',
      direction: 'IN',
      counterparty: 'PayPulse Welcome Bonus',
      note: 'Starter balance credit',
      amountCentavos: 500000,
      feeCentavos: 0,
      netCentavos: 500000,
      status: 'Completed',
      createdAt: nowIso(),
    });

    const token = createId('tok');
    this.db.sessions[token] = newUser.id;
    this.persist();
    return { token, user: this.sanitizeUser(newUser) };
  }

  async logout(token) {
    await this.ensureDb();
    if (token && this.db.sessions[token]) {
      delete this.db.sessions[token];
      this.persist();
    }
  }

  async getWalletSnapshot(token) {
    await this.ensureDb();
    const user = this.requireSession(token);
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const userTx = this.db.transactions
      .filter((t) => t.userId === user.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const dailyOutgoingCentavos = userTx
      .filter(
        (t) =>
          t.direction === 'OUT' &&
          t.status !== 'Failed' &&
          new Date(t.createdAt) >= startOfDay
      )
      .reduce((sum, t) => sum + t.amountCentavos, 0);

    return {
      user: this.sanitizeUser(user),
      transactions: userTx,
      dailyOutgoingCentavos,
      dailyLimitCentavos: DAILY_OUTGOING_LIMIT_CENTAVOS,
    };
  }

  async updateProfile(token, { fullName, phone, email }) {
    await this.ensureDb();
    const user = this.requireSession(token);
    const cleanName = String(fullName || '').trim();
    const cleanPhone = String(phone || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (cleanName.length < 2) throw new Error('Full name must be at least 2 characters.');
    if (!cleanEmail.includes('@')) throw new Error('Please enter a valid email.');

    const conflict = this.db.users.some(
      (u) => u.id !== user.id && u.email.toLowerCase() === cleanEmail
    );
    if (conflict) throw new Error('That email is already in use by another account.');

    user.fullName = cleanName;
    user.phone = cleanPhone;
    user.email = cleanEmail;
    this.persist();
    return this.sanitizeUser(user);
  }

  async toggleVerification(token) {
    await this.ensureDb();
    const user = this.requireSession(token);
    user.verified = !user.verified;
    this.persist();
    return this.sanitizeUser(user);
  }

  async changePin(token, currentPin, newPin) {
    await this.ensureDb();
    const user = this.requireSession(token);
    if (!/^\d{4}$/.test(String(currentPin || ''))) {
      throw new Error('Enter your current 4-digit PIN.');
    }
    if (!/^\d{4}$/.test(String(newPin || ''))) {
      throw new Error('New PIN must be exactly 4 digits.');
    }
    const currentHash = await sha256Hex(String(currentPin));
    if (currentHash !== user.pinHash) {
      throw new Error('Current PIN is incorrect.');
    }
    user.pinHash = await sha256Hex(String(newPin));
    this.persist();
  }

  async verifyUserPin(user, pin) {
    if (!/^\d{4}$/.test(String(pin || ''))) {
      throw new Error('Please enter your 4-digit transaction PIN.');
    }
    const hash = await sha256Hex(String(pin));
    if (hash !== user.pinHash) {
      throw new Error('Incorrect transaction PIN.');
    }
  }

  async lookupRecipient(token, query) {
    await this.ensureDb();
    const sender = this.requireSession(token);
    const q = String(query || '').trim().toLowerCase();
    if (!q) throw new Error('Enter a recipient @handle, Wallet ID, or email.');

    const match = this.db.users.find(
      (u) =>
        u.id !== sender.id &&
        (u.handle.toLowerCase() === q ||
          u.walletId.toLowerCase() === q ||
          u.email.toLowerCase() === q)
    );
    if (!match) {
      throw new Error('No active recipient found matching that identifier.');
    }
    return {
      id: match.id,
      fullName: match.fullName,
      handle: match.handle,
      walletId: match.walletId,
      verified: match.verified,
    };
  }

  async getSuggestedPeers(token) {
    await this.ensureDb();
    const sender = this.requireSession(token);
    return this.db.users
      .filter((u) => u.id !== sender.id)
      .map((u) => ({ fullName: u.fullName, handle: u.handle, walletId: u.walletId }));
  }

  async executeP2PTransfer(token, { recipientHandleOrId, amountCentavos, note, pin }) {
    await this.ensureDb();
    const sender = this.requireSession(token);
    await this.verifyUserPin(sender, pin);

    if (!Number.isInteger(amountCentavos) || amountCentavos <= 0) {
      throw new Error('Transfer amount must be greater than ₱0.00.');
    }
    if (amountCentavos > sender.balanceCentavos) {
      throw new Error('Insufficient available balance for this transfer.');
    }

    const snap = await this.getWalletSnapshot(token);
    if (snap.dailyOutgoingCentavos + amountCentavos > DAILY_OUTGOING_LIMIT_CENTAVOS) {
      throw new Error('This transfer exceeds your ₱100,000.00 daily outgoing limit.');
    }

    const q = String(recipientHandleOrId || '').trim().toLowerCase();
    const recipient = this.db.users.find(
      (u) =>
        u.id !== sender.id &&
        (u.handle.toLowerCase() === q ||
          u.walletId.toLowerCase() === q ||
          u.email.toLowerCase() === q)
    );
    if (!recipient) throw new Error('Recipient account could not be verified.');

    const ts = nowIso();
    const cleanNote = String(note || '').trim() || 'P2P Transfer';

    sender.balanceCentavos -= amountCentavos;
    recipient.balanceCentavos += amountCentavos;

    const senderTx = {
      id: makeRef('TXN'),
      userId: sender.id,
      type: 'SEND',
      direction: 'OUT',
      counterparty: `${recipient.fullName} (${recipient.handle})`,
      note: cleanNote,
      amountCentavos,
      feeCentavos: 0,
      netCentavos: amountCentavos,
      status: 'Completed',
      createdAt: ts,
    };

    const recipientTx = {
      id: makeRef('TXN'),
      userId: recipient.id,
      type: 'RECEIVE',
      direction: 'IN',
      counterparty: `${sender.fullName} (${sender.handle})`,
      note: cleanNote,
      amountCentavos,
      feeCentavos: 0,
      netCentavos: amountCentavos,
      status: 'Completed',
      createdAt: ts,
    };

    this.db.transactions.unshift(senderTx, recipientTx);
    this.persist();
    return senderTx;
  }

  async executeCashIn(token, { channel, sourceLabel, amountCentavos }) {
    await this.ensureDb();
    const user = this.requireSession(token);
    if (!Number.isInteger(amountCentavos) || amountCentavos <= 0) {
      throw new Error('Cash-in amount must be greater than ₱0.00.');
    }
    const feeCentavos = computeCashInFeeCentavos(amountCentavos, channel);
    user.balanceCentavos += amountCentavos;

    const tx = {
      id: makeRef('TXN'),
      userId: user.id,
      type: 'CASH_IN',
      direction: 'IN',
      counterparty: `${channel} · ${String(sourceLabel || 'Linked Channel').trim()}`,
      note: 'Wallet top-up',
      amountCentavos,
      feeCentavos,
      netCentavos: amountCentavos,
      status: 'Completed',
      createdAt: nowIso(),
    };

    this.db.transactions.unshift(tx);
    this.persist();
    return tx;
  }

  async executeCashOut(token, { channel, accountLabel, amountCentavos, pin }) {
    await this.ensureDb();
    const user = this.requireSession(token);
    await this.verifyUserPin(user, pin);

    if (!Number.isInteger(amountCentavos) || amountCentavos <= 0) {
      throw new Error('Withdrawal amount must be greater than ₱0.00.');
    }

    const feeCentavos = computeCashOutFeeCentavos(amountCentavos, channel);
    const totalDebitCentavos = amountCentavos + feeCentavos;

    if (totalDebitCentavos > user.balanceCentavos) {
      throw new Error('Insufficient balance to cover withdrawal amount plus fee.');
    }

    const snap = await this.getWalletSnapshot(token);
    if (snap.dailyOutgoingCentavos + amountCentavos > DAILY_OUTGOING_LIMIT_CENTAVOS) {
      throw new Error('Withdrawal exceeds your daily outgoing limit.');
    }

    user.balanceCentavos -= totalDebitCentavos;
    const status = channel === 'INSTAPAY_BANK' ? 'Completed' : 'Pending';

    const tx = {
      id: makeRef('TXN'),
      userId: user.id,
      type: 'CASH_OUT',
      direction: 'OUT',
      counterparty: `${channel === 'INSTAPAY_BANK' ? 'InstaPay' : 'PESONet'} · ${String(accountLabel || 'Bank Account').trim()}`,
      note: status === 'Pending' ? 'Batch bank settlement (1 business day)' : 'Instant bank transfer',
      amountCentavos,
      feeCentavos,
      netCentavos: totalDebitCentavos,
      status,
      createdAt: nowIso(),
    };

    this.db.transactions.unshift(tx);
    this.persist();
    return tx;
  }
}

/* ==========================================================================
   3. UI CONTROLLER, MODALS & EVENT BINDINGS
   ========================================================================== */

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

async function refreshAll() {
  if (!state.token) {
    state.snapshot = null;
    syncViewVisibility();
    return;
  }
  try {
    state.snapshot = await service.getWalletSnapshot(state.token);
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

/* MODALS */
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

async function openSendModal() {
  const peers = await service.getSuggestedPeers(state.token);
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

  async function runLookup() {
    errEl.textContent = '';
    try {
      const found = await service.lookupRecipient(state.token, recInput.value);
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

    const recipient = await runLookup();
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
      await refreshAll();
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

  form.addEventListener('submit', async (e) => {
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
      const tx = await service.executeCashIn(state.token, {
        channel: form.channel.value,
        sourceLabel: form.source.value,
        amountCentavos,
      });
      await refreshAll();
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
      await refreshAll();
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

el.btnDemoLogin.addEventListener('click', () => {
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
    await refreshAll();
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
    await refreshAll();
    showToast('Wallet created with ₱5,000.00 starter balance!', 'success');
  } catch (err) {
    el.registerError.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

el.logoutBtn.addEventListener('click', async () => {
  await service.logout(state.token);
  state.token = null;
  sessionStorage.removeItem(SESSION_KEY);
  await refreshAll();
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
  if (state.snapshot?.user?.walletId) {
    navigator.clipboard?.writeText(state.snapshot.user.walletId);
    showToast('Wallet ID copied', 'success');
  }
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

el.profileForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  el.profileMsg.className = 'form-feedback';
  try {
    await service.updateProfile(state.token, {
      fullName: el.profFullname.value,
      phone: el.profPhone.value,
      email: el.profEmail.value,
    });
    await refreshAll();
    el.profileMsg.textContent = 'Profile updated.';
  } catch (err) {
    el.profileMsg.classList.add('error');
    el.profileMsg.textContent = err.message;
  }
});

el.toggleKycBtn.addEventListener('click', async () => {
  await service.toggleVerification(state.token);
  await refreshAll();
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
  await refreshAll();
})();