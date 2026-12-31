/**
 * Import of the closing balance of last year: it becomes the opening balance of
 * the next exercice. Pure logic, covered by imports.test.ts.
 */
import { MOUVEMENT_LENGTH, validateNumero, type Account } from '@/features/plan-comptable/accounts';
import { COMPTE_REPORT_CREDITEUR, COMPTE_REPORT_DEBITEUR, ouvrirDepuisSoldes, sens } from '@/features/consultation/calculs';
import type { LigneEcriture } from '@/features/saisie/ecritures';
import type { Millimes } from '@/lib/money';
import type { CelluleLue } from '@/lib/tableur';
import type { ChampBalance, Colonnes } from './colonnes';
import { completer, lireCompte, lireDate, lireMontant, texteDe } from './valeurs';

export interface LigneBalanceLue {
  /** Line number in the file. */
  rang: number;
  compte: string;
  libelle: string;
  /** Closing balance: debit − credit. */
  solde: Millimes;
  erreur?: string;
}

export interface BalanceLue {
  lignes: LigneBalanceLue[];
  /** Totals and subtotals left out. */
  totaux: number;
  /** Accounts outside the balance sheet and the result (classes 0, 8, 9). */
  horsBilan: number;
}

const estTotal = (t: string) => /\b(total|totaux|classe|cumul|report|solde|balance|resultat)\b/i.test(t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));

/** « 12O0,000 » is an amount badly written; « Solde débiteur » or a date is a title repeated on each page. */
const estMontantMalEcrit = (c: CelluleLue | undefined) => {
  const t = texteDe(c);
  return lireMontant(c) === null && /\d/.test(t) && !/[a-zà-ÿ]{4,}/i.test(t) && !lireDate(c);
};

/** @param debut index of the first row after the headers. */
export function lireBalance(rows: CelluleLue[][], debut: number, c: Colonnes<ChampBalance>): BalanceLue {
  const lues: LigneBalanceLue[] = [];
  let totaux = 0;
  let horsBilan = 0;
  const cell = (row: CelluleLue[], champ: ChampBalance) => (c[champ] === undefined ? undefined : row[c[champ]!]);
  for (let i = debut; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const { compte, nom } = lireCompte(cell(row, 'compte'));
    const libelle = texteDe(cell(row, 'libelle')) || nom;
    const cellules = c.solde !== undefined && c.debit === undefined ? [cell(row, 'solde')] : [cell(row, 'debit'), cell(row, 'credit')];
    const montants = [lireMontant(cellules[0]), cellules.length > 1 ? lireMontant(cellules[1]) : 0];
    const illisible = montants.includes(null);
    const solde = illisible ? 0 : montants[0]! - montants[1]!;
    if (!/^\d+$/.test(compte)) {
      if (estTotal(compte) || (!compte && estTotal(libelle))) totaux++;
      else if (illisible && (cellules.some(estMontantMalEcrit) || montants.some((m) => m))) {
        lues.push({ rang: i + 1, compte, libelle, solde: 0, erreur: 'Montant illisible.' });
      } else if (!illisible && montants.some((m) => m !== 0)) {
        lues.push({ rang: i + 1, compte, libelle, solde, ...(compte ? {} : { erreur: 'Numéro de compte manquant.' }) });
      }
      continue;
    }
    if (illisible) lues.push({ rang: i + 1, compte, libelle, solde: 0, erreur: 'Montant illisible.' });
    else if (/^[089]/.test(compte)) horsBilan++;
    else lues.push({ rang: i + 1, compte, libelle, solde });
  }

  // « 40 », « 401 » above their own accounts are subtotals when they add up to them.
  const numeros = lues.filter((l) => !l.erreur && /^\d+$/.test(l.compte));
  const lignes = lues.filter((l) => {
    if (l.erreur || !/^\d+$/.test(l.compte) || l.compte.length >= MOUVEMENT_LENGTH) return true;
    const sous = numeros.filter((o) => o.compte.length > l.compte.length && o.compte.startsWith(l.compte));
    if (sous.length === 0) {
      // « 3 Stocks 0,000 »: a class that is not used.
      if (l.compte.length > 1 || l.solde !== 0) return true;
      totaux++;
      return false;
    }
    const feuilles = sous.filter((o) => !sous.some((p) => p.compte.length > o.compte.length && p.compte.startsWith(o.compte)));
    if (feuilles.reduce((s, o) => s + o.solde, 0) !== l.solde) return true;
    totaux++;
    return false;
  });
  for (const l of lignes) {
    if (!l.erreur && l.compte.length === 1 && /^\d$/.test(l.compte)) l.erreur = `Le total de la classe ${l.compte} ne correspond pas à ses comptes.`;
  }
  return { lignes, totaux, horsBilan };
}

