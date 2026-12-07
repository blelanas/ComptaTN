/**
 * Amounts in Tunisian dinars, kept as whole **millimes** (1 TND = 1000 millimes).
 * Whole numbers avoid floating-point errors: 0.1 + 0.2 is exact in millimes.
 */

export type Millimes = number;

export const MILLIMES_PER_DINAR = 1000;

/** Largest amount accepted in one field: 999 999 999,999 TND. */
export const MAX_MILLIMES = 999_999_999_999;

/**
 * Reads what the user typed: « 1 191,5 », « 1191.500 », « 1.191,5 », « 12 ».
 * Returns null when the text is not an amount (or has more than 3 decimals).
 * An empty field is 0.
 */
export function parseMontant(text: string): Millimes | null {
  let s = text.trim().replace(/[\s  ]/g, '').replace(/TND|DT/gi, '');
  if (s === '') return 0;
  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  }
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    // Both present: the last one is the decimal separator, the other groups thousands.
    const decimal = lastComma > lastDot ? ',' : '.';
    const group = decimal === ',' ? '.' : ',';
    s = s.split(group).join('').replace(decimal, '.');
  } else if (lastComma >= 0) {
    s = s.replace(',', '.');
  } else if (lastDot >= 0 && (s.match(/\./g) ?? []).length > 1) {
    s = s.split('.').join(''); // 1.191.000 = thousands
  }
  if (!/^\d+(\.\d{0,3})?$/.test(s)) return null;
  const [int, dec = ''] = s.split('.');
  const value = Number(int) * MILLIMES_PER_DINAR + Number(dec.padEnd(3, '0'));
  if (!Number.isSafeInteger(value) || value > MAX_MILLIMES) return null;
  return negative ? -value : value;
}

const formatter = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

/** 1191000 → « 1 191,000 » (always 3 decimals, French grouping). */
export function formatMontant(value: Millimes): string {
  // Intl uses narrow no-break spaces; plain no-break spaces copy better into Excel.
  // `|| 0` turns -0 (e.g. revenue computed as -0) into 0: never show « -0,000 ».
  return formatter.format(value / MILLIMES_PER_DINAR || 0).replace(/ /g, ' ');
}

/** Empty for 0: keeps debit / credit columns readable. */
export function formatMontantOuVide(value: Millimes): string {
  return value === 0 ? '' : formatMontant(value);
}

/** Text to put back in an input: « 1191,5 » style, without grouping. */
export function montantInput(value: Millimes): string {
  if (value === 0) return '';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const int = Math.floor(abs / MILLIMES_PER_DINAR);
  const dec = String(abs % MILLIMES_PER_DINAR).padStart(3, '0').replace(/0+$/, '');
  return `${sign}${int}${dec ? `,${dec}` : ''}`;
}

/** Rounds a millime amount computed with a rate (e.g. TVA) to the nearest millime. */
export function arrondi(value: number): Millimes {
  return Math.round(value);
}
