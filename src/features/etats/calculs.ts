/**
 * Bilan and état de résultat from the entries of an exercice.
 * Pure logic, no React. Covered by calculs.test.ts.
 *
 * The result is always produits − charges, so the bilan and the état de résultat
 * agree by construction, and the bilan balances whenever the entries do.
 */
import type { Ecriture } from '@/features/saisie/ecritures';
import type { Millimes } from '@/lib/money';
import { estCoteCredit, rubriqueDe, type RubriqueId } from './rubriques';

export interface CompteRubrique {
  compte: string;
  /** Signed like its line: positive adds to it. */
  montant: Millimes;
}

export interface Etats {
  /** Balance (debit − credit) of every account that moved. */
  soldes: Map<string, Millimes>;
  rubriques: Map<RubriqueId, { total: Millimes; comptes: CompteRubrique[] }>;
  /** Produits − charges: positive = profit. */
  resultat: Millimes;
}

export interface Arrete {
  /** Closing date, included. */
  au: string;
  /** Include draft entries (brouillards). */
  brouillards: boolean;
}

export function soldesAu(ecritures: Ecriture[], { au, brouillards }: Arrete): Map<string, Millimes> {
  const soldes = new Map<string, Millimes>();
  for (const e of ecritures) {
    if (e.date > au || (!brouillards && e.statut !== 'validee')) continue;
    for (const l of e.lignes) soldes.set(l.compte, (soldes.get(l.compte) ?? 0) + l.debit - l.credit);
  }
  return soldes;
}

export function etatsDepuisSoldes(soldes: Map<string, Millimes>): Etats {
  const rubriques: Etats['rubriques'] = new Map();
  let resultat = 0;
  for (const [compte, solde] of [...soldes].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (solde === 0) continue;
    if (compte[0] === '6' || compte[0] === '7') resultat -= solde;
    const id = rubriqueDe(compte, solde);
    if (!id) continue;
    const r = rubriques.get(id) ?? { total: 0, comptes: [] };
    const montant = estCoteCredit(id) ? -solde : solde;
    r.total += montant;
    r.comptes.push({ compte, montant });
    rubriques.set(id, r);
  }
  return { soldes, rubriques, resultat };
}

export const calculerEtats = (ecritures: Ecriture[], arrete: Arrete): Etats => etatsDepuisSoldes(soldesAu(ecritures, arrete));

// ───────────────────────────── Lines of the statements ─────────────────────────────

export type TypeEtat = 'bilan' | 'resultat';

/** titre = heading without amount, net = after depreciation, soustotal / total = bold. */
export type NiveauLigne = 'titre' | 'section' | 'ligne' | 'moins' | 'net' | 'soustotal' | 'total';

export interface LigneEtat {
  id: string;
  label: string;
  niveau: NiveauLigne;
  /** Set on the lines made of accounts: they can be opened to see them. */
  rubrique?: RubriqueId;
  /** The line shows the opposite of the rubrique (charges taken off the result). */
  oppose?: boolean;
  /** Printed only when this rubrique has an amount (« moins : provisions » and its net). */
  siRubrique?: RubriqueId;
  /** Name of the line when it is read on its own, away from the line above. */
  labelSeul?: string;
  valeur?: (e: Etats) => Millimes;
}

const v = (e: Etats, ...ids: RubriqueId[]) => ids.reduce((sum, id) => sum + (e.rubriques.get(id)?.total ?? 0), 0);

const titre = (label: string): LigneEtat => ({ id: `t-${label}`, label, niveau: 'titre' });
const section = (label: string): LigneEtat => ({ id: `s-${label}`, label, niveau: 'section' });
const ligne = (rubrique: RubriqueId, label: string, niveau: NiveauLigne = 'ligne'): LigneEtat => ({
  id: rubrique,
  label,
  niveau,
  rubrique,
  valeur: (e) => v(e, rubrique),
});
/** A charge or a loss below the operating result: shown negative, so that the column adds up. */
const enMoins = (rubrique: RubriqueId, label: string): LigneEtat => ({ ...ligne(rubrique, label), oppose: true, valeur: (e) => -v(e, rubrique) || 0 });
const calcul = (id: string, label: string, niveau: NiveauLigne, valeur: (e: Etats) => Millimes): LigneEtat => ({ id, label, niveau, valeur });
/** Gross amount, « moins : … », then the net. */
const brutNet = (brut: RubriqueId, label: string, moins: RubriqueId, labelMoins: string): LigneEtat[] => [
  ligne(brut, label),
  { ...ligne(moins, `Moins : ${labelMoins}`, 'moins'), siRubrique: moins, labelSeul: `${label} (moins : ${labelMoins})` },
  { ...calcul(`net-${brut}`, 'Net', 'net', (e) => v(e, brut, moins)), siRubrique: moins },
];

