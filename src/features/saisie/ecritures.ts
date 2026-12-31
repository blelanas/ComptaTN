/**
 * Écritures (journal entries): pure logic, no React. Covered by ecritures.test.ts.
 *
 * - Amounts are whole millimes (see src/lib/money.ts).
 * - An entry is first a *brouillard* (draft): it can be changed or deleted.
 * - It gets its piece number (1, 2, 3… per journal and exercice) when it is first
 *   saved, and keeps it. Validating locks the entry.
 * - Only 8-digit, open accounts take entries; debit and credit must balance to validate.
 */
import { MOUVEMENT_LENGTH, type Account } from '@/features/plan-comptable/accounts';
import type { Exercice } from '@/features/societes/model';
import { csvMontant, toCsv } from '@/lib/csv';
import { arrondi, formatMontant, type Millimes } from '@/lib/money';
import type { Journal, JournalType } from './journaux';

export interface LigneEcriture {
  compte: string;
  libelle: string;
  debit: Millimes;
  credit: Millimes;
}

export type StatutEcriture = 'brouillard' | 'validee';

export interface Ecriture {
  id: string;
  journal: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
  /** N° de pièce: 1, 2, 3… per journal and exercice. 0 until the entry is saved. */
  ordre: number;
  /** N° de facture / référence of the document (optional): invoice, cheque… */
  piece: string;
  libelle: string;
  lignes: LigneEcriture[];
  statut: StatutEcriture;
  /** Set at validation: ACH-2026-00001 (journal, exercice, piece number). Empty for drafts. */
  numero: string;
  creePar: string;
  creeLe: string;
  validePar: string;
  valideLe: string;
  /** Set on the entries created from a file: the whole import can be cancelled. */
  importId?: string;
  /** Correcting entry (réimputation): the lines it moves, « id#index ». */
  corrige?: string[];
}

export type EcritureDraft = Pick<Ecriture, 'journal' | 'date' | 'piece' | 'libelle' | 'lignes'> & {
  /** Piece number wanted; left out = the next one. */
  ordre?: number;
};

export const ORDRE_MAX = 999_999;

export const PIECE_MAX = 40;
export const LIBELLE_ECRITURE_MAX = 120;
export const LIGNES_MAX = 200;
/** An opening balance carries one line per account: it can be much longer. */
export const LIGNES_MAX_AN = 2000;

export function newEcritureId(): string {
  return `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyLigne(): LigneEcriture {
  return { compte: '', libelle: '', debit: 0, credit: 0 };
}

export function isEmptyLigne(l: LigneEcriture): boolean {
  return !l.compte.trim() && l.debit === 0 && l.credit === 0;
}

// ───────────────────────────── Periods ─────────────────────────────

/** '2026-03-15' → '2026-03'. Entries are stored month by month. */
export function moisDe(date: string): string {
  return date.slice(0, 7);
}

/** Every month of the exercice, in order: ['2026-01', …, '2026-12']. */
export function moisDeExercice(exercice: Pick<Exercice, 'debut' | 'fin'>): string[] {
  const out: string[] = [];
  let [y, m] = exercice.debut.slice(0, 7).split('-').map(Number);
  const [endY, endM] = exercice.fin.slice(0, 7).split('-').map(Number);
  while (y < endY || (y === endY && m <= endM)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    if (out.length > 36) break;
  }
  return out;
}

const MOIS_NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** '2026-03' → 'Mars 2026' (or 'Mars' when short). */
export function moisLabel(mois: string, short = false): string {
  const [y, m] = mois.split('-').map(Number);
  const nom = MOIS_NOMS[m - 1] ?? mois;
  const cap = nom.charAt(0).toUpperCase() + nom.slice(1);
  return short ? cap : `${cap} ${y}`;
}

/** Last day of a month: '2026-02' → '2026-02-28'. */
export function finDeMois(mois: string): string {
  const [y, m] = mois.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${mois}-${String(last).padStart(2, '0')}`;
}

export function isValidIsoDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

// ───────────────────────────── Totals and checks ─────────────────────────────

export interface Totaux {
  debit: Millimes;
  credit: Millimes;
  /** debit − credit: 0 when the entry balances. */
  ecart: Millimes;
}

export function totaux(lignes: LigneEcriture[]): Totaux {
  let debit = 0;
  let credit = 0;
  for (const l of lignes) {
    debit += l.debit;
    credit += l.credit;
  }
  return { debit, credit, ecart: debit - credit };
}

export interface LigneErrors {
  compte?: string;
  montant?: string;
}

export interface EcritureErrors {
  journal?: string;
  date?: string;
  ordre?: string;
  piece?: string;
  libelle?: string;
  /** Errors per line index (empty lines are ignored). */
  lignes: Record<number, LigneErrors>;
  /** Problems about the whole entry: no lines, not balanced… */
  global?: string;
}

