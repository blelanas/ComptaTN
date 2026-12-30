/**
 * A super admin opening a company they are not a member of. The visit belongs to
 * this browser tab (it survives a reload) and ends on the admin console. The
 * security rules decide what may be done: nothing here gives any right.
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