const actifsImmobilises = (e: Etats) => v(e, 'incorporelles', 'amortIncorporelles', 'corporelles', 'amortCorporelles', 'financieres', 'provFinancieres');
const actifsNonCourants = (e: Etats) => actifsImmobilises(e) + v(e, 'autresNonCourants');
const actifsCourants = (e: Etats) =>
  v(e, 'stocks', 'provStocks', 'clients', 'provClients', 'autresActifsCourants', 'provAutresActifs', 'placements', 'provPlacements', 'liquidites');
export const totalActifs = (e: Etats) => actifsNonCourants(e) + actifsCourants(e);

const avantResultat = (e: Etats) => v(e, 'capital', 'reserves', 'autresCapitaux', 'reportes');
const passifsNonCourants = (e: Etats) => v(e, 'emprunts', 'autresPassifsFinanciers', 'provisions');
const passifsCourants = (e: Etats) => v(e, 'fournisseurs', 'autresPassifsCourants', 'concours');
export const totalPassifs = (e: Etats) => avantResultat(e) + e.resultat + passifsNonCourants(e) + passifsCourants(e);

const produitsExploitation = (e: Etats) => v(e, 'revenus', 'autresProduits', 'productionImmobilisee');
const chargesExploitation = (e: Etats) =>
  v(e, 'variationStocks', 'achatsMarchandises', 'achatsApprovisionnements', 'personnel', 'dotations', 'autresCharges');
const resultatExploitation = (e: Etats) => produitsExploitation(e) - chargesExploitation(e);
const avantImpot = (e: Etats) => resultatExploitation(e) - v(e, 'chargesFinancieres', 'autresPertes') + v(e, 'produitsPlacements', 'autresGains');
export const resultatNet = (e: Etats) => avantImpot(e) - v(e, 'impot');

export const ACTIFS: LigneEtat[] = [
  titre('Actifs non courants'),
  section('Actifs immobilisés'),
  ...brutNet('incorporelles', 'Immobilisations incorporelles', 'amortIncorporelles', 'amortissements et provisions'),
  ...brutNet('corporelles', 'Immobilisations corporelles', 'amortCorporelles', 'amortissements et provisions'),
  ...brutNet('financieres', 'Immobilisations financières', 'provFinancieres', 'provisions'),
  calcul('tot-immobilises', 'Total des actifs immobilisés', 'soustotal', actifsImmobilises),
  ligne('autresNonCourants', 'Autres actifs non courants'),
  calcul('tot-non-courants', 'Total des actifs non courants', 'soustotal', actifsNonCourants),
  titre('Actifs courants'),
  ...brutNet('stocks', 'Stocks', 'provStocks', 'provisions'),
  ...brutNet('clients', 'Clients et comptes rattachés', 'provClients', 'provisions'),
  ...brutNet('autresActifsCourants', 'Autres actifs courants', 'provAutresActifs', 'provisions'),
  ...brutNet('placements', 'Placements et autres actifs financiers', 'provPlacements', 'provisions'),
  ligne('liquidites', 'Liquidités et équivalents de liquidités'),
  calcul('tot-courants', 'Total des actifs courants', 'soustotal', actifsCourants),
  calcul('tot-actifs', 'Total des actifs', 'total', totalActifs),
];

export const PASSIFS: LigneEtat[] = [
  titre('Capitaux propres'),
  ligne('capital', 'Capital social'),
  ligne('reserves', 'Réserves'),
  ligne('autresCapitaux', 'Autres capitaux propres'),
  ligne('reportes', 'Résultats reportés'),
  calcul('tot-avant', 'Total des capitaux propres avant résultat de l’exercice', 'soustotal', avantResultat),
  calcul('resultat', 'Résultat de l’exercice', 'ligne', (e) => e.resultat),
  calcul('tot-capitaux', 'Total des capitaux propres avant affectation', 'soustotal', (e) => avantResultat(e) + e.resultat),
  titre('Passifs non courants'),
  ligne('emprunts', 'Emprunts'),
  ligne('autresPassifsFinanciers', 'Autres passifs financiers'),
  ligne('provisions', 'Provisions'),
  calcul('tot-passifs-nc', 'Total des passifs non courants', 'soustotal', passifsNonCourants),
  titre('Passifs courants'),
  ligne('fournisseurs', 'Fournisseurs et comptes rattachés'),
  ligne('autresPassifsCourants', 'Autres passifs courants'),
  ligne('concours', 'Concours bancaires et autres passifs financiers'),
  calcul('tot-passifs-c', 'Total des passifs courants', 'soustotal', passifsCourants),
  calcul('tot-passifs', 'Total des passifs', 'soustotal', (e) => passifsNonCourants(e) + passifsCourants(e)),
  calcul('tot-cp-passifs', 'Total des capitaux propres et des passifs', 'total', totalPassifs),
];