export function hasErrors(errors: EcritureErrors): boolean {
  return Boolean(
    errors.journal || errors.date || errors.ordre || errors.piece || errors.libelle || errors.global || Object.keys(errors.lignes).length > 0,
  );
}

export interface ValidationContext {
  accounts: Account[];
  journaux: Journal[];
  exercice: Pick<Exercice, 'debut' | 'fin' | 'statut'>;
}

/**
 * @param pourValider true for validation (must balance); false to save a draft
 * (may be unbalanced, so work can be finished later).
 */
export function validateEcriture(draft: EcritureDraft, ctx: ValidationContext, pourValider: boolean): EcritureErrors {
  const errors: EcritureErrors = { lignes: {} };
  const journal = ctx.journaux.find((j) => j.code === draft.journal);
  if (!journal) errors.journal = 'Choisissez un journal.';
  else if (!journal.actif) errors.journal = 'Ce journal est fermé.';

  if (ctx.exercice.statut === 'cloture') errors.date = 'Cet exercice est clôturé.';
  else if (!isValidIsoDate(draft.date)) errors.date = 'Date invalide.';
  else if (draft.date < ctx.exercice.debut || draft.date > ctx.exercice.fin) errors.date = 'La date doit être dans l’exercice.';

  if (draft.ordre !== undefined && (!Number.isInteger(draft.ordre) || draft.ordre < 1 || draft.ordre > ORDRE_MAX)) {
    errors.ordre = 'Un nombre : 1, 2, 3…';
  }
  if (draft.piece.trim().length > PIECE_MAX) errors.piece = `${PIECE_MAX} caractères au maximum.`;
  const libelle = draft.libelle.trim();
  if (libelle.length > LIBELLE_ECRITURE_MAX) errors.libelle = `${LIBELLE_ECRITURE_MAX} caractères au maximum.`;
  else if (!libelle && pourValider) errors.libelle = 'Le libellé est obligatoire.';

  const byNumero = new Map(ctx.accounts.map((a) => [a.numero, a]));
  const lignes = draft.lignes.filter((l) => !isEmptyLigne(l));
  draft.lignes.forEach((l, i) => {
    if (isEmptyLigne(l)) return;
    const e: LigneErrors = {};
    const compte = l.compte.trim();
    const account = byNumero.get(compte);
    if (!compte) e.compte = 'Compte obligatoire.';
    else if (!account) e.compte = 'Compte inconnu.';
    else if (compte.length !== MOUVEMENT_LENGTH) e.compte = 'Regroupement : choisissez un compte à 8 chiffres.';
    else if (!account.actif) e.compte = 'Compte fermé.';
    if (l.debit < 0 || l.credit < 0) e.montant = 'Montant négatif.';
    else if (l.debit > 0 && l.credit > 0) e.montant = 'Débit ou crédit, pas les deux.';
    else if (l.debit === 0 && l.credit === 0) e.montant = 'Montant manquant.';
    if (e.compte || e.montant) errors.lignes[i] = e;
  });

  if (lignes.length === 0) errors.global = 'Ajoutez au moins une ligne.';
  else if (lignes.length > (journal?.type === 'an' ? LIGNES_MAX_AN : LIGNES_MAX)) {
    errors.global = `${journal?.type === 'an' ? LIGNES_MAX_AN : LIGNES_MAX} lignes au maximum.`;
  } else if (pourValider) {
    const t = totaux(lignes);
    if (lignes.length < 2) errors.global = 'Une écriture a au moins deux lignes.';
    else if (t.ecart !== 0) errors.global = `L’écriture n’est pas équilibrée (écart ${formatMontant(Math.abs(t.ecart))}).`;
  }
  return errors;
}

/** Trims texts and drops empty lines; line labels default to the entry label. */
export function cleanEcriture(draft: EcritureDraft): EcritureDraft {
  const libelle = draft.libelle.trim();
  return {
    journal: draft.journal,
    date: draft.date,
    ...(draft.ordre ? { ordre: draft.ordre } : {}),
    piece: draft.piece.trim(),
    libelle,
    lignes: draft.lignes
      .filter((l) => !isEmptyLigne(l))
      .map((l) => ({ compte: l.compte.trim(), libelle: l.libelle.trim() || libelle, debit: l.debit, credit: l.credit })),
  };
}

/** Amount to put on a new line so that the entry balances. */
export function ligneDEquilibre(lignes: LigneEcriture[]): Pick<LigneEcriture, 'debit' | 'credit'> {
  const { ecart } = totaux(lignes);
  return ecart > 0 ? { debit: 0, credit: ecart } : { debit: -ecart, credit: 0 };
}

// ───────────────────────────── Numbering ─────────────────────────────

