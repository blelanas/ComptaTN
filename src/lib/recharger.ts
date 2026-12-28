const CLE = 'raqib.rechargement';
/** A second reload this soon would not help: the problem is elsewhere. */
const DELAI = 60_000;

/**
 * After an update of the site, a page opened before it asks for files that no
 * longer exist. Reloading brings the new version. Returns false when the page
 * was already reloaded for this reason a moment ago (no endless loop).
 */
export function rechargerUneFois(
  // A function: when storage is blocked, merely reading `sessionStorage` throws.
  stockage: () => Pick<Storage, 'getItem' | 'setItem'> = () => sessionStorage,
  recharger: () => void = () => window.location.reload(),
  maintenant = Date.now(),
): boolean {
  try {
    const store = stockage();
    if (maintenant - Number(store.getItem(CLE) ?? 0) < DELAI) return false;
    store.setItem(CLE, String(maintenant));
  } catch {
    // Storage blocked: a loop could not be detected, so do not reload.
    return false;
  }
  recharger();
  return true;
}
