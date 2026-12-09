import {
  DAILY_OUTGOING_LIMIT_CENTAVOS,
  computeCashInFeeCentavos,
  computeCashOutFeeCentavos,
} from './money.js';

const STORAGE_KEY = 'paypulse_fullstack_db_v1';

async function sha256Hex(plainText) {
  const data = new TextEncoder().encode(plainText);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function nowIso() {
  return new Date().toISOString();
}

function makeRef(prefix) {
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${rand}`;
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

export class LedgerService {
  constructor() {
    this.db = null;
  }

  async init() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      this.db = JSON.parse(raw);
    } else {
      this.db = await createSeedDatabase();
      this.persist();
    }
  }

  persist() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.db));
  }

  sanitizeUser(user) {
    if (!user) return null;
    const { passwordHash, pinHash, ...safe } = user;
    return safe;
  }

  requireSession(token) {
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
    const token = `tok_${crypto.randomUUID()}`;
    this.db.sessions[token] = user.id;
    this.persist();
    return { token, user: this.sanitizeUser(user) };
  }

  async register({ fullName, handle, phone, email, password, pin }) {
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
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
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

    const token = `tok_${crypto.randomUUID()}`;
    this.db.sessions[token] = newUser.id;
    this.persist();
    return { token, user: this.sanitizeUser(newUser) };
  }

  logout(token) {
    if (token && this.db.sessions[token]) {
      delete this.db.sessions[token];
      this.persist();
    }
  }

  getWalletSnapshot(token) {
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

  updateProfile(token, { fullName, phone, email }) {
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

  toggleVerification(token) {
    const user = this.requireSession(token);
    user.verified = !user.verified;
    this.persist();
    return this.sanitizeUser(user);
  }

  async changePin(token, currentPin, newPin) {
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

  lookupRecipient(token, query) {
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

  getSuggestedPeers(token) {
    const sender = this.requireSession(token);
    return this.db.users
      .filter((u) => u.id !== sender.id)
      .map((u) => ({ fullName: u.fullName, handle: u.handle, walletId: u.walletId }));
  }

  async executeP2PTransfer(token, { recipientHandleOrId, amountCentavos, note, pin }) {
    const sender = this.requireSession(token);
    await this.verifyUserPin(sender, pin);

    if (!Number.isInteger(amountCentavos) || amountCentavos <= 0) {
      throw new Error('Transfer amount must be greater than ₱0.00.');
    }
    if (amountCentavos > sender.balanceCentavos) {
      throw new Error('Insufficient available balance for this transfer.');
    }

    const snap = this.getWalletSnapshot(token);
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

    // Atomic balance updates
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

  executeCashIn(token, { channel, sourceLabel, amountCentavos }) {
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

    const snap = this.getWalletSnapshot(token);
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