/** ACH-2026-00012 */
export function formatNumero(journal: string, annee: number, sequence: number): string {
  return `${journal}-${annee}-${String(sequence).padStart(5, '0')}`;
}

/**
 * Order in which drafts are numbered when validated together: by date, then
 * by creation time, so numbers follow the chronology.
 */
export function ordreDeValidation(ecritures: Ecriture[]): Ecriture[] {
  return [...ecritures].sort((a, b) => a.date.localeCompare(b.date) || a.creeLe.localeCompare(b.creeLe));
}

// ───────────────────────────── Quick entry ─────────────────────────────

export const TAUX_TVA = [19, 13, 7, 0] as const;
export type TauxTva = (typeof TAUX_TVA)[number];

/** Droit de timbre on invoices (1 TND). */
export const DROIT_DE_TIMBRE: Millimes = 1000;

/** Default accounts used by quick entries (SCE, 8 digits). */
export const COMPTES = {
  achats: '60700000',
  ventes: '70700000',
  tvaDeductible: '43662000',
  tvaCollectee: '43650000',
  timbreCollecte: '43740000',
  timbreCharge: '66500000',
  fournisseurs: '40100000',
  clients: '41100000',
};

export interface SaisieRapide {
  journalType: JournalType;
  /** Account of the tiers (40100001…) or a generic one. */
  compteTiers: string;
  /** Sales or purchase account (60700000, 70700000…). */
  compteHT: string;
  /** Invoices: amount before tax (HT). Payments: amount received or paid. */
  montant: Millimes;
  taux: TauxTva;
  /** Adds the 1 TND droit de timbre to the total. */
  timbre: boolean;
  /** Bank or cash account for payments (BQ / CAI journals). */
  contrepartie: string;
  /** For payments: received from a customer (true) or paid to a supplier (false). */
  encaissement: boolean;
  libelle: string;
}

export interface Ventilation {
  ht: Millimes;
  tva: Millimes;
  timbre: Millimes;
  ttc: Millimes;
}

/** HT → TVA (rounded to the millime), timbre and total TTC. */
export function ventiler(ht: Millimes, taux: TauxTva, timbre: boolean): Ventilation {
  if (ht <= 0) return { ht: 0, tva: 0, timbre: 0, ttc: 0 };
  const tva = arrondi((ht * taux) / 100);
  const t = timbre ? DROIT_DE_TIMBRE : 0;
  return { ht, tva, timbre: t, ttc: ht + tva + t };
}

/**
 * Lines of a quick entry:
 * - achats: D charge HT, D TVA déductible, D timbre, C fournisseur TTC;
 * - ventes: D client TTC, C produit HT, C TVA collectée, C timbre;
 * - banque / caisse: D banque, C client (encaissement) or D fournisseur, C banque.
 */
export function genererLignes(s: SaisieRapide): LigneEcriture[] {
  const lib = s.libelle.trim();
  const line = (compte: string, debit: Millimes, credit: Millimes): LigneEcriture => ({ compte, libelle: lib, debit, credit });
  if (s.montant <= 0) return [];
  if (s.journalType === 'banque' || s.journalType === 'caisse') {
    return s.encaissement
      ? [line(s.contrepartie, s.montant, 0), line(s.compteTiers, 0, s.montant)]
      : [line(s.compteTiers, s.montant, 0), line(s.contrepartie, 0, s.montant)];
  }
  const v = ventiler(s.montant, s.taux, s.timbre);
  return lignesFacture({ ventes: s.journalType === 'ventes', compteTiers: s.compteTiers, bases: [{ compte: s.compteHT, ht: v.ht }], tva: v.tva, timbre: v.timbre, libelle: lib });
}

export interface Facture {
  ventes: boolean;
  compteTiers: string;
  /** Amounts before tax, per sales or purchase account. */
  bases: { compte: string; ht: Millimes }[];
  tva: Millimes;
  timbre: Millimes;
  libelle: string;
}

/** Lines of an invoice; with negative amounts (avoir), debit and credit are swapped. */
export function lignesFacture({ ventes, compteTiers, bases, tva, timbre, libelle }: Facture): LigneEcriture[] {
  /** Positive = debit. */
  const line = (compte: string, montant: Millimes): LigneEcriture[] =>
    montant === 0 ? [] : [{ compte, libelle, debit: Math.max(montant, 0), credit: Math.max(-montant, 0) }];
  const ttc = bases.reduce((t, b) => t + b.ht, 0) + tva + timbre;
  if (ventes) {
    return [
      ...line(compteTiers, ttc),
      ...bases.flatMap((b) => line(b.compte, -b.ht)),
      ...line(COMPTES.tvaCollectee, -tva),
      ...line(COMPTES.timbreCollecte, -timbre),
    ];
  }
  return [
    ...bases.flatMap((b) => line(b.compte, b.ht)),
    ...line(COMPTES.tvaDeductible, tva),
    ...line(COMPTES.timbreCharge, timbre),
    ...line(compteTiers, -ttc),
  ];
}

