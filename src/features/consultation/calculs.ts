/**
 * Consultation: grand livre, balance, journal centralisateur and opening balance.
 * Pure logic, no React. Covered by calculs.test.ts.
 *
 * Opening amounts (« à nouveau ») are the entries of the opening-balance journal
 * (type AN) plus everything dated before the start of the chosen period.
 */
import { MOUVEMENT_LENGTH, padNumero, type Account } from '@/features/plan-comptable/accounts';
import { moisDe, sortEcritures, type Ecriture, type LigneEcriture } from '@/features/saisie/ecritures';
import { formatDate } from '@/features/societes/model';
import { csvMontant, toCsv } from '@/lib/csv';
import { parseMontant, type Millimes } from '@/lib/money';

export interface Periode {
  /** ISO dates, both inclusive. */
  du: string;
  au: string;
  /** Include draft entries (brouillards). */
  brouillards: boolean;
}

/** Entries counted for a period: up to its end, drafts only when asked. */
function retenues(ecritures: Ecriture[], periode: Periode): Ecriture[] {
  return ecritures.filter((e) => e.date <= periode.au && (periode.brouillards || e.statut === 'validee'));
}

function isOuverture(e: Ecriture, periode: Periode, journauxAN: Set<string>): boolean {
  return journauxAN.has(e.journal) || e.date < periode.du;
}

/** Debit − credit, split into the two columns of a balance. */
export function sens(solde: Millimes): { debit: Millimes; credit: Millimes } {
  return solde >= 0 ? { debit: solde, credit: 0 } : { debit: 0, credit: -solde };
}

// ───────────────────────────── Balance ─────────────────────────────

export interface MouvementCompte {
  compte: string;
  /** Opening debit and credit totals. */
  ouvDebit: Millimes;
  ouvCredit: Millimes;
  /** Movements of the period. */
  debit: Millimes;
  credit: Millimes;
}

export function mouvementsParCompte(ecritures: Ecriture[], periode: Periode, journauxAN: Set<string>): Map<string, MouvementCompte> {
  const out = new Map<string, MouvementCompte>();
  for (const e of retenues(ecritures, periode)) {
    const ouverture = isOuverture(e, periode, journauxAN);
    for (const l of e.lignes) {
      const m = out.get(l.compte) ?? { compte: l.compte, ouvDebit: 0, ouvCredit: 0, debit: 0, credit: 0 };
      if (ouverture) {
        m.ouvDebit += l.debit;
        m.ouvCredit += l.credit;
      } else {
        m.debit += l.debit;
        m.credit += l.credit;
      }
      out.set(l.compte, m);
    }
  }
  return out;
}

/** compte = 8-digit accounts; '3', '2', '1' = grouped by that many first digits. */
export type NiveauBalance = 'compte' | '3' | '2' | '1';

export interface LigneBalance {
  compte: string;
  libelle: string;
  /** Opening balance (net), movements, closing balance (net). */
  ouvDebit: Millimes;
  ouvCredit: Millimes;
  debit: Millimes;
  credit: Millimes;
  soldeDebit: Millimes;
  soldeCredit: Millimes;
}

export interface Balance {
  lignes: LigneBalance[];
  /** Subtotals per class (first digit), same order as the lines. */
  classes: LigneBalance[];
  total: LigneBalance;
}

function emptyLigne(compte: string, libelle: string): LigneBalance {
  return { compte, libelle, ouvDebit: 0, ouvCredit: 0, debit: 0, credit: 0, soldeDebit: 0, soldeCredit: 0 };
}

function addInto(target: LigneBalance, l: LigneBalance) {
  target.ouvDebit += l.ouvDebit;
  target.ouvCredit += l.ouvCredit;
  target.debit += l.debit;
  target.credit += l.credit;
  target.soldeDebit += l.soldeDebit;
  target.soldeCredit += l.soldeCredit;
}

/**
 * Builds a balance. Opening and closing balances are netted per line, so a
 * balanced set of entries always gives equal debit and credit totals.
 * @param filtre keeps only some accounts (e.g. customers for a balance auxiliaire)
 * @param libelles labels by number (accounts, groups, tiers names)
 */
