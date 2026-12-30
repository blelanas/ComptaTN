import { describe, expect, it } from 'vitest';
import { referenceAccounts, type Account } from '@/features/plan-comptable/accounts';
import { COMPTES, totaux, type Ecriture } from '@/features/saisie/ecritures';
import { defaultJournaux } from '@/features/saisie/journaux';
import { exerciceCalendaire, exercicePourDate, makeExercice } from '@/features/societes/model';
import type { Tiers } from '@/features/tiers/model';
import type { CelluleLue } from '@/lib/tableur';
import { CREER, lireBalance, preparerOuverture } from './balance';
import { CHAMPS_BALANCE, colonnesManquantes, devinerSansEntetes, trouverColonnesBalance, trouverDisposition, trouverEntetes } from './colonnes';
import { aCreerPour, choixInitial, lirePieces, montantsFacture, resoudre, type Choix, type Contexte } from './journaux';
import { lireCompte, lireDate, lireMontant, lireTaux } from './valeurs';

const compte = (numero: string, libelle = numero, actif = true): Account => ({ numero, libelle, actif, origine: 'perso' });
const accounts = [...referenceAccounts(), compte('10100000', 'Capital'), compte('40100001', 'Papeterie du Lac'), compte('41100001', 'Client Exemple')].filter(
  (a, i, l) => l.findIndex((b) => b.numero === a.numero) === i,
);
const tiers = (id: string, type: Tiers['type'], nom: string, c: string): Tiers => ({
  id, type, nom, compte: c, matriculeFiscal: '', adresse: '', ville: '', telephone: '', email: '', delaiPaiement: 30, actif: true,
});
const ctx: Contexte = {
  journaux: defaultJournaux(),
  accounts,
  tiers: [tiers('f1', 'fournisseur', 'Papeterie du Lac', '40100001'), tiers('c1', 'client', 'Client Exemple', '41100001')],
  exercices: [exerciceCalendaire(2026)],
  existantes: [],
};

const importer = (rows: CelluleLue[][], choix: Partial<Choix> = {}, c: Partial<Contexte> = {}) => {
  const { disposition, entetes } = trouverDisposition(rows);
  expect(colonnesManquantes(disposition, entetes.colonnes)).toEqual([]);
  const lues = lirePieces(rows, entetes.ligne + 1, disposition, entetes.colonnes);
  return { disposition, ...resoudre(lues, { ...ctx, ...c }, { ...choixInitial(), ...choix }) };
};
const lignes = (p: { draft: { lignes: { compte: string; debit: number; credit: number }[] } }) => p.draft.lignes.map((l) => [l.compte, l.debit, l.credit]);

describe('cell values', () => {
  it('reads dates however they are written', () => {
    for (const d of ['15/03/2026', '15-3-26', '2026-03-15', '2026-03-15T00:00:00', '20260315', '15.03.2026', '15 mars 2026', 46096, '46096']) {
      expect(lireDate(d)).toBe('2026-03-15');
    }
    for (const d of ['31/02/2026', 'hier', '', 12]) expect(lireDate(d)).toBeNull();
  });

  it('reads amounts, negatives and rounding', () => {
    expect(lireMontant('1 191,500')).toBe(1_191_500);
    expect(lireMontant('(5,000)')).toBe(-5000);
    expect(lireMontant('5-')).toBe(-5000);
    expect(lireMontant(0.1 + 0.2)).toBe(300);
    expect(lireMontant('-')).toBe(0);
    expect(lireMontant('12,34567')).toBe(12_346);
    expect(lireMontant('abc')).toBeNull();
  });

  it('reads rates and accounts', () => {
    expect([lireTaux('19 %'), lireTaux(0.19), lireTaux('19,0'), lireTaux('')]).toEqual([19, 19, 19, null]);
    expect(lireCompte('401.00001')).toEqual({ compte: '40100001', nom: '' });
    expect(lireCompte('40100001 - Papeterie')).toEqual({ compte: '40100001', nom: 'Papeterie' });
    expect(lireCompte(53200000).compte).toBe('53200000');
  });
});

describe('exercice to create', () => {
  it('follows the calendar of the nearest exercice, without overlap', () => {
    const x26 = exerciceCalendaire(2026);
    expect(exercicePourDate('2024-05-02', [x26])).toMatchObject({ debut: '2024-01-01', fin: '2024-12-31' });
    expect(exercicePourDate('2028-05-02', [x26])).toMatchObject({ debut: '2028-01-01', fin: '2028-12-31' });
    expect(exercicePourDate('2026-05-02', [x26])).toBeNull();
    const decale = makeExercice('2025-07-01', '2026-06-30');
    expect(exercicePourDate('2026-08-01', [decale])).toMatchObject({ debut: '2026-07-01', fin: '2027-06-30' });
    expect(exercicePourDate('2025-02-01', [decale])).toMatchObject({ debut: '2024-07-01', fin: '2025-06-30' });
    // A short year between two others.
    const court = makeExercice('2024-01-01', '2024-09-30');
    expect(exercicePourDate('2025-02-01', [court, decale])).toMatchObject({ debut: '2024-10-01', fin: '2025-06-30' });
  });
});

