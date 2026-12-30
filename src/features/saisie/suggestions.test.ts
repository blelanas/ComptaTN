import { describe, expect, it } from 'vitest';
import type { Tiers } from '@/features/tiers/model';
import { completerLibelle, nomDansLibelle, tiersProposes } from './suggestions';

const tiers = (nom: string) => ({ id: nom, nom, type: 'fournisseur', compte: '40110001', actif: true }) as Tiers;
const liste = [tiers('Sahel Équipements'), tiers('Bureau Sahel'), tiers('STEG')];
const noms = (texte: string) => tiersProposes(texte, liste).map((p) => p.tiers.nom);

describe('tiers suggested in the label', () => {
  it('finds a name from its first letters, whatever the accents', () => {
    expect(noms('sah')).toEqual(['Sahel Équipements', 'Bureau Sahel']);
    expect(noms('équip')).toEqual(['Sahel Équipements']);
    expect(noms('EQUIP')).toEqual(['Sahel Équipements']);
  });

  it('finds a name after other words, and keeps those words', () => {
    const [p] = tiersProposes('Facture janvier Sahel É', liste);
    expect(p.tiers.nom).toBe('Sahel Équipements');
    expect(completerLibelle('Facture janvier Sahel É', p)).toBe('Facture janvier Sahel Équipements');
  });

  it('suggests nothing for one letter or an unknown name', () => {
    expect(noms('s')).toEqual([]);
    expect(noms('Loyer')).toEqual([]);
  });

  it('knows when the whole name is typed, and cleans the name of a new tiers', () => {
    expect(tiersProposes('Facture steg', liste)[0].exact).toBe(true);
    expect(nomDansLibelle('Facture de Imprimerie Rose')).toBe('Imprimerie Rose');
    expect(nomDansLibelle('Règlement Loyer')).toBe('Loyer');
    expect(nomDansLibelle('Achatel')).toBe('Achatel');
  });
});
