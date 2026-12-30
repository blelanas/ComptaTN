import { describe, expect, it } from 'vitest';
import { SCE_REFERENCE } from '@/features/plan-comptable/sceReference';
import type { Ecriture } from '@/features/saisie/ecritures';
import { ACTIFS, calculerEtats, controles, detailLigne, etatsDepuisSoldes, lignesUtiles, PASSIFS, RESULTAT, resultatNet, totalActifs, totalPassifs, type LigneEtat } from './calculs';
import { REGLES, rubriqueDe } from './rubriques';

let n = 0;
/** Amounts in dinars. */
function ecriture(journal: string, date: string, lignes: [string, number, number][], statut: Ecriture['statut'] = 'validee'): Ecriture {
  n++;
  return {
    id: `e${n}`,
    journal,
    date,
    ordre: 1,
    piece: '',
    libelle: '',
    lignes: lignes.map(([compte, d, c]) => ({ compte, libelle: '', debit: d * 1000, credit: c * 1000 })),
    statut,
    numero: '',
    creePar: '',
    creeLe: '',
    validePar: '',
    valideLe: '',
  };
}
const AN = new Set(['AN']);
const fin = { au: '2026-12-31', brouillards: true };

/** A small trading company, worked out by hand. */
const annee = [
  ecriture('AN', '2026-01-01', [
    ['22400000', 40000, 0], // vehicle
    ['28240000', 0, 8000],
    ['37000000', 10000, 0], // goods in stock
    ['53200000', 30000, 0],
    ['10130000', 0, 50000],
    ['11100000', 0, 2000],
    ['12110000', 0, 4000],
    ['16200000', 0, 16000],
  ]),
  ecriture('ACH', '2026-02-10', [['60700000', 20000, 0], ['43662000', 3800, 0], ['40100001', 0, 23800]]),
  ecriture('VTE', '2026-03-10', [['41100001', 59500, 0], ['70700000', 0, 50000], ['43650000', 0, 9500]]),
  ecriture('BQ', '2026-04-01', [['53200000', 40000, 0], ['41100001', 0, 40000]]),
  ecriture('BQ', '2026-04-05', [['40100001', 25000, 0], ['53200000', 0, 25000]]), // 1 200 paid too much
  ecriture('OD', '2026-06-30', [['64100000', 9000, 0], ['64710000', 1500, 0], ['42500000', 0, 9000], ['45310000', 0, 1500]]),
  ecriture('BQ', '2026-07-01', [['65100000', 1000, 0], ['62700000', 100, 0], ['53200000', 0, 1100]]),
  ecriture('BQ', '2026-07-02', [['53200000', 300, 0], ['75500000', 0, 300]]), // exchange gain
  ecriture('OD', '2026-12-31', [['68120000', 8000, 0], ['28240000', 0, 8000]]),
  ecriture('OD', '2026-12-31', [['60370000', 0, 2000], ['37000000', 2000, 0]]), // stock up by 2 000
  ecriture('OD', '2026-12-31', [['69100000', 3000, 0], ['43480000', 0, 3000]], 'brouillard'),
];

const valeur = (lignes: LigneEtat[], id: string, e = calculerEtats(annee, fin)) => lignes.find((l) => l.id === id)!.valeur!(e) / 1000;

describe('bilan', () => {
  it('matches the amounts worked out by hand', () => {
    expect(valeur(ACTIFS, 'corporelles')).toBe(40000);
    expect(valeur(ACTIFS, 'amortCorporelles')).toBe(-16000);
    expect(valeur(ACTIFS, 'net-corporelles')).toBe(24000);
    expect(valeur(ACTIFS, 'stocks')).toBe(12000);
    expect(valeur(ACTIFS, 'clients')).toBe(19500);
    // Deductible TVA + the supplier paid too much.
    expect(valeur(ACTIFS, 'autresActifsCourants')).toBe(3800 + 1200);
    expect(valeur(ACTIFS, 'liquidites')).toBe(44200);
    expect(valeur(ACTIFS, 'tot-actifs')).toBe(104700);

    expect(valeur(PASSIFS, 'tot-avant')).toBe(56000);
    expect(valeur(PASSIFS, 'resultat')).toBe(9700);
    expect(valeur(PASSIFS, 'emprunts')).toBe(16000);
    expect(valeur(PASSIFS, 'fournisseurs')).toBe(0);
    expect(valeur(PASSIFS, 'autresPassifsCourants')).toBe(9500 + 9000 + 1500 + 3000);
    expect(valeur(PASSIFS, 'tot-cp-passifs')).toBe(104700);
  });

  it('puts an overdrawn bank and a customer in credit on the liabilities side', () => {
    const e = etatsDepuisSoldes(new Map([['53200000', -500], ['41100001', -200], ['40100001', -300], ['54100000', 1000]]));
    expect(e.rubriques.get('concours')?.total).toBe(500);
    expect(e.rubriques.get('autresPassifsCourants')?.total).toBe(200);
    expect(e.rubriques.get('fournisseurs')?.total).toBe(300);
    expect(e.rubriques.get('liquidites')?.total).toBe(1000);
    expect(e.rubriques.get('clients')).toBeUndefined();
  });

  it('stops at the closing date and can leave the drafts out', () => {
    expect(valeur(PASSIFS, 'resultat', calculerEtats(annee, { au: '2026-03-31', brouillards: true }))).toBe(30000);
    expect(valeur(PASSIFS, 'resultat', calculerEtats(annee, { au: '2026-12-31', brouillards: false }))).toBe(12700);
  });
});