export function balance(
  mouvements: Map<string, MouvementCompte>,
  niveau: NiveauBalance,
  libelles: (numero: string) => string,
  filtre: (compte: string) => boolean = () => true,
): Balance {
  const grouped = new Map<string, { ouv: Millimes; debit: Millimes; credit: Millimes }>();
  for (const m of mouvements.values()) {
    if (!filtre(m.compte)) continue;
    const key = niveau === 'compte' ? m.compte : m.compte.slice(0, Number(niveau));
    const g = grouped.get(key) ?? { ouv: 0, debit: 0, credit: 0 };
    g.ouv += m.ouvDebit - m.ouvCredit;
    g.debit += m.debit;
    g.credit += m.credit;
    grouped.set(key, g);
  }

  const lignes: LigneBalance[] = [];
  for (const [compte, g] of [...grouped].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const fin = g.ouv + g.debit - g.credit;
    if (g.ouv === 0 && g.debit === 0 && g.credit === 0) continue;
    const ouv = sens(g.ouv);
    const solde = sens(fin);
    lignes.push({
      compte,
      libelle: libelles(compte),
      ouvDebit: ouv.debit,
      ouvCredit: ouv.credit,
      debit: g.debit,
      credit: g.credit,
      soldeDebit: solde.debit,
      soldeCredit: solde.credit,
    });
  }

  const classes = new Map<string, LigneBalance>();
  const total = emptyLigne('', 'Total général');
  for (const l of lignes) {
    const c = l.compte[0];
    const sub = classes.get(c) ?? emptyLigne(c, libelles(c));
    addInto(sub, l);
    classes.set(c, sub);
    addInto(total, l);
  }
  return { lignes, classes: [...classes.values()], total };
}

/** True when the totals of a balance agree (debit = credit in every pair of columns). */
export function balanceEquilibree(total: LigneBalance): boolean {
  return total.ouvDebit === total.ouvCredit && total.debit === total.credit && total.soldeDebit === total.soldeCredit;
}

export function balanceToCsv(b: Balance, avecOuverture: boolean): string {
  const head = ['Compte', 'Libellé'];
  if (avecOuverture) head.push('Ouverture débit', 'Ouverture crédit');
  head.push('Mouvements débit', 'Mouvements crédit', 'Solde débiteur', 'Solde créditeur');
  const row = (l: LigneBalance) => {
    const r = [l.compte, l.libelle];
    if (avecOuverture) r.push(csvMontant(l.ouvDebit), csvMontant(l.ouvCredit));
    r.push(csvMontant(l.debit), csvMontant(l.credit), csvMontant(l.soldeDebit), csvMontant(l.soldeCredit));
    return r;
  };
  return toCsv([head, ...b.lignes.map(row), row({ ...b.total, compte: 'TOTAL' })]);
}

// ───────────────────────────── Grand livre ─────────────────────────────

export interface LigneGrandLivre {
  ecritureId: string;
  date: string;
  journal: string;
  numero: string;
  piece: string;
  libelle: string;
  debit: Millimes;
  credit: Millimes;
  /** Running balance (debit − credit) after this line. */
  solde: Millimes;
  brouillard: boolean;
}

export interface CompteGrandLivre {
  compte: string;
  /** Opening balance (debit − credit). */
  report: Millimes;
  lignes: LigneGrandLivre[];
  debit: Millimes;
  credit: Millimes;
  /** Closing balance (debit − credit). */
  solde: Millimes;
}

/** Accounts with an opening balance or movements in the period, in number order. */
export function grandLivre(
  ecritures: Ecriture[],
  periode: Periode,
  journauxAN: Set<string>,
  filtre: (compte: string) => boolean = () => true,
): CompteGrandLivre[] {
  const comptes = new Map<string, CompteGrandLivre>();
  const get = (compte: string) => {
    let c = comptes.get(compte);
    if (!c) {
      c = { compte, report: 0, lignes: [], debit: 0, credit: 0, solde: 0 };
      comptes.set(compte, c);
    }
    return c;
  };
  for (const e of sortEcritures(retenues(ecritures, periode))) {
    const ouverture = isOuverture(e, periode, journauxAN);
    for (const l of e.lignes) {
      if (!filtre(l.compte)) continue;
      const c = get(l.compte);
      if (ouverture) {
        c.report += l.debit - l.credit;
        continue;
      }
      c.debit += l.debit;
      c.credit += l.credit;
      c.lignes.push({
        ecritureId: e.id,
        date: e.date,
        journal: e.journal,
        numero: e.numero,
        piece: e.piece,
        libelle: l.libelle || e.libelle,
        debit: l.debit,
        credit: l.credit,
        solde: 0,
        brouillard: e.statut === 'brouillard',
      });
    }
  }
  const out = [...comptes.values()].filter((c) => c.report !== 0 || c.lignes.length > 0);
  for (const c of out) {
    let running = c.report;
    for (const l of c.lignes) {
      running += l.debit - l.credit;
      l.solde = running;
    }
    c.solde = running;
  }
  return out.sort((a, b) => (a.compte < b.compte ? -1 : a.compte > b.compte ? 1 : 0));
}