describe('balance of last year', () => {
  const fichier: CelluleLue[][] = [
    ['Société Exemple'],
    [],
    ['', '', 'Mouvements', '', 'Soldes', ''],
    ['Compte', 'Intitulé', 'Débit', 'Crédit', 'Débit', 'Crédit'],
    ['1', 'Capitaux', '', '', '', 30_000],
    ['10100000', 'Capital', 0, 30_000, 0, 30_000],
    ['401', 'Fournisseurs', '', '', '', 10_000],
    ['40100001', 'Papeterie du Lac', 5000, 9000, 0, 4000],
    ['40100077', 'Imprimerie Nouvelle', 0, 6000, 0, 6000],
    ['53200000', 'Banque', 80_000, 30_000, 50_000, 0],
    ['60700000', 'Achats', 60_000, 0, 60_000, 0],
    ['70700000', 'Ventes', 0, 70_000, 0, 70_000],
    ['TOTAL', '', '', '', 110_000, 110_000],
  ];
  const lire = (rows: CelluleLue[][]) => {
    const e = trouverEntetes(rows, CHAMPS_BALANCE);
    expect(colonnesManquantes('balance', e.colonnes)).toEqual([]);
    return lireBalance(rows, e.ligne + 1, e.colonnes);
  };

  it('takes the closing columns and leaves totals out', () => {
    const b = lire(fichier);
    expect(b.totaux).toBe(3);
    expect(b.lignes.map((l) => [l.compte, l.solde])).toEqual([
      ['10100000', -30_000_000], ['40100001', -4_000_000], ['40100077', -6_000_000], ['53200000', 50_000_000], ['60700000', 60_000_000], ['70700000', -70_000_000],
    ]);
  });

  it('carries the profit forward and never opens classes 6 and 7', () => {
    const o = preparerOuverture(lire(fichier), accounts, { '40100077': CREER });
    expect(o).toMatchObject({ resultat: 10_000_000, compteReport: '12110000', totalDebit: 110_000_000, totalCredit: 110_000_000, pret: true });
    expect(o.lignes.map((l) => [l.compte, l.debit, l.credit])).toEqual([
      ['10100000', 0, 30_000_000], ['12110000', 0, 10_000_000], ['40100001', 0, 4_000_000], ['40100077', 0, 6_000_000], ['53200000', 50_000_000, 0],
    ]);
    expect(totaux(o.lignes).ecart).toBe(0);
    expect(o.aCreer).toContainEqual({ numero: '40100077', libelle: 'Imprimerie Nouvelle' });
    // The comparison column keeps every class.
    expect(o.cloture.map((l) => l.compte)).toContain('60700000');
  });

  it('carries a loss to 12180000', () => {
    const o = preparerOuverture(lire([['Compte', 'Débit', 'Crédit'], ['10100000', 0, 100], ['53200000', 70, 0], ['60700000', 30, 0]]), accounts, {});
    expect(o).toMatchObject({ resultat: -30_000, compteReport: '12180000', pret: true });
    expect(o.lignes.find((l) => l.compte === '12180000')).toMatchObject({ debit: 30_000, credit: 0 });
  });

  it('takes a file with only classes 1 to 5 as it is', () => {
    const o = preparerOuverture(lire([['Compte', 'Solde'], ['101', -100], ['532', 100]]), accounts, {});
    expect(o).toMatchObject({ resultat: 0, compteReport: null, pret: true });
    expect(o.lignes.map((l) => l.compte)).toEqual(['10100000', '53200000']);
  });

  it('waits for a decision on missing accounts, and refuses a gap', () => {
    const b = lire(fichier);
    expect(preparerOuverture(b, accounts, {})).toMatchObject({ pret: false, manquants: [{ compte: '40100077', numero: '40100077', solde: -6_000_000 }] });
    const remplace = preparerOuverture(b, accounts, { '40100077': '40100001' });
    expect(remplace.lignes.find((l) => l.compte === '40100001')).toMatchObject({ credit: 10_000_000 });
    const faux = preparerOuverture(lire([['Compte', 'Débit', 'Crédit'], ['10100000', 0, 100], ['53200000', 70, 0]]), accounts, {});
    expect(faux).toMatchObject({ pret: false, totalDebit: 70_000, totalCredit: 100_000 });
  });

  it('keeps a subtotal that does not add up, and reports unreadable lines', () => {
    const b = lire([['Compte', 'Débit', 'Crédit'], ['401', 0, 999], ['40100001', 0, 100], ['532', 'x', ''], ['8', 5, 0]]);
    expect(b.lignes.map((l) => [l.compte, l.erreur])).toEqual([['401', undefined], ['40100001', undefined], ['532', 'Montant illisible.']]);
    expect(b.horsBilan).toBe(1);
  });
});