describe('état de résultat', () => {
  it('matches the amounts worked out by hand', () => {
    expect(valeur(RESULTAT, 'revenus')).toBe(50000);
    expect(valeur(RESULTAT, 'achatsMarchandises')).toBe(18000);
    expect(valeur(RESULTAT, 'personnel')).toBe(10500);
    expect(valeur(RESULTAT, 'dotations')).toBe(8000);
    expect(valeur(RESULTAT, 'autresCharges')).toBe(100);
    expect(valeur(RESULTAT, 'res-exploitation')).toBe(13400);
    expect(valeur(RESULTAT, 'chargesFinancieres')).toBe(-700);
    expect(valeur(RESULTAT, 'res-avant-impot')).toBe(12700);
    expect(valeur(RESULTAT, 'impot')).toBe(-3000);
    expect(valeur(RESULTAT, 'res-net')).toBe(9700);
  });

  it('takes reversals and transferred charges off the matching charges', () => {
    const e = etatsDepuisSoldes(new Map([['68150000', 900], ['78100000', -400], ['61300000', 700], ['79000000', -200], ['71000000', -50]]));
    expect(e.rubriques.get('dotations')?.total).toBe(500);
    expect(e.rubriques.get('autresCharges')?.total).toBe(500);
    expect(e.rubriques.get('variationStocks')?.total).toBe(-50);
    expect(resultatNet(e)).toBe(e.resultat);
  });
});

describe('every account', () => {
  const comptes = SCE_REFERENCE.map(([numero]) => numero.padEnd(8, '0'));

  it('has a line, and that line is printed once', () => {
    const imprimees = [...ACTIFS, ...PASSIFS, ...RESULTAT].flatMap((l) => (l.rubrique ? [l.rubrique] : []));
    expect(new Set(imprimees).size).toBe(imprimees.length);
    for (const c of comptes) {
      for (const solde of [1, -1]) expect(imprimees, c).toContain(rubriqueDe(c, solde));
    }
    for (const regle of Object.values(REGLES)) {
      for (const id of typeof regle === 'string' ? [regle] : [regle.debiteur, regle.crediteur]) expect(imprimees).toContain(id);
    }
  });

  it('balances the bilan and agrees with the état de résultat, whatever the entries', () => {
    let graine = 7;
    const alea = (max: number) => {
      graine = (graine * 48271) % 2147483647;
      return graine % max;
    };
    for (let essai = 0; essai < 200; essai++) {
      const soldes = new Map<string, number>();
      for (let i = 0; i < 60; i++) {
        const montant = alea(1_000_000_000);
        const d = comptes[alea(comptes.length)];
        const c = comptes[alea(comptes.length)];
        soldes.set(d, (soldes.get(d) ?? 0) + montant);
        soldes.set(c, (soldes.get(c) ?? 0) - montant);
      }
      const e = etatsDepuisSoldes(soldes);
      expect(totalActifs(e)).toBe(totalPassifs(e));
      expect(resultatNet(e)).toBe(e.resultat);
    }
  });
});

describe('detailLigne', () => {
  it('adds up to the line, in every column', () => {
    const colonnes = [calculerEtats(annee, fin), calculerEtats(annee, { au: '2026-03-31', brouillards: true })];
    for (const l of [...ACTIFS, ...PASSIFS, ...RESULTAT].filter((x) => x.rubrique)) {
      const detail = detailLigne(l, colonnes);
      colonnes.forEach((e, i) => expect(detail.reduce((t, d) => t + d.montants[i], 0), l.label).toBe(l.valeur!(e)));
    }
  });
});

describe('lignesUtiles', () => {
  it('keeps a deduction and its net only when there is one', () => {
    const ids = lignesUtiles(ACTIFS, [calculerEtats(annee, fin)]).map((l) => l.id);
    expect(ids).toContain('amortCorporelles');
    expect(ids).toContain('net-corporelles');
    expect(ids).toContain('stocks');
    expect(ids).not.toContain('provStocks');
    expect(ids).not.toContain('net-stocks');
  });
});

describe('controles', () => {
  const ids = (ecritures: Ecriture[], precedent = false, arrete = fin) =>
    controles(calculerEtats(ecritures, arrete), ecritures, arrete, precedent, AN).map((c) => c.id);

  it('only mentions the drafts for a clean year', () => {
    expect(ids(annee, true)).toEqual(['brouillards']);
    expect(ids(annee, true, { ...fin, brouillards: false })).toEqual([]);
  });

  it('finds what makes the statements wrong or incomplete', () => {
    const sansOuverture = annee.slice(1);
    expect(ids(sansOuverture, true)).toContain('ouverture');
    expect(ids(sansOuverture, false)).not.toContain('ouverture');
    expect(ids([ecriture('OD', '2026-01-02', [['60700000', 10, 0]])])).toContain('desequilibre');
    const divers = [ecriture('OD', '2026-01-02', [['46000000', 10, 0], ['54100000', 0, 40], ['58000000', 5, 0], ['60300000', 25, 0], ['13100000', 0, 0]])];
    expect(ids(divers)).toEqual(['caisse', 'attente', 'virements', 'stocks603']);
    // Two accounts that cancel each other are still two open accounts.
    expect(ids([ecriture('OD', '2026-01-02', [['46100000', 10, 0], ['46200000', 0, 10]])])).toEqual(['attente']);
    expect(ids([ecriture('OD', '2026-01-02', [['58100000', 10, 0], ['58200000', 0, 10]])])).toEqual(['virements']);
    expect(ids([ecriture('AN', '2026-01-01', [['53200000', 10, 0], ['13100000', 0, 10]])])).toEqual(['compte13']);
  });
});