/** Quick entry exists for these journals; OD and AN use the line grid only. */
export function saisieRapideDisponible(type: JournalType): boolean {
  return type === 'achats' || type === 'ventes' || type === 'banque' || type === 'caisse';
}

// ───────────────────────────── Balances and search ─────────────────────────────

export interface Solde {
  debit: Millimes;
  credit: Millimes;
}

/** Debit and credit totals per account. */
export function soldesParCompte(ecritures: Ecriture[]): Map<string, Solde> {
  const out = new Map<string, Solde>();
  for (const e of ecritures) {
    for (const l of e.lignes) {
      const s = out.get(l.compte) ?? { debit: 0, credit: 0 };
      s.debit += l.debit;
      s.credit += l.credit;
      out.set(l.compte, s);
    }
  }
  return out;
}

/** Sum of (debit − credit) of every account starting with one of the prefixes. */
export function soldeDesComptes(soldes: Map<string, Solde>, prefixes: string[]): Millimes {
  let total = 0;
  for (const [compte, s] of soldes) {
    if (prefixes.some((p) => compte.startsWith(p))) total += s.debit - s.credit;
  }
  return total;
}

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** Search in number, piece, labels, accounts and amounts (« 1191 », « 1 191,000 »). */
export function matchesEcriture(e: Ecriture, query: string): boolean {
  const q = normalize(query.trim());
  if (!q) return true;
  const digits = q.replace(/[\s., ]/g, '');
  const haystack = normalize([e.numero, `n°${e.ordre}`, e.piece, e.libelle, e.journal, ...e.lignes.flatMap((l) => [l.compte, l.libelle])].join(' '));
  if (haystack.includes(q)) return true;
  if (/^\d+$/.test(digits)) {
    return e.lignes.some((l) => {
      const amount = l.debit || l.credit;
      const asText = String(amount / 1000).replace('.', '');
      return String(amount).startsWith(digits) || asText.startsWith(digits) || String(Math.floor(amount / 1000)) === digits;
    });
  }
  return false;
}

export function sortEcritures(ecritures: Ecriture[]): Ecriture[] {
  return [...ecritures].sort(
    (a, b) => a.date.localeCompare(b.date) || a.journal.localeCompare(b.journal) || a.ordre - b.ordre || a.creeLe.localeCompare(b.creeLe),
  );
}

/** Accounts used by at least one entry (cannot be deleted). */
export function comptesUtilises(ecritures: Ecriture[]): Set<string> {
  return new Set(ecritures.flatMap((e) => e.lignes.map((l) => l.compte)));
}

// ───────────────────────────── CSV export ─────────────────────────────

/** One row per line, semicolon-separated + UTF-8 BOM (opens in French Excel). */
export function ecrituresToCsv(ecritures: Ecriture[]): string {
  const rows = [['Journal', 'N° de pièce', 'Date', 'N° de facture / Référence', 'Compte', 'Libellé', 'Débit', 'Crédit', 'Statut']];
  for (const e of sortEcritures(ecritures)) {
    const [y, m, d] = e.date.split('-');
    for (const l of e.lignes) {
      rows.push([
        e.journal,
        e.ordre ? String(e.ordre) : '',
        `${d}/${m}/${y}`,
        e.piece,
        l.compte,
        l.libelle || e.libelle,
        csvMontant(l.debit),
        csvMontant(l.credit),
        e.statut === 'validee' ? 'Validée' : 'Brouillard',
      ]);
    }
  }
  return toCsv(rows);
}

/** Entries of one journal in one month. */
export interface Folio {
  journal: string;
  mois: string;
  pieces: number;
  brouillards: number;
  debit: Millimes;
  credit: Millimes;
}

/** One line per journal and month that has entries: latest month first, then the order of the journals. */
export function foliosDe(ecritures: Ecriture[], codes: string[]): Folio[] {
  const parCle = new Map<string, Folio>();
  for (const e of ecritures) {
    const mois = moisDe(e.date);
    const cle = `${mois}|${e.journal}`;
    const f = parCle.get(cle) ?? { journal: e.journal, mois, pieces: 0, brouillards: 0, debit: 0, credit: 0 };
    parCle.set(cle, f);
    const t = totaux(e.lignes);
    f.pieces++;
    if (e.statut === 'brouillard') f.brouillards++;
    f.debit += t.debit;
    f.credit += t.credit;
  }
  const rang = (code: string) => (codes.includes(code) ? codes.indexOf(code) : codes.length);
  return [...parCle.values()].sort((a, b) => b.mois.localeCompare(a.mois) || rang(a.journal) - rang(b.journal) || a.journal.localeCompare(b.journal));
}
