/**
 * Tiers (customers and suppliers): pure logic, no React. Covered by model.test.ts.
 *
 * Each tiers has its own 8-digit account, created in the chart of accounts with it:
 * customers under 411 (41100001, 41100002…), suppliers under 401 (40100001…).
 * Entries on that account make up the tiers' balance.
 */
import { suggestChildNumero, type Account } from '@/features/plan-comptable/accounts';
import { normalizeMatricule } from '@/features/societes/model';

export type TiersType = 'client' | 'fournisseur';

export interface Tiers {
  id: string;
  type: TiersType;
  nom: string;
  matriculeFiscal: string;
  adresse: string;
  ville: string;
  telephone: string;
  email: string;
  /** Payment terms in days (0 = cash). */
  delaiPaiement: number;
  /** Auxiliary account in the chart of accounts. */
  compte: string;
  actif: boolean;
}

export type TiersDraft = Omit<Tiers, 'id' | 'compte' | 'actif'>;

export const TIERS_NOM_MAX = 120;
export const TIERS_TEXT_MAX = 160;

/** Parent of the auxiliary accounts of each kind of tiers. */
export const TIERS_PARENT: Record<TiersType, string> = { client: '411', fournisseur: '401' };

export function tiersTypeLabel(type: TiersType, plural = false): string {
  if (type === 'client') return plural ? 'Clients' : 'Client';
  return plural ? 'Fournisseurs' : 'Fournisseur';
}

export function emptyTiers(type: TiersType): TiersDraft {
  return { type, nom: '', matriculeFiscal: '', adresse: '', ville: '', telephone: '', email: '', delaiPaiement: 30 };
}

/** Next free auxiliary account: 41100001, then 41100002… (41100000 stays the generic account). */
export function suggestTiersCompte(type: TiersType, accounts: Account[]): string {
  return suggestChildNumero(TIERS_PARENT[type], accounts);
}

export type TiersErrors = Partial<Record<keyof TiersDraft, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateTiers(draft: TiersDraft, all: Tiers[], editingId: string | null): TiersErrors {
  const errors: TiersErrors = {};
  const nom = draft.nom.trim();
  if (!nom) errors.nom = 'Le nom est obligatoire.';
  else if (nom.length > TIERS_NOM_MAX) errors.nom = `${TIERS_NOM_MAX} caractères au maximum.`;
  const matricule = normalizeMatricule(draft.matriculeFiscal);
  if (matricule === null) errors.matriculeFiscal = 'Format attendu : 1234567A ou 1234567A/A/M/000.';
  else if (
    matricule &&
    all.some((t) => t.id !== editingId && t.type === draft.type && normalizeMatricule(t.matriculeFiscal) === matricule)
  ) {
    errors.matriculeFiscal = `Un autre ${draft.type === 'client' ? 'client' : 'fournisseur'} a déjà ce matricule.`;
  }
  if (draft.email.trim() && !EMAIL_RE.test(draft.email.trim())) errors.email = 'Adresse e-mail invalide.';
  for (const key of ['adresse', 'ville', 'telephone'] as const) {
    if (draft[key].trim().length > TIERS_TEXT_MAX) errors[key] = `${TIERS_TEXT_MAX} caractères au maximum.`;
  }
  if (!Number.isInteger(draft.delaiPaiement) || draft.delaiPaiement < 0 || draft.delaiPaiement > 365) {
    errors.delaiPaiement = 'Entre 0 et 365 jours.';
  }
  return errors;
}

export function cleanTiers(draft: TiersDraft): TiersDraft {
  return {
    type: draft.type,
    nom: draft.nom.trim(),
    matriculeFiscal: normalizeMatricule(draft.matriculeFiscal) ?? draft.matriculeFiscal.trim(),
    adresse: draft.adresse.trim(),
    ville: draft.ville.trim(),
    telephone: draft.telephone.trim(),
    email: draft.email.trim().toLowerCase(),
    delaiPaiement: draft.delaiPaiement,
  };
}

export function sortTiers(tiers: Tiers[]): Tiers[] {
  return [...tiers].sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }));
}

export function newTiersId(): string {
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}
