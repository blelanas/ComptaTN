/**
 * Which account goes on which line of the bilan and of the état de résultat
 * (SCE models, NCT 01, expenses by nature). The longest prefix wins.
 *
 * ⚠️ To be reviewed by an expert-comptable. The same table, in words, is in
 * docs/etats-financiers.md: change both together.
 */

export type RubriqueActif =
  | 'incorporelles'
  | 'amortIncorporelles'
  | 'corporelles'
  | 'amortCorporelles'
  | 'financieres'
  | 'provFinancieres'
  | 'autresNonCourants'
  | 'stocks'
  | 'provStocks'
  | 'clients'
  | 'provClients'
  | 'autresActifsCourants'
  | 'provAutresActifs'
  | 'placements'
  | 'provPlacements'
  | 'liquidites';

export type RubriquePassif =
  | 'capital'
  | 'reserves'
  | 'autresCapitaux'
  | 'reportes'
  | 'emprunts'
  | 'autresPassifsFinanciers'
  | 'provisions'
  | 'fournisseurs'
  | 'autresPassifsCourants'
  | 'concours';

export type RubriqueCharge =
  | 'variationStocks'
  | 'achatsMarchandises'
  | 'achatsApprovisionnements'
  | 'personnel'
  | 'dotations'
  | 'autresCharges'
  | 'chargesFinancieres'
  | 'autresPertes'
  | 'impot';

export type RubriqueProduit = 'revenus' | 'autresProduits' | 'productionImmobilisee' | 'produitsPlacements' | 'autresGains';

export type RubriqueId = RubriqueActif | RubriquePassif | RubriqueCharge | RubriqueProduit;

/** A third party or a bank account changes side with its balance: SCE does not allow offsetting. */
type Regle = RubriqueId | { debiteur: RubriqueId; crediteur: RubriqueId };

export const REGLES: Record<string, Regle> = {
  // Capitaux propres et passifs non courants
  '1': 'autresPassifsFinanciers',
  '10': 'capital',
  '11': 'reserves',
  '12': 'reportes',
  '13': 'reportes',
  '14': 'autresCapitaux',
  '15': 'provisions',
  '16': 'emprunts',
  '17': 'emprunts',

  // Actifs non courants
  '2': 'corporelles',
  '20': 'incorporelles',
  '21': 'incorporelles',
  '231': 'incorporelles',
  '25': 'financieres',
  '26': 'financieres',
  '27': 'autresNonCourants',
  '28': 'amortCorporelles',
  '281': 'amortIncorporelles',
  '29': 'amortCorporelles',
  '291': 'amortIncorporelles',
  '295': 'provFinancieres',
  '296': 'provFinancieres',
  '297': 'provFinancieres',

  // Stocks
  '3': 'stocks',
  '39': 'provStocks',

  // Tiers
  '4': { debiteur: 'autresActifsCourants', crediteur: 'autresPassifsCourants' },
  '40': { debiteur: 'autresActifsCourants', crediteur: 'fournisseurs' },
  '41': { debiteur: 'clients', crediteur: 'autresPassifsCourants' },
  '49': 'provAutresActifs',
  '491': 'provClients',

  // Financiers
  '5': { debiteur: 'liquidites', crediteur: 'concours' },
  '50': 'concours',
  '51': 'placements',
  '52': 'placements',
  '59': 'provPlacements',

  // Charges
  '6': 'autresCharges',
  '60': 'achatsApprovisionnements',
  '6037': 'achatsMarchandises',
  '607': 'achatsMarchandises',
  '6087': 'achatsMarchandises',
  '6097': 'achatsMarchandises',
  '64': 'personnel',
  '65': 'chargesFinancieres',
  '67': 'autresPertes',
  '68': 'dotations',
  '686': 'chargesFinancieres',
  '69': 'impot',

  // Produits
  '7': 'autresProduits',
  '70': 'revenus',
  '71': 'variationStocks',
  '72': 'productionImmobilisee',
  '731': 'produitsPlacements',
  '75': 'produitsPlacements',
  '755': 'chargesFinancieres', // exchange gains reduce the net financial charges
  '77': 'autresGains',
  '78': 'dotations', // reversals reduce the allowances
  '786': 'produitsPlacements',
  '79': 'autresCharges', // transferred charges reduce the other charges
};

const COTE_CREDIT = new Set<RubriqueId>([
  'capital',
  'reserves',
  'autresCapitaux',
  'reportes',
  'emprunts',
  'autresPassifsFinanciers',
  'provisions',
  'fournisseurs',
  'autresPassifsCourants',
  'concours',
  'revenus',
  'autresProduits',
  'productionImmobilisee',
  'produitsPlacements',
  'autresGains',
]);

/** Liabilities and income are shown positive when their balance is a credit. */
export const estCoteCredit = (id: RubriqueId) => COTE_CREDIT.has(id);

/** The line of an account, given its balance (debit − credit). */
export function rubriqueDe(compte: string, solde: number): RubriqueId | null {
  for (let n = Math.min(4, compte.length); n > 0; n--) {
    const regle = REGLES[compte.slice(0, n)];
    if (regle) return typeof regle === 'string' ? regle : solde >= 0 ? regle.debiteur : regle.crediteur;
  }
  return null;
}
