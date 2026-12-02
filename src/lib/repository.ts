import type { Account } from '@/features/plan-comptable/accounts';
import type { Ecriture } from '@/features/saisie/ecritures';
import type { Journal } from '@/features/saisie/journaux';
import type { Tiers } from '@/features/tiers/model';
import type { Company, CompanyInfo, Exercice, Invitation } from '@/features/societes/model';

/**
 * Everything the app reads or writes. Two implementations:
 * - `repository.local.ts`: demo mode, browser storage only;
 * - `repository.firestore.ts`: signed-in users, Cloud Firestore.
 */
export interface Repository {
  kind: 'demo' | 'cloud';

  listCompanies(): Promise<Company[]>;
  createCompany(info: CompanyInfo, exercice: Exercice): Promise<Company>;
  updateCompany(companyId: string, patch: Partial<CompanyInfo> & { exercices?: Exercice[] }): Promise<void>;

  /** Null when the company still uses the untouched SCE reference chart. */
  loadPlan(companyId: string): Promise<Account[] | null>;
  savePlan(companyId: string, accounts: Account[]): Promise<void>;

  /** Null when the company has never changed its journals (the default set applies). */
  loadJournaux(companyId: string): Promise<Journal[] | null>;
  saveJournaux(companyId: string, journaux: Journal[]): Promise<void>;

  loadTiers(companyId: string): Promise<Tiers[]>;
  saveTiers(companyId: string, tiers: Tiers[]): Promise<void>;

  /** Entries of the given months ('2026-01'…), stored month by month. */
  loadEcritures(companyId: string, mois: string[]): Promise<Ecriture[]>;
  /**
   * Creates or replaces a draft. `ancienMois` is the month it was stored in
   * when its date moved to another month. Refused if it was validated meanwhile.
   */
  saveEcriture(companyId: string, ecriture: Ecriture, ancienMois?: string): Promise<void>;
  /** Deletes a draft (validated entries cannot be deleted). */
  deleteEcriture(companyId: string, ecriture: Ecriture): Promise<void>;
  /**
   * Validates drafts in one transaction: each gets the next number of its
   * journal for the exercice (no gaps, even with several users). Returns them validated.
   */
  validerEcritures(companyId: string, annee: number, ecritures: Ecriture[], par: string): Promise<Ecriture[]>;

  invite(company: Company, email: string): Promise<void>;
  cancelInvite(company: Company, email: string): Promise<void>;
  removeMember(company: Company, uid: string): Promise<void>;
  listMyInvitations(): Promise<Invitation[]>;
  acceptInvitation(invitation: Invitation): Promise<void>;
  declineInvitation(invitation: Invitation): Promise<void>;
}

export class EcritureVerrouilleeError extends Error {
  constructor() {
    super('Cette écriture a déjà été validée : elle ne peut plus être modifiée.');
  }
}

export class DemoLimitError extends Error {
  constructor() {
    super('Les invitations sont disponibles avec un compte. Créez un compte gratuit pour inviter votre équipe.');
  }
}