/** An account of the file that the plan comptable does not have. */
export interface CompteManquant {
  /** As written in the file: the key of the choice made for it. */
  compte: string;
  /** Number it would be created with, null when it cannot be (letters, more than 8 digits…). */
  numero: string | null;
  libelle: string;
  solde: Millimes;
  /** Why the account cannot be used as it is. */
  raison: 'absent' | 'ferme';
}

/** For each missing account: '+' = create it, an account number = use that one, nothing = not decided yet. */
export type ChoixComptes = Record<string, string>;
export const CREER = '+';

export interface OuverturePreparee {
  lignes: LigneEcriture[];
  /** Closing balances of last year, every class, for the comparison column. */
  cloture: { compte: string; debit: Millimes; credit: Millimes }[];
  resultat: Millimes;
  /** Account the result is carried to, null when it is zero. */
  compteReport: string | null;
  /** That account is closed: the opening balance could never be validated. */
  reportFerme: boolean;
  totalDebit: Millimes;
  totalCredit: Millimes;
  manquants: CompteManquant[];
  aCreer: { numero: string; libelle: string }[];
  erreurs: LigneBalanceLue[];
  /** Nothing is left to fix. */
  pret: boolean;
}

export function preparerOuverture(lue: BalanceLue, accounts: Account[], choix: ChoixComptes): OuverturePreparee {
  const plan = new Map(accounts.map((a) => [a.numero, a]));
  const soldes = new Map<string, Millimes>();
  const manquants = new Map<string, CompteManquant>();
  const aCreer = new Map<string, string>();
  let totalDebit = 0;
  let totalCredit = 0;
  for (const l of lue.lignes) {
    if (l.erreur || l.solde === 0) continue;
    totalDebit += Math.max(l.solde, 0);
    totalCredit += Math.max(-l.solde, 0);
    let numero = completer(l.compte);
    const existant = plan.get(numero);
    if (!existant?.actif || numero.length !== MOUVEMENT_LENGTH) {
      const creable = !existant && numero.length === MOUVEMENT_LENGTH && validateNumero(numero, new Set()) === undefined;
      const m = manquants.get(l.compte) ?? { compte: l.compte, numero: creable ? numero : null, libelle: l.libelle, solde: 0, raison: existant ? ('ferme' as const) : ('absent' as const) };
      m.solde += l.solde;
      m.libelle ||= l.libelle;
      manquants.set(l.compte, m);
      const c = choix[l.compte];
      if (c && c !== CREER) numero = c;
      else if (creable) aCreer.set(numero, m.libelle || `Compte ${numero}`);
    }
    soldes.set(numero, (soldes.get(numero) ?? 0) + l.solde);
  }
  const { lignes, resultat } = ouvrirDepuisSoldes(soldes);
  const compteReport = resultat > 0 ? COMPTE_REPORT_CREDITEUR : resultat < 0 ? COMPTE_REPORT_DEBITEUR : null;
  if (compteReport && !plan.has(compteReport)) aCreer.set(compteReport, `Résultats reportés antérieurs (${resultat > 0 ? 'créditeurs' : 'débiteurs'})`);
  const reportFerme = compteReport !== null && plan.get(compteReport)?.actif === false;
  const erreurs = lue.lignes.filter((l) => l.erreur);
  const list = [...manquants.values()];
  return {
    lignes,
    cloture: [...soldes].filter(([, s]) => s !== 0).sort(([a], [b]) => (a < b ? -1 : 1)).map(([compte, s]) => ({ compte, ...sens(s) })),
    resultat,
    compteReport,
    reportFerme,
    totalDebit,
    totalCredit,
    manquants: list,
    aCreer: [...aCreer].map(([numero, libelle]) => ({ numero, libelle })),
    erreurs,
    pret:
      lignes.length > 1 &&
      erreurs.length === 0 &&
      !reportFerme &&
      totalDebit === totalCredit &&
      list.every((m) => (choix[m.compte] === CREER ? m.numero !== null : Boolean(choix[m.compte]))),
  };
}
