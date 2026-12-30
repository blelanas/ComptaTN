/** Reads the cells of an imported file: dates, amounts, accounts. Pure logic, covered by imports.test.ts. */
import { padNumero, normalize } from '@/features/plan-comptable/accounts';
import { isValidIsoDate } from '@/features/saisie/ecritures';
import { MAX_MILLIMES, parseMontant, type Millimes } from '@/lib/money';
import { dateDeSerie, type CelluleLue } from '@/lib/tableur';

export const texteDe = (c: CelluleLue | undefined): string => (c === undefined ? '' : String(c).replace(/\s+/g, ' ').trim());

const MOIS = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
const deux = (n: number) => String(n).padStart(2, '0');

/** « 15/03/2026 », « 15-3-26 », « 2026-03-15 », « 20260315 », « 15 mars 2026 » or an Excel day number → YYYY-MM-DD. */
export function lireDate(c: CelluleLue | undefined): string | null {
  const t = texteDe(c);
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(t) ?? /^((?:19|20)\d{2})(\d{2})(\d{2})$/.exec(t);
  let iso = m ? `${m[1]}-${deux(Number(m[2]))}-${deux(Number(m[3]))}` : null;
  if (!iso) {
    m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?: .*)?$/.exec(t);
    if (m) iso = `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${deux(Number(m[2]))}-${deux(Number(m[1]))}`;
  }
  if (!iso) {
    m = /^(\d{1,2})(?:er)?[ -]([a-z.]+)[ -](\d{4})$/.exec(normalize(t));
    const mois = m ? MOIS.findIndex((x) => m![2].startsWith(x)) : -1;
    if (m && mois >= 0) iso = `${m[3]}-${deux(mois + 1)}-${deux(Number(m[1]))}`;
  }
  if (!iso && /^\d{5}(\.\d+)?$/.test(t) && Number(t) > 20_000 && Number(t) < 80_000) iso = dateDeSerie(Number(t));
  return iso && isValidIsoDate(iso) ? iso : null;
}

/** Amount in millimes; negative when written « -5 », « (5) » or « 5- ». Empty = 0, unreadable = null. */
export function lireMontant(c: CelluleLue | undefined): Millimes | null {
  if (typeof c === 'number') {
    const v = Math.round(c * 1000);
    return Math.abs(v) <= MAX_MILLIMES ? v : null;
  }
  let t = texteDe(c).replace(/[\s\u00a0\u202f]/g, '');
  if (t === '' || /^[-–—]+$/.test(t)) return 0;
  let signe = 1;
  if (/^\(.*\)$/.test(t)) [signe, t] = [-1, t.slice(1, -1)];
  else if (/\d-$/.test(t)) [signe, t] = [-1, t.slice(0, -1)];
  // More than 3 decimals (computed by a formula): round to the millime.
  const longue = /^(-?\d+)[.,](\d{4,})$/.exec(t);
  const v = longue ? Math.round(Number(`${longue[1]}.${longue[2]}`) * 1000) : parseMontant(t);
  return v === null || !(Math.abs(v) <= MAX_MILLIMES) ? null : signe * v || 0;
}

/** 19, « 19 % » or 0,19 → 19. */
export function lireTaux(c: CelluleLue | undefined): number | null {
  const t = texteDe(c).replace(/[%\s]/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return n > 0 && n < 1 ? Math.round(n * 10_000) / 100 : n;
}

/** Account as written: « 401.001 » → 401001, « 40100001 - Sahel » → 40100001 + its name. */
export function lireCompte(c: CelluleLue | undefined): { compte: string; nom: string } {
  const t = texteDe(c);
  const avecNom = /^(\d[\d.]{0,9}\d)\s*[-–:]?\s+(\D.*)$/.exec(t);
  const numero = avecNom?.[1].replace(/\./g, '') ?? '';
  if (avecNom && numero.length <= 8) return { compte: numero, nom: avecNom[2].trim() };
  // « 40100001-Papeterie »: only a full number, « 401-A » may be an account of its own.
  const colle = /^(\d{8})\s*[-–:]\s*(\p{L}.*)$/u.exec(t);
  if (colle) return { compte: colle[1], nom: colle[2] };
  const chiffres = t.replace(/[\s.\-/]/g, '');
  return { compte: /^\d+$/.test(chiffres) ? chiffres : t, nom: '' };
}

/** Short accounts of other programs: 401 → 40100000. */
export const completer = (compte: string): string => (/^\d{2,3}$/.test(compte) ? compte.padEnd(8, '0') : /^\d+$/.test(compte) ? padNumero(compte) : compte);
