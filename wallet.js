// All internal balances, amounts, and fees are stored as integer centavos (minor units).
// 100 centavos = 1.00 PHP. USD display uses a fixed display conversion rate for UI preview.
const USD_PER_PHP = 0.0175;
export const DAILY_OUTGOING_LIMIT_CENTAVOS = 10000000; // ₱100,000.00

export function parseMajorToCentavos(rawValue) {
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

export function formatMoney(centavos, currency = 'PHP', masked = false) {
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

export function formatSignedMoney(centavos, direction, currency = 'PHP') {
  const sign = direction === 'IN' ? '+' : '-';
  return `${sign}${formatMoney(Math.abs(centavos), currency, false)}`;
}

export function computeCashInFeeCentavos(amountCentavos, channel) {
  if (!Number.isFinite(amountCentavos) || amountCentavos <= 0) return 0;
  if (channel === 'INSTAPAY') return 1000; // ₱10.00 flat
  if (channel === 'CARD') return Math.max(1500, Math.round(amountCentavos * 0.015)); // 1.5%, min ₱15
  if (channel === 'OTC') return 1500; // ₱15.00 flat
  return 0;
}

export function computeCashOutFeeCentavos(amountCentavos, channel) {
  if (!Number.isFinite(amountCentavos) || amountCentavos <= 0) return 0;
  if (channel === 'INSTAPAY_BANK') return 1500; // ₱15.00
  if (channel === 'PESONET_BANK') return 1000; // ₱10.00 (Pending batch clearing)
  return 1000;
}