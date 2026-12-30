import { describe, expect, it } from 'vitest';
import type { Tiers } from '@/features/tiers/model';
import { completerLibelle, ligneDeTiers, nomDansLibelle, placerTiers, tiersProposes } from './suggestions';

const tiers = (nom: string) => ({ id: nom, nom, type: 'fournisseur', compte: '40110001', actif: true }) as Tiers;
const liste = [tiers('Sahel Équipements'), tiers('Bureau Sahel'), tiers('STEG')];
const noms = (texte: string) => tiersProposes(texte, liste).map((p) => p.tiers.nom);

describe('line of the chosen tiers', () => {
  const l = (compte: string, debit = 0, credit = 0) => ({ compte, libelle: '', debit, credit });
  const client = { type: 'client', compte: '41100001' } as const;
  const fournisseur = { type: 'fournisseur', compte: '40100001' } as const;

  it('replaces the tiers chosen before, whatever its kind, and keeps the amounts', () => {
    const un = placerTiers([l(''), l('')], client);
    expect(un.map((x) => x.compte)).toEqual(['41100001', '']);
    expect(placerTiers([l('41100001', 0, 500), l('53200000', 500)], fournisseur, client)).toEqual([l('40100001', 0, 500), l('53200000', 500)]);
  });

  it('finds the tiers line of a saved entry, unless there are several', () => {
    const lignes = [l('53200000', 500), l('41100001', 0, 500)];
    expect(placerTiers(lignes, fournisseur, ligneDeTiers(lignes)).map((x) => x.compte)).toEqual(['53200000', '40100001']);
    expect(ligneDeTiers([l('41100001', 5), l('40100001', 0, 5)])).toBeNull();
    expect(ligneDeTiers([l('53200000', 5)])).toBeNull();
  });

  it('uses the line of the same kind, else a free one, else a new one', () => {
    expect(placerTiers([l('60700000', 5), l('40100000', 0, 5)], fournisseur).map((x) => x.compte)).toEqual(['60700000', '40100001']);
    expect(placerTiers([l('60700000', 5), l('')], fournisseur).map((x) => x.compte)).toEqual(['60700000', '40100001']);
    expect(placerTiers([l('60700000', 5)], fournisseur).map((x) => x.compte)).toEqual(['60700000', '40100001']);
  });
});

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
