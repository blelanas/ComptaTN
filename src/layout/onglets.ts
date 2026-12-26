import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { pageOf } from '@/lib/navigation';

/** Tabs of the open pages, kept until the browser tab is closed. */
export interface Onglet {
  path: string;
  /** Filters of the page when it was last seen (?mois=…). */
  search: string;
}

const KEY = 'raqib.onglets';
export const ONGLETS_MAX = 8;
export const ACCUEIL = '/app';

/** Adds or updates the page on screen; beyond the limit, the oldest other tab goes. */
export function visiter(list: Onglet[], page: Onglet): Onglet[] {
  if (page.path === ACCUEIL) return list;
  const known = list.some((o) => o.path === page.path);
  const next = known ? list.map((o) => (o.path === page.path ? page : o)) : [...list, page];
  return next.length > ONGLETS_MAX ? next.slice(next.length - ONGLETS_MAX) : next;
}

/** The page shown after closing one: its left neighbour, else the next one, else the home page. */
export function voisin(list: Onglet[], path: string): string {
  const i = list.findIndex((o) => o.path === path);
  const o = list[i - 1] ?? list[i + 1];
  return i < 0 || !o ? ACCUEIL : o.path + o.search;
}

function lire(): Onglet[] {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw)
      ? raw.filter((o): o is Onglet => typeof o?.path === 'string' && typeof o?.search === 'string' && Boolean(pageOf(o.path)))
      : [];
  } catch {
    return [];
  }
}

export function useOnglets() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [onglets, setOnglets] = useState<Onglet[]>(lire);

  useEffect(() => {
    if (pageOf(pathname)) setOnglets((list) => visiter(list, { path: pathname, search }));
  }, [pathname, search]);

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(onglets));
    } catch {
      // Storage blocked: the tabs last until the page is reloaded.
    }
  }, [onglets]);

  const fermer = useCallback(
    (path: string) => {
      if (path === pathname) navigate(voisin(onglets, path));
      setOnglets((list) => list.filter((o) => o.path !== path));
    },
    [navigate, onglets, pathname],
  );

  return { onglets, fermer };
}