describe('journals, one line per account', () => {
  const rows: CelluleLue[][] = [
    ['Journal', 'Date', 'N° pièce', 'Référence', 'Compte', 'Libellé', 'Débit', 'Crédit'],
    ['ACH', '2026-01-15', 7, 'FA-1', '60700000', 'Achat papier', 100, ''],
    ['ACH', '2026-01-15', 7, 'FA-1', '43660000', 'TVA', 19, ''],
    ['ACH', '2026-01-15', 7, 'FA-1', '40100001', 'Papeterie', '', 119],
    ['BQ', '15/02/2026', 'VIR9', '', '40100001', 'Règlement', '119,000', ''],
    ['BQ', '15/02/2026', 'VIR9', '', '53200000', 'Règlement', '', '119,000'],
  ];

  it('groups lines into pieces and puts each one in its exercice', () => {
    const r = importer(rows);
    expect(r.disposition).toBe('compte');
    expect(r.pieces.map((p) => [p.statut, p.annee, p.draft.journal, p.draft.date, p.draft.ordre, p.draft.piece])).toEqual([
      ['valide', 2026, 'ACH', '2026-01-15', 7, 'FA-1'],
      ['valide', 2026, 'BQ', '2026-02-15', undefined, 'VIR9'],
    ]);
    expect(lignes(r.pieces[0])).toEqual([['60700000', 100_000, 0], ['43660000', 19_000, 0], ['40100001', 0, 119_000]]);
  });

  it('without a piece number, cuts when the lines balance', () => {
    const r = importer([
      ['Date', 'Compte', 'Débit', 'Crédit'],
      ['2026-01-02', '53200000', 10, ''], ['2026-01-02', '70700000', '', 10],
      ['2026-01-02', '53200000', 20, ''], ['2026-01-02', '70700000', '', 20],
    ], { journalParDefaut: 'OD' });
    expect(r.pieces.map((p) => [p.statut, p.draft.journal, p.draft.lignes.length])).toEqual([['valide', 'OD', 2], ['valide', 'OD', 2]]);
  });

  it('follows a table written in blocks (date only on the first line)', () => {
    const r = importer([
      ['Journal', 'Date', 'N° pièce', 'Compte', 'Débit', 'Crédit'],
      ['OD', '2026-01-02', 1, '60700000', 10, ''], ['', '', '', '53200000', '', 10],
      ['OD', '2026-01-03', 2, '60700000', 5, ''], ['', '', '', '53200000', '', 5],
    ]);
    expect(r.pieces.map((p) => [p.statut, p.draft.date, p.draft.lignes.length])).toEqual([['valide', '2026-01-02', 2], ['valide', '2026-01-03', 2]]);
  });

  it('explains every error', () => {
    const r = importer([
      ['Journal', 'Date', 'N° pièce', 'Compte', 'Débit', 'Crédit'],
      ['OD', '2026-01-02', 1, '99999999', 10, ''], ['OD', '2026-01-02', 1, '53200000', '', 10],
      ['OD', '31/02/2026', 2, '60700000', 10, ''], ['OD', '31/02/2026', 2, '53200000', '', 10],
      ['OD', '2026-01-04', 3, '60700000', 10, ''], ['OD', '2026-01-04', 3, '53200000', '', 9],
      ['ZZ', '2026-01-05', 4, '60700000', 10, ''], ['ZZ', '2026-01-05', 4, '53200000', '', 10],
      ['OD', '2024-01-05', 5, '60700000', 10, ''], ['OD', '2024-01-05', 5, '53200000', '', 10],
    ]);
    expect(r.pieces.map((p) => p.erreurs)).toEqual([
      ['Compte inconnu : 99999999.'],
      ['Date invalide : « 31/02/2026 ».'],
      ['Écriture non équilibrée : écart de 1,000.'],
      ['Journal inconnu : « ZZ ».'],
      ['L’exercice 2024 n’existe pas.'],
    ]);
    expect(r.exercices).toMatchObject([{ exercice: { annee: 2024 }, pieces: 1 }]);
    expect(r.comptes).toMatchObject([{ compte: '99999999', numero: null, pieces: 1 }]);
  });

  it('covers several years, and refuses a closed one', () => {
    const exercices = [{ ...exerciceCalendaire(2024), statut: 'cloture' as const }, exerciceCalendaire(2025), exerciceCalendaire(2026)];
    const r = importer([
      ['Date', 'Compte', 'Débit', 'Crédit'],
      ['2024-03-02', '53200000', 10, ''], ['2024-03-02', '70700000', '', 10],
      ['2025-03-02', '53200000', 10, ''], ['2025-03-02', '70700000', '', 10],
      ['2026-03-02', '53200000', 10, ''], ['2026-03-02', '70700000', '', 10],
    ], { journalParDefaut: 'OD' }, { exercices });
    expect(r.pieces.map((p) => [p.annee, p.statut])).toEqual([[2024, 'erreur'], [2025, 'valide'], [2026, 'valide']]);
    expect(r.pieces[0].erreurs).toEqual(['L’exercice 2024 est clôturé.']);
  });

  it('creates or replaces what is unknown once decided', () => {
    const f: CelluleLue[][] = [['Journal', 'Date', 'Compte', 'Intitulé', 'Débit', 'Crédit'], ['BQ2', '2026-01-02', '62700009', 'Frais divers', 10, ''], ['BQ2', '2026-01-02', '53200000', 'Banque', '', 10]];
    expect(importer(f).pieces[0].statut).toBe('erreur');
    const r = importer(f, { comptes: { '62700009': CREER }, journaux: { BQ2: '+banque' }, tresoreries: { BQ2: '53200000' } });
    expect(r.pieces[0].statut).toBe('valide');
    expect(r.aCreer).toMatchObject({ comptes: [{ numero: '62700009', libelle: 'Frais divers' }], journaux: [{ code: 'BQ2', type: 'banque', contrepartie: '53200000' }] });
    const s = importer(f, { comptes: { '62700009': '60700000' }, journaux: { BQ2: 'OD' } });
    expect(s.pieces[0]).toMatchObject({ statut: 'valide', draft: { journal: 'OD' } });
    expect(s.aCreer.comptes).toEqual([]);
  });

  it('matches usual journal names', () => {
    const f = (j: string): CelluleLue[][] => [['Journal', 'Date', 'Compte', 'Débit', 'Crédit'], [j, '2026-01-02', '60700000', 10, ''], [j, '2026-01-02', '53200000', '', 10]];
    for (const [nom, code] of [['Achats', 'ACH'], ['VT', 'VTE'], ['BNQ', 'BQ'], ['CAISSE', 'CAI'], ['od', 'OD']]) {
      expect(importer(f(nom)).pieces[0]).toMatchObject({ statut: 'valide', draft: { journal: code } });
    }
  });
});