/** « 1 191,000 D » / « 800,000 C » style: positive = debit. */
export function soldeCsv(solde: Millimes): string {
  if (solde === 0) return '0,000';
  return `${csvMontant(Math.abs(solde))} ${solde > 0 ? 'D' : 'C'}`;
}

export function grandLivreToCsv(comptes: CompteGrandLivre[], libelles: (numero: string) => string): string {
  const rows = [['Compte', 'Libellé du compte', 'Date', 'Journal', 'N°', 'Pièce', 'Libellé', 'Débit', 'Crédit', 'Solde']];
  for (const c of comptes) {
    const nom = libelles(c.compte);
    rows.push([c.compte, nom, '', '', '', '', 'Report à nouveau', '', '', soldeCsv(c.report)]);
    for (const l of c.lignes) {
      rows.push([
        c.compte,
        nom,
        formatDate(l.date),
        l.journal,
        l.brouillard ? 'Brouillard' : l.numero,
        l.piece,
        l.libelle,
        csvMontant(l.debit),
        csvMontant(l.credit),
        soldeCsv(l.solde),
      ]);
    }
    rows.push([c.compte, nom, '', '', '', '', 'Total du compte', csvMontant(c.debit), csvMontant(c.credit), soldeCsv(c.solde)]);
  }
  return toCsv(rows);
}

// ───────────────────────────── Journal centralisateur ─────────────────────────────

export interface TotalJournal {
  debit: Millimes;
  credit: Millimes;
  ecritures: number;
}

export interface Centralisateur {
  /** mois (YYYY-MM) → journal code → totals. */
  cellules: Map<string, Map<string, TotalJournal>>;
  parJournal: Map<string, TotalJournal>;
  parMois: Map<string, TotalJournal>;
  total: TotalJournal;
}

const zero = (): TotalJournal => ({ debit: 0, credit: 0, ecritures: 0 });

function addTotal(t: TotalJournal, debit: Millimes, credit: Millimes) {
  t.debit += debit;
  t.credit += credit;
  t.ecritures += 1;
}

export function centralisateur(ecritures: Ecriture[], brouillards: boolean): Centralisateur {
  const out: Centralisateur = { cellules: new Map(), parJournal: new Map(), parMois: new Map(), total: zero() };
  for (const e of ecritures) {
    if (!brouillards && e.statut !== 'validee') continue;
    let debit = 0;
    let credit = 0;
    for (const l of e.lignes) {
      debit += l.debit;
      credit += l.credit;
    }
    const mois = moisDe(e.date);
    const row = out.cellules.get(mois) ?? new Map<string, TotalJournal>();
    out.cellules.set(mois, row);
    const cell = row.get(e.journal) ?? zero();
    row.set(e.journal, cell);
    addTotal(cell, debit, credit);
    const j = out.parJournal.get(e.journal) ?? zero();
    out.parJournal.set(e.journal, j);
    addTotal(j, debit, credit);
    const m = out.parMois.get(mois) ?? zero();
    out.parMois.set(mois, m);
    addTotal(m, debit, credit);
    addTotal(out.total, debit, credit);
  }
  return out;
}

// ───────────────────────────── Opening balance ─────────────────────────────

/** Where the previous result goes when it is carried forward (SCE 1211 / 1218). */
export const COMPTE_REPORT_CREDITEUR = '12110000';
export const COMPTE_REPORT_DEBITEUR = '12180000';

