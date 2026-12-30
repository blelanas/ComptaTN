import type { Repository } from './repository';

/**
 * A super admin opening a company they are not a member of. The visit belongs to
 * this browser tab (it survives a reload) and is read-only: the security rules
 * refuse any change, and `enLectureSeule` says so before the server does.
 */
const KEY = 'raqib.visite';

/** Used when the browser blocks storage: the visit then lasts until the page is reloaded. */
let memoire: string | null = null;

export function lireVisite(): string | null {
  try {
    return sessionStorage.getItem(KEY) ?? memoire;
  } catch {
    return memoire;
  }
}

export function ecrireVisite(companyId: string | null) {
  memoire = companyId;
  try {
    if (companyId) sessionStorage.setItem(KEY, companyId);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: `memoire` is enough.
  }
}

export class LectureSeuleError extends Error {
  constructor() {
    super('Consultation en lecture seule : seuls les membres de la société peuvent la modifier.');
  }
}

/** The same repository, where everything that changes a company is refused. */
export function enLectureSeule(repo: Repository): Repository {
  const refuser = async (): Promise<never> => {
    throw new LectureSeuleError();
  };
  return {
    ...repo,
    updateCompany: refuser,
    savePlan: refuser,
    saveJournaux: refuser,
    saveTiers: refuser,
    saveNote: refuser,
    saveEcriture: refuser,
    deleteEcriture: refuser,
    validerEcritures: refuser,
    resetCompanyData: refuser,
    deleteCompany: refuser,
    invite: refuser,
    cancelInvite: refuser,
    removeMember: refuser,
  };
}