describe('possible duplicates', () => {
  const f = (date: string, ref: string, m: number): CelluleLue[][] => [['Journal', 'Date', 'Référence', 'Compte', 'Débit', 'Crédit'], ['ACH', date, ref, '60700000', m, ''], ['ACH', date, ref, '40100001', '', m]];
  const enBase = (e: Partial<Ecriture>): Ecriture => ({
    id: 'e1', journal: 'ACH', date: '2026-01-15', ordre: 3, piece: 'FA-001', libelle: '', statut: 'brouillard', numero: '', creePar: '', creeLe: '', validePar: '', valideLe: '',
    lignes: [{ compte: '60700000', libelle: '', debit: 100_000, credit: 0 }, { compte: '40100001', libelle: '', debit: 0, credit: 100_000 }], ...e,
  });

  it('compares with what is already in Raqib', () => {
    const existantes = [enBase({})];
    expect(importer(f('2026-02-20', 'FA-001', 100), {}, { existantes }).pieces[0]).toMatchObject({ statut: 'doublon', doublon: 'Même référence et même montant que la pièce ACH n° 3 du 15/01/2026.' });
    expect(importer(f('2026-01-15', '', 100), {}, { existantes }).pieces[0].statut).toBe('doublon');
    // Another invoice of the same amount, the same day.
    expect(importer(f('2026-01-15', 'FA-002', 100), {}, { existantes }).pieces[0].statut).toBe('valide');
    expect(importer(f('2026-01-15', 'FA-001', 120), {}, { existantes }).pieces[0].statut).toBe('valide');
  });

  it('compares the lines of the file with each other, and keeps free numbers only', () => {
    const rows: CelluleLue[][] = [
      ['Journal', 'Date', 'N° pièce', 'Compte', 'Débit', 'Crédit'],
      ['ACH', '2026-01-15', 3, '60700000', 5, ''], ['ACH', '2026-01-15', 3, '40100001', '', 5],
      ['ACH', '2026-01-15', 4, '60700000', 5, ''], ['ACH', '2026-01-15', 4, '40100001', '', 5],
    ];
    const r = importer(rows, {}, { existantes: [enBase({})] });
    expect(r.pieces.map((p) => [p.statut, p.draft.ordre])).toEqual([['valide', undefined], ['doublon', 4]]);
  });
});

