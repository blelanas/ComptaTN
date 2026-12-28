import { describe, expect, it } from 'vitest';
import { NAV_ITEMS, MENUS, RACCOURCIS, estActif, pageOf } from '@/lib/navigation';
import { ONGLETS_MAX, visiter, voisin, type Onglet } from './onglets';

const o = (path: string, search = ''): Onglet => ({ path, search });

describe('onglets', () => {
  it('adds a page once and remembers its last filters', () => {
    const list = visiter(visiter([], o('/a')), o('/b'));
    expect(visiter(list, o('/a', '?mois=1'))).toEqual([o('/a', '?mois=1'), o('/b')]);
  });

  it('never adds the home page, which has its own tab', () => {
    expect(visiter([o('/a')], o('/app'))).toEqual([o('/a')]);
  });

  it('drops the oldest tab beyond the limit', () => {
    let list: Onglet[] = [];
    for (let i = 0; i <= ONGLETS_MAX; i++) list = visiter(list, o(`/${i}`));
    expect(list).toHaveLength(ONGLETS_MAX);
    expect(list[0].path).toBe('/1');
  });

  it('goes to the neighbour, else home, when a tab is closed', () => {
    const list = [o('/a', '?q=1'), o('/b')];
    expect(voisin(list, '/b')).toBe('/a?q=1');
    expect(voisin(list, '/a')).toBe('/b');
    expect(voisin([o('/a')], '/a')).toBe('/app');
  });
});

describe('navigation', () => {
  it('has one entry per page and only links to known pages', () => {
    expect(new Set(NAV_ITEMS.map((p) => p.path)).size).toBe(NAV_ITEMS.length);
    const links = [...MENUS.flatMap((m) => m.items), ...RACCOURCIS].flatMap((i) => (i.to ? [i.to.split('?')[0]] : []));
    for (const path of links) expect(pageOf(path), path).toBeDefined();
  });

  it('every page can be reached from the menu bar or the shortcuts', () => {
    const links = new Set([...MENUS.flatMap((m) => m.items), ...RACCOURCIS].flatMap((i) => (i.to ? [i.to.split('?')[0]] : [])));
    for (const p of NAV_ITEMS) expect(links.has(p.path), p.path).toBe(true);
  });

  it('tells « Société » from « Exercice » on the settings page', () => {
    const exercices = '/app/parametres?onglet=exercices';
    expect(estActif('/app/parametres', '/app/parametres', '')).toBe(true);
    expect(estActif(exercices, '/app/parametres', '')).toBe(false);
    expect(estActif(exercices, '/app/parametres', '?onglet=exercices')).toBe(true);
    expect(estActif('/app', '/app/saisie', '')).toBe(false);
  });
});
