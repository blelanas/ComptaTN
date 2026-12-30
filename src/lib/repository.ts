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

  /** Notes left on the pages, by page key. Shared by the members of the company. */
  loadNotes(companyId: string): Promise<Record<string, Note>>;
  /** Saves the note of one page (the others are untouched); null deletes it. */
  saveNote(companyId: string, key: string, note: Note | null): Promise<void>;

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

  /**
   * Deletes journals, tiers, entries, counters and the chart of accounts: the
   * company starts again with the SCE reference chart and the default journals.
   * The company itself, its exercices and its members are kept.
   */
  resetCompanyData(company: Company): Promise<void>;
  /** Deletes the company, all its data and its pending invitations. */
  deleteCompany(company: Company): Promise<void>;

  /** True when the signed-in user is a platform administrator (config/superAdmins). */
  isSuperAdmin(): Promise<boolean>;
  /** Every company on the platform, with a summary (super admin). */
  listAllCompanies(): Promise<AdminCompany[]>;
  /** One company by id, null when it no longer exists. Members and the super admin only. */
  loadCompany(companyId: string): Promise<Company | null>;

  invite(company: Company, email: string): Promise<void>;
  cancelInvite(company: Company, email: string): Promise<void>;
  removeMember(company: Company, uid: string): Promise<void>;
  listMyInvitations(): Promise<Invitation[]>;
  acceptInvitation(invitation: Invitation): Promise<void>;
  declineInvitation(invitation: Invitation): Promise<void>;
}

/** A free text left on a page. */
export interface Note {
  texte: string;
  /** Who wrote it last. */
  par: string;
  /** ISO date-time. */
  le: string;
}

/** A company in the super admin's list. */
export interface AdminCompany extends Company {
  /** ISO date-time, null for companies created before it was recorded. */
  createdAt: string | null;
  /** Number of entries, null when not counted yet (companies older than the counter). */
  ecritures: number | null;
  /** Last entry saved or deleted (ISO date-time): accounting activity only. */
  majLe: string | null;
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