describe('journals, one line per invoice', () => {
  it('works out HT, TVA and timbre from what the file gives', () => {
    const l = { ht: null, tva: null, taux: null, timbre: null, ttc: null };
    const attendu = { ht: 100_000, tva: 19_000, timbre: 1000 };
    expect(montantsFacture({ ...l, ht: 100_000, tva: 19_000, timbre: 1000 })).toEqual(attendu);
    expect(montantsFacture({ ...l, ht: 100_000, taux: 19, ttc: 120_000 })).toEqual(attendu);
    expect(montantsFacture({ ...l, ht: 100_000, tva: 19_000, ttc: 120_000 })).toEqual(attendu);
    expect(montantsFacture({ ...l, ht: 100_000, ttc: 120_000 })).toEqual(attendu);
    expect(montantsFacture({ ...l, taux: 19, timbre: 1000, ttc: 120_000 })).toEqual(attendu);
    expect(montantsFacture({ ...l, ht: -100_000, taux: 19 })).toEqual({ ht: -100_000, tva: -19_000, timbre: 0 });
    expect(montantsFacture({ ...l, ht: 100_000, tva: 19_000, ttc: 150_000 })).toMatch(/HT \+ TVA = 119,000/);
    expect(montantsFacture(l)).toMatch(/manquant/);
  });

  const achats: CelluleLue[][] = [
    ['Date', 'N° facture', 'Fournisseur', 'Matricule fiscal', 'Montant HT', 'Taux TVA', 'Timbre', 'Total TTC'],
    ['2026-01-10', 'F-10', 'papeterie du lac', '', 100, '19%', 1, 120],
    ['2026-01-11', 'F-11', 'Nouveau Fournisseur', '1234567A', 200, 0.07, '', 214],
    ['2026-01-12', 'A-1', 'Papeterie du Lac', '', -50, 19, '', -59.5],
  ];

  it('turns invoices into entries, credit notes the other way round', () => {
    const r = importer(achats, { journalParDefaut: 'ACH', tiers: { 'fournisseur:nouveau fournisseur': CREER } });
    expect(r.disposition).toBe('facture');
    expect(r.pieces.map((p) => p.erreurs)).toEqual([[], [], []]);
    expect(lignes(r.pieces[0])).toEqual([[COMPTES.achats, 100_000, 0], [COMPTES.tvaDeductible, 19_000, 0], [COMPTES.timbreCharge, 1000, 0], ['40100001', 0, 120_000]]);
    expect(r.aCreer.tiers).toMatchObject([{ nom: 'Nouveau Fournisseur', type: 'fournisseur', compte: '40100002', matricule: '1234567A' }]);
    expect(r.pieces[1].draft.lignes.at(-1)).toMatchObject({ compte: '40100002', credit: 214_000 });
    expect(r.pieces[2].draft.lignes.at(-1)).toMatchObject({ compte: '40100001', debit: 59_500, credit: 0 });
    for (const p of r.pieces) expect(totaux(p.draft.lignes).ecart).toBe(0);
  });

  it('asks about unknown suppliers and merges the TVA rates of one invoice', () => {
    expect(importer(achats, { journalParDefaut: 'ACH' }).tiers).toMatchObject([{ nom: 'Nouveau Fournisseur', pieces: 1 }]);
    const r = importer([
      ['Date', 'N° facture', 'Client', 'HT', 'Taux TVA'],
      ['2026-01-10', 'V1', 'Client Exemple', 100, 19], ['2026-01-10', 'V1', 'Client Exemple', 50, 7],
    ], { journalParDefaut: 'VTE' });
    expect(r.pieces).toHaveLength(1);
    expect(r.pieces[0].statut).toBe('valide');
    expect(r.pieces[0].draft.lignes[0]).toMatchObject({ compte: '41100001', debit: 172_500 });
  });
});

describe('bank and cash, one line per payment', () => {
  it('uses the account of the journal as counterpart', () => {
    const r = importer([
      ['Date', 'Libellé', 'Tiers', 'Compte', 'Entrée', 'Sortie'],
      ['2026-01-01', 'Solde initial', '', '', '', ''],
      ['2026-01-10', 'Chèque 12', 'Papeterie du Lac', '', '', 120],
      ['2026-01-11', 'Virement', 'Client Exemple', '', 500, ''],
      ['2026-01-12', 'Frais', '', '62700000', '', 5],
    ], { journalParDefaut: 'BQ' });
    expect(r.disposition).toBe('tresorerie');
    expect(r.pieces.map((p) => p.erreurs)).toEqual([[], [], []]);
    expect(r.pieces.map(lignes)).toEqual([
      [['40100001', 120_000, 0], ['53200000', 0, 120_000]],
      [['53200000', 500_000, 0], ['41100001', 0, 500_000]],
      [['62700000', 5000, 0], ['53200000', 0, 5000]],
    ]);
  });
});