export const RESULTAT: LigneEtat[] = [
  titre('Produits d’exploitation'),
  ligne('revenus', 'Revenus'),
  ligne('autresProduits', 'Autres produits d’exploitation'),
  ligne('productionImmobilisee', 'Production immobilisée'),
  calcul('tot-produits', 'Total des produits d’exploitation', 'soustotal', produitsExploitation),
  titre('Charges d’exploitation'),
  ligne('variationStocks', 'Variation des stocks des produits finis et des encours (+ ou −)'),
  ligne('achatsMarchandises', 'Achats de marchandises consommés'),
  ligne('achatsApprovisionnements', 'Achats d’approvisionnements consommés'),
  ligne('personnel', 'Charges de personnel'),
  ligne('dotations', 'Dotations aux amortissements et aux provisions'),
  ligne('autresCharges', 'Autres charges d’exploitation'),
  calcul('tot-charges', 'Total des charges d’exploitation', 'soustotal', chargesExploitation),
  calcul('res-exploitation', 'Résultat d’exploitation', 'total', resultatExploitation),
  enMoins('chargesFinancieres', 'Charges financières nettes'),
  ligne('produitsPlacements', 'Produits des placements'),
  ligne('autresGains', 'Autres gains ordinaires'),
  enMoins('autresPertes', 'Autres pertes ordinaires'),
  calcul('res-avant-impot', 'Résultat des activités ordinaires avant impôt', 'soustotal', avantImpot),
  enMoins('impot', 'Impôt sur les bénéfices'),
  calcul('res-net', 'Résultat net de l’exercice', 'total', resultatNet),
];

/** Leaves out the empty deductions, in every column: the net would repeat the gross amount. */
export const lignesUtiles = (lignes: LigneEtat[], colonnes: Etats[]): LigneEtat[] =>
  lignes.filter((l) => !l.siRubrique || colonnes.some((e) => e.rubriques.has(l.siRubrique!)));

export interface LigneDetail {
  compte: string;
  /** One amount per column. */
  montants: Millimes[];
}

/** The accounts behind a line, one amount per column (current year, comparison). */
export function detailLigne(l: LigneEtat, colonnes: Etats[]): LigneDetail[] {
  const id = l.rubrique;
  if (!id) return [];
  const parCompte = new Map<string, Millimes[]>();
  colonnes.forEach((e, i) => {
    for (const c of e.rubriques.get(id)?.comptes ?? []) {
      const row = parCompte.get(c.compte) ?? colonnes.map(() => 0);
      row[i] = l.oppose ? -c.montant : c.montant;
      parCompte.set(c.compte, row);
    }
  });
  return [...parCompte].sort(([a], [b]) => (a < b ? -1 : 1)).map(([compte, montants]) => ({ compte, montants }));
}

// ───────────────────────────── Points to check ─────────────────────────────

export type ControleId = 'desequilibre' | 'brouillards' | 'ouverture' | 'caisse' | 'attente' | 'virements' | 'compte13' | 'stocks603';

export interface Controle {
  id: ControleId;
  /** erreur = the statements are wrong; attention = worth a look before using them. */
  ton: 'erreur' | 'attention';
  /** Amount or number of entries, for the message. */
  valeur: number;
}

const commencePar = (soldes: Map<string, Millimes>, prefixe: string) => [...soldes].filter(([c]) => c.startsWith(prefixe)).map(([, s]) => s);
const somme = (soldes: Map<string, Millimes>, prefixe: string) => commencePar(soldes, prefixe).reduce((t, s) => t + s, 0);
/** Each account on its own: a debit on one and a credit on another do not settle them. */
const nonSoldes = (soldes: Map<string, Millimes>, prefixe: string) => commencePar(soldes, prefixe).reduce((t, s) => t + Math.abs(s), 0);

export function controles(
  etats: Etats,
  ecritures: Ecriture[],
  arrete: Arrete,
  /** The previous exercice has entries: this one should start from its balances. */
  precedentAvecEcritures: boolean,
  journauxAN: Set<string>,
): Controle[] {
  const out: Controle[] = [];
  const add = (id: ControleId, ton: Controle['ton'], valeur: number) => {
    if (valeur !== 0) out.push({ id, ton, valeur });
  };
  const { soldes } = etats;
  add('desequilibre', 'erreur', totalActifs(etats) - totalPassifs(etats));
  if (precedentAvecEcritures && !ecritures.some((e) => journauxAN.has(e.journal) && e.date <= arrete.au && (arrete.brouillards || e.statut === 'validee'))) {
    add('ouverture', 'erreur', 1);
  }
  for (const [compte, solde] of soldes) {
    if (compte.startsWith('54') && solde < 0) {
      add('caisse', 'erreur', solde);
      break;
    }
  }
  if (arrete.brouillards) add('brouillards', 'attention', ecritures.filter((e) => e.statut === 'brouillard' && e.date <= arrete.au).length);
  add('attente', 'attention', nonSoldes(soldes, '46'));
  add('virements', 'attention', nonSoldes(soldes, '58'));
  add('compte13', 'attention', -somme(soldes, '13'));
  // 603 without its 4th digit: goods or supplies? The total is right either way.
  add('stocks603', 'attention', somme(soldes, '6030'));
  return out;
}
