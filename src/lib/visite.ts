/**
 * A super admin opening a company they are not a member of. The visit belongs to
 * this browser tab (it survives a reload) and ends on the admin console. The
 * security rules decide what may be done: nothing here gives any right.
 */
const KEY = 'raqib.visite';

/** Used when the browser blocks storage: the visit then lasts until the page is reloaded. */
let memoire: string | null = null;

/** Company visited by this user in this tab. Another account signing in here does not inherit it. */
export function lireVisite(uid: string): string | null {
  let valeur = memoire;
  try {
    valeur = sessionStorage.getItem(KEY) ?? memoire;
  } catch {
    // Storage blocked: `memoire` is enough.
  }
  const prefixe = `${uid}/`;
  return valeur?.startsWith(prefixe) ? valeur.slice(prefixe.length) : null;
}

export function ecrireVisite(uid: string, companyId: string | null) {
  memoire = companyId && `${uid}/${companyId}`;
  try {
    if (memoire) sessionStorage.setItem(KEY, memoire);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: `memoire` is enough.
  }
}
