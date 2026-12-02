/**
 * Journaux (accounting journals): pure logic, no React. Covered by journaux.test.ts.
 *
 * Every entry belongs to one journal. A company starts with the usual Tunisian set
 * (ACH, VTE, BQ, CAI, OD, AN) and can add its own (BQ2 for a second bank…).
 */
import { MOUVEMENT_LENGTH, type Account } from '@/features/plan-comptable/accounts';

export type JournalType = 'achats' | 'ventes' | 'banque' | 'caisse' | 'od' | 'an';

export interface Journal {
  /** Short code shown everywhere: ACH, VTE, BQ… (2 to 5 capital letters or digits). */
  code: string;
  libelle: string;
  type: JournalType;
  /**
   * Bank or cash account the journal moves (BQ → 53200000). Filled in for the
   * counterpart line of quick entries. Empty when the journal has none.
   */
  contrepartie: string;
  actif: boolean;
}

export const JOURNAL_TYPES: { id: JournalType; label: string; hint: string }[] = [
  { id: 'achats', label: 'Achats', hint: 'Factures fournisseurs' },
  { id: 'ventes', label: 'Ventes', hint: 'Factures clients' },
  { id: 'banque', label: 'Banque', hint: 'Relevés bancaires, virements, chèques' },
  { id: 'caisse', label: 'Caisse', hint: 'Recettes et dépenses en espèces' },
  { id: 'od', label: 'Opérations diverses', hint: 'Salaires, régularisations, dotations…' },
  { id: 'an', label: 'À-nouveaux', hint: 'Soldes repris au début de l’exercice' },
];

export function journalTypeLabel(type: JournalType): string {
  return JOURNAL_TYPES.find((t) => t.id === type)?.label ?? type;
}

/** Journals created with a new company. */
export function defaultJournaux(): Journal[] {
  return [
    { code: 'ACH', libelle: 'Achats', type: 'achats', contrepartie: '', actif: true },
    { code: 'VTE', libelle: 'Ventes', type: 'ventes', contrepartie: '', actif: true },
    { code: 'BQ', libelle: 'Banque', type: 'banque', contrepartie: '53200000', actif: true },
    { code: 'CAI', libelle: 'Caisse', type: 'caisse', contrepartie: '54100000', actif: true },
    { code: 'OD', libelle: 'Opérations diverses', type: 'od', contrepartie: '', actif: true },
    { code: 'AN', libelle: 'À-nouveaux', type: 'an', contrepartie: '', actif: true },
  ];
}

export const JOURNAL_CODE_MAX = 5;
export const JOURNAL_LIBELLE_MAX = 60;

export function normalizeJournalCode(code: string): string {
  return code
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export type JournalErrors = Partial<Record<'code' | 'libelle' | 'contrepartie', string>>;

/**
 * @param editing code of the journal being edited (its code cannot change), or null for a new one.
 */
export function validateJournal(
  draft: Pick<Journal, 'code' | 'libelle' | 'contrepartie'>,
  journaux: Journal[],
  accounts: Account[],
  editing: string | null,
): JournalErrors {
  const errors: JournalErrors = {};
  const code = normalizeJournalCode(draft.code);
  if (editing === null) {
    if (code.length < 2 || code.length > JOURNAL_CODE_MAX) errors.code = `De 2 à ${JOURNAL_CODE_MAX} lettres ou chiffres.`;
    else if (journaux.some((j) => j.code === code)) errors.code = 'Ce code est déjà utilisé.';
  }
  const libelle = draft.libelle.trim();
  if (!libelle) errors.libelle = 'Le libellé est obligatoire.';
  else if (libelle.length > JOURNAL_LIBELLE_MAX) errors.libelle = `${JOURNAL_LIBELLE_MAX} caractères au maximum.`;
  const compte = draft.contrepartie.trim();
  if (compte) {
    const account = accounts.find((a) => a.numero === compte);
    if (!account) errors.contrepartie = 'Ce compte n’existe pas dans le plan comptable.';
    else if (compte.length !== MOUVEMENT_LENGTH) errors.contrepartie = 'Choisissez un compte de mouvement (8 chiffres).';
    else if (!account.actif) errors.contrepartie = 'Ce compte est fermé.';
  }
  return errors;
}

export function sortJournaux(journaux: Journal[]): Journal[] {
  const order: JournalType[] = ['achats', 'ventes', 'banque', 'caisse', 'od', 'an'];
  return [...journaux].sort(
    (a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.code.localeCompare(b.code, 'fr'),
  );
}