export interface ReportANouveau {
  lignes: LigneEcriture[];
  /** Result of the previous exercice (produits − charges); positive = profit. */
  resultat: Millimes;
  /** Draft entries of the previous exercice (included, but worth validating first). */
  brouillards: number;
}

/**
 * Opening lines from the entries of the previous exercice:
 * balance-sheet accounts (classes 1 to 5) keep their closing balance, and the
 * result (classes 6 and 7) goes to « résultats reportés ».
 */
export function reportANouveau(ecrituresPrecedentes: Ecriture[]): ReportANouveau {
  const net = new Map<string, Millimes>();
  let resultat = 0;
  let brouillards = 0;
  for (const e of ecrituresPrecedentes) {
    if (e.statut === 'brouillard') brouillards++;
    for (const l of e.lignes) {
      const classe = l.compte[0];
      if (classe === '6' || classe === '7') resultat += l.credit - l.debit;
      else net.set(l.compte, (net.get(l.compte) ?? 0) + l.debit - l.credit);
    }
  }
  if (resultat > 0) net.set(COMPTE_REPORT_CREDITEUR, (net.get(COMPTE_REPORT_CREDITEUR) ?? 0) - resultat);
  if (resultat < 0) net.set(COMPTE_REPORT_DEBITEUR, (net.get(COMPTE_REPORT_DEBITEUR) ?? 0) - resultat);
  const lignes = [...net]
    .filter(([, solde]) => solde !== 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([compte, solde]) => ({ compte, libelle: '', ...sens(solde) }));
  return { lignes, resultat, brouillards };
}

/** The exercice that ends right before this one starts, if any. */
export function exercicePrecedent<T extends { debut: string; fin: string }>(courant: T, exercices: T[]): T | undefined {
  return exercices.filter((e) => e.fin < courant.debut).sort((a, b) => (a.fin < b.fin ? 1 : -1))[0];
}

export interface LigneImport {
  /** Line number in the file (1-based). */
  ligne: number;
  compte: string;
  debit: Millimes;
  credit: Millimes;
  erreur?: string;
}

/**
 * Reads an opening balance exported from another software. Accepted columns
 * (with or without a header row, separated by « ; », tab or « , »):
 * - compte ; débit ; crédit
 * - compte ; libellé ; débit ; crédit
 * - compte ; solde (negative = credit)
 */
export function parseBalanceImport(text: string, accounts: Account[]): LigneImport[] {
  const known = new Set(accounts.map((a) => a.numero));
  const out: LigneImport[] = [];
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    const sep = raw.includes(';') ? ';' : raw.includes('\t') ? '\t' : ',';
    const cells = raw.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, '$1').trim());
    const compte = padNumero(cells[0].replace(/\s/g, ''));
    if (!/^\d+$/.test(compte)) return; // header or comment line
    const row: LigneImport = { ligne: i + 1, compte, debit: 0, credit: 0 };
    let amounts: string[];
    if (cells.length >= 4) amounts = [cells[2], cells[3]];
    else if (cells.length === 3) amounts = [cells[1], cells[2]];
    else amounts = [cells[1] ?? ''];

    if (amounts.length === 1) {
      const text = amounts[0].replace(/\s/g, '');
      const negative = text.startsWith('-') || /^\(.*\)$/.test(text);
      const value = parseMontant(text.replace(/^-|[()]/g, ''));
      if (value === null) row.erreur = 'Montant illisible.';
      else if (negative) row.credit = value;
      else row.debit = value;
    } else {
      const d = parseMontant(amounts[0]);
      const c = parseMontant(amounts[1]);
      if (d === null || c === null || d < 0 || c < 0) row.erreur = 'Montant illisible.';
      else {
        // Both filled: keep the net amount on one side.
        const s = sens(d - c);
        row.debit = s.debit;
        row.credit = s.credit;
      }
    }
    // An account with a zero balance needs no opening line.
    if (!row.erreur && row.debit === 0 && row.credit === 0) return;
    if (!row.erreur) {
      if (compte.length !== MOUVEMENT_LENGTH) row.erreur = 'Le compte doit avoir 8 chiffres.';
      else if (!known.has(compte)) row.erreur = 'Compte absent du plan comptable.';
    }
    out.push(row);
  });
  return out;
}