describe('found by the review', () => {
  it('takes the signed closing balance, not the movements beside it', () => {
    const rows: CelluleLue[][] = [
      ['Compte', 'Libellé', 'Report', 'Débit', 'Crédit', 'Solde'],
      ['53200000', 'Banque', 40000, 10000, 0, 50000],
      ['10130000', 'Capital', -40000, 0, 10000, -50000],
    ];
    const { ligne, colonnes } = trouverColonnesBalance(rows);
    expect(colonnes).toEqual({ compte: 0, libelle: 1, solde: 5 });
    expect(lireBalance(rows, ligne + 1, colonnes).lignes.map((l) => l.solde)).toEqual([50_000_000, -50_000_000]);
    // Without a sign, « Solde » cannot tell debit from credit.
    const sansSigne = rows.map((l, i) => (i ? l.map((c) => (typeof c === 'number' ? Math.abs(c) : c)) : l));
    expect(trouverColonnesBalance(sansSigne).colonnes).toEqual({ compte: 0, libelle: 1, debit: 3, credit: 4 });
  });

  it('reads C and D as on a bank statement for payments', () => {
    const r = importer([['Date', 'Libellé', 'Client', 'Montant', 'Sens', 'Encaissement prévu'], ['05/03/2026', 'Virement', 'Client Exemple', 500, 'C'], ['06/03/2026', 'Frais', 'Papeterie du Lac', 20, 'D']].map((l) => l.slice(0, 5)), { journalParDefaut: 'BQ' });
    expect(r.disposition).toBe('tresorerie');
    expect(r.pieces.map((p) => p.erreurs)).toEqual([[], []]);
    expect(r.pieces.map((p) => lignes(p)[0].slice(1))).toEqual([[500_000, 0], [20_000, 0]]);
    expect(r.pieces.map((p) => lignes(p)[0][0])).toEqual(['53200000', '40100001']);
  });

  it('puts the replacement of a missing TVA account on the line', () => {
    const r = importer(
      [['Date', 'Fournisseur', 'HT', 'Taux de TVA'], ['05/03/2026', 'Papeterie du Lac', 100, 19]],
      { journalParDefaut: 'ACH', comptes: { [COMPTES.tvaDeductible]: '43660000' } },
      { accounts: [...accounts.filter((a) => a.numero !== COMPTES.tvaDeductible), compte('43660000')] },
    );
    expect(r.pieces[0].statut).toBe('valide');
    expect(lignes(r.pieces[0]).map((l) => l[0])).toEqual(['60700000', '43660000', '40100001']);
  });

  it('never posts an invoice on a tiers of the other kind, but accepts a refund', () => {
    const facture = importer([['Date', 'Fournisseur', 'HT', 'Taux de TVA'], ['05/03/2026', 'Client Exemple', 100, 19]], { journalParDefaut: 'ACH' });
    expect(facture.pieces[0].statut).toBe('erreur');
    expect(facture.tiers.map((t) => [t.type, t.nom])).toEqual([['fournisseur', 'Client Exemple']]);
    const retour = importer([['Date', 'Libellé', 'Client', 'Entrée', 'Sortie'], ['05/03/2026', 'Remboursement', 'Client Exemple', '', 50]], { journalParDefaut: 'BQ' });
    expect(lignes(retour.pieces[0]).map((l) => l[0])).toEqual(['41100001', '53200000']);
  });

  const releve = (...rows: CelluleLue[][]): CelluleLue[][] => [['Journal', 'Date', 'Libellé', 'Client', 'Entrée', 'Sortie'], ...rows];

  it('asks about a second bank instead of merging it, and about its account', () => {
    const rows = releve(['BQ', '05/03/2026', 'Virement', 'Client Exemple', 500, ''], ['BQ2', '05/03/2026', 'Virement', 'Client Exemple', 700, '']);
    const r = importer(rows);
    expect(r.journaux.map((j) => j.nom)).toEqual(['BQ2']);
    expect(r.pieces.map((p) => p.statut)).toEqual(['valide', 'erreur']);
    // Alone, another name of the bank journal is still recognised.
    expect(importer(releve(rows[2])).pieces[0].draft.journal).toBe('BQ');

    const sansCompte = importer(rows, { journaux: { BQ2: '+banque' } });
    expect(sansCompte.pieces[1].erreurs).toEqual(['Choisissez le compte de banque du journal BQ2.']);
    const cree = importer(rows, { journaux: { BQ2: '+banque' }, tresoreries: { BQ2: '53200009' }, comptes: { '53200009': CREER } });
    expect(cree.pieces[1].statut).toBe('valide');
    expect(lignes(cree.pieces[1])[0]).toEqual(['53200009', 700_000, 0]);
    const besoins = aCreerPour(cree, cree.pieces);
    expect(besoins.journaux.map((j) => [j.code, j.contrepartie])).toEqual([['BQ2', '53200009']]);
    expect(besoins.comptes.map((c) => c.numero)).toEqual(['53200009']);
  });

  it('refuses a closed treasury account', () => {
    const r = importer(releve(['BQ', '05/03/2026', 'Virement', 'Client Exemple', 500, '']), {}, { accounts: accounts.map((a) => (a.numero === '53200000' ? { ...a, actif: false } : a)) });
    expect(r.pieces[0].erreurs).toEqual(['Compte fermé : 53200000.']);
  });

  it('leaves the balance rows of a statement out, not a payment that mentions one', () => {
    const r = importer(
      releve(
        ['BQ', '01/01/2026', 'SOLDE INITIAL', '', 5000, ''],
        ['BQ', '31/01/2026', 'Nouveau solde', '', 5200, ''],
        ['BQ', '31/01/2026', 'Solde au 31/01/2026', '', 5200, ''],
        ['BQ', '10/01/2026', 'Solde facture 12', '', 200, ''],
        ['BQ', '11/01/2026', 'Solde initial du chantier', 'Client Exemple', 300, ''],
      ),
      { compteTresorerie: '60700000' },
    );
    expect(r.pieces.map((p) => p.draft.libelle)).toEqual(['Solde facture 12', 'Solde initial du chantier']);
  });

  it('refuses a customer account on a purchase, and the other way round', () => {
    const facture = (journal: string, compteTiers: string) =>
      importer([['Journal', 'Date', 'Fournisseur', 'HT', 'Taux de TVA'], [journal, '05/03/2026', compteTiers, 100, 19]]).pieces[0].erreurs;
    expect(facture('ACH', '41100001')).toEqual(['Le compte 41100001 n’est pas un compte de fournisseur (40…).']);
    expect(facture('VTE', '40100001')).toEqual(['Le compte 40100001 n’est pas un compte de client (41…).']);
    expect(facture('ACH', '40100001')).toEqual([]);
  });

  it('refuses an amount that is too big, however it is written', () => {
    expect(lireMontant('999999999999999999,12345')).toBeNull();
    expect(lireMontant('-999999999999999999,12345')).toBeNull();
    expect(lireMontant('12,34567')).toBe(12_346);
  });

  it('reads an account with dots and its name in one cell', () => {
    expect(lireCompte('401.00001 - Papeterie')).toEqual({ compte: '40100001', nom: 'Papeterie' });
    expect(devinerSansEntetes([['31.12.2025', 'Balance'], ['401.00001', 'Papeterie', 0, 10]])).toEqual({ compte: 0, libelle: 1, debit: 2, credit: 3 });
  });

  it('never drops a balance row silently, but skips titles repeated on each page', () => {
    const c = { compte: 0, libelle: 1, debit: 2, credit: 3 };
    const lue = lireBalance([['', 'Banque', '12O0,000', ''], ['', 'Caisse', 50, 'abc'], ['Compte', 'Libellé', 'Débit', 'Crédit'], ['', '', '31/12/2025', '31/12/2025'], ['', 'Page 2 sur 3', '', '']], 0, c);
    expect(lue.lignes.map((l) => [l.rang, l.erreur])).toEqual([[1, 'Montant illisible.'], [2, 'Montant illisible.']]);
  });

  it('blocks the import when the account of the result is closed', () => {
    const lue = lireBalance([['53200000', 'Banque', 10, 0], ['70700000', 'Ventes', 0, 10]], 0, { compte: 0, libelle: 1, debit: 2, credit: 3 });
    expect(preparerOuverture(lue, accounts, {})).toMatchObject({ reportFerme: false, pret: true });
    const ferme = [...accounts.filter((a) => a.numero !== '12110000'), compte('12110000', 'Report', false)];
    expect(preparerOuverture(lue, ferme, {})).toMatchObject({ reportFerme: true, pret: false });
  });

  it('keeps one invoice whole when several rows share the account and the rate', () => {
    const f = (...rows: CelluleLue[][]) => importer([['Date', 'N° facture', 'Fournisseur', 'Compte', 'HT', 'Taux TVA'], ...rows], { journalParDefaut: 'ACH' });
    const row = (ht: CelluleLue, ref = 'F1', taux = 19): CelluleLue[] => ['2026-01-10', ref, 'Papeterie du Lac', '60700000', ht, taux];
    const r = f(row(100), row(50), row(200, 'F1', 7));
    expect(r.pieces.map((p) => [p.statut, p.rangs])).toEqual([['valide', [2, 3, 4]]]);
    expect(lignes(r.pieces[0])).toEqual([['60700000', 350_000, 0], [COMPTES.tvaDeductible, 42_500, 0], ['40100001', 0, 392_500]]);
    // The very same row twice is not added: the user decides.
    const copie = f(row(100), row(50), row(100), row(100, 'F2'));
    expect(copie.pieces.map((p) => [p.statut, p.rangs, p.doublon])).toEqual([
      ['valide', [2, 3], undefined],
      ['doublon', [4], 'Ligne identique à la ligne 2 du fichier.'],
      ['valide', [5], undefined],
    ]);
    // The whole file pasted twice: nothing of the copy is ticked.
    expect(f(row(100), row(50), row(100), row(50)).pieces.map((p) => p.statut)).toEqual(['valide', 'doublon', 'doublon']);
    // An unreadable row blocks the whole invoice.
    expect(f(row(100), row('12O')).pieces.map((p) => [p.statut, p.rangs])).toEqual([['erreur', [2, 3]]]);
    expect(f(row(100), row('12O'), row(100)).pieces.map((p) => [p.statut, p.rangs])).toEqual([['erreur', [2, 3, 4]]]);
  });

  it('takes one opening balance per exercice from a file', () => {
    const an = (date: string, n: number): CelluleLue[][] => [['AN', date, n, '53200000', 10, ''], ['AN', date, n, '10100000', '', 10]];
    const r = importer([['Journal', 'Date', 'N° pièce', 'Compte', 'Débit', 'Crédit'], ...an('2026-01-01', 1), ...an('2026-01-02', 2), ...an('2025-01-01', 1)], {}, { exercices: [exerciceCalendaire(2026), exerciceCalendaire(2025)] });
    expect(r.pieces.map((p) => p.erreurs)).toEqual([[], ['L’exercice 2026 a déjà une balance d’ouverture.'], []]);
  });

  it('never gives a new piece the date of the one above', () => {
    const r = importer([
      ['Journal', 'Date', 'N° pièce', 'Compte', 'Débit', 'Crédit'],
      ['OD', '2026-01-02', 1, '60700000', 10, ''], ['', '', 1, '53200000', '', 10],
      ['OD', '', 2, '60700000', 5, ''], ['', '', '', '53200000', '', 5],
      ['OD', '2026-01-04', 3, '60700000', 7, ''], ['', '', '', '53200000', '', 7],
    ]);
    expect(r.pieces.map((p) => [p.draft.date, p.draft.lignes.length, p.erreurs])).toEqual([['2026-01-02', 2, []], ['', 2, ['Date manquante.']], ['2026-01-04', 2, []]]);
  });

  it('asks for the date of a new piece in a file without numbers', () => {
    const r = importer([
      ['Journal', 'Date', 'Compte', 'Débit', 'Crédit'],
      ['OD', '2026-01-02', '60700000', 10, ''], ['', '', '53200000', '', 10],
      ['OD', '', '60700000', 5, ''], ['', '', '53200000', '', 5],
    ]);
    expect(r.pieces.map((p) => [p.draft.date, p.draft.lignes.length, p.erreurs])).toEqual([['2026-01-02', 2, []], ['', 2, ['Date manquante.']]]);
  });

  it('reads « 40100001-Papeterie », but leaves « 401-A » to the user', () => {
    expect(lireCompte('40100001-Papeterie')).toEqual({ compte: '40100001', nom: 'Papeterie' });
    expect(lireCompte('401-A').compte).toBe('401-A');
    expect(lireCompte('401-00001').compte).toBe('40100001');
  });

  it('ignores the total of a class that is not used, not a wrong one', () => {
    const c = { compte: 0, libelle: 1, debit: 2, credit: 3 };
    const lue = lireBalance([['3', 'Stocks', 0, 0], ['5', 'Trésorerie', 0, 0], ['53200000', 'Banque', 10, 0], ['4', 'Tiers', 7, 0]], 0, c);
    expect(lue.totaux).toBe(1);
    expect(lue.lignes.map((l) => [l.compte, Boolean(l.erreur)])).toEqual([['5', true], ['53200000', false], ['4', true]]);
  });

  it('reports every piece without a date', () => {
    const r = importer([
      ['Journal', 'Date', 'N° pièce', 'Compte', 'Débit', 'Crédit'],
      ['OD', '32/01/2026', 1, '60700000', 10, 0],
      ['OD', '', 1, '53200000', 0, 10],
      ['OD', '', 2, '60700000', 20, 0],
      ['OD', '', 2, '53200000', 0, 20],
    ]);
    expect(r.pieces.map((p) => p.erreurs)).toEqual([['Date invalide : « 32/01/2026 ».'], ['Date manquante.']]);
  });
});
