import { describe, expect, it } from 'vitest';
import type { Account } from '@/features/plan-comptable/accounts';
import type { Ecriture, LigneEcriture } from '@/features/saisie/ecritures';
import {
  balance,
  balanceEquilibree,
  centralisateur,
  COMPTE_REPORT_CREDITEUR,
  COMPTE_REPORT_DEBITEUR,
  exercicePrecedent,
  grandLivre,
  grandLivreToCsv,
  mouvementsParCompte,
  parseBalanceImport,
  reportANouveau,
  type Periode,
} from './calculs';

let n = 0;
function ecriture(journal: string, date: string, lignes: [string, number, number][], statut: Ecriture['statut'] = 'validee'): Ecriture {
  n++;
  return {
    id: `e${n}`,
    journal,
    date,
    piece: '',
    libelle: `Écriture ${n}`,
    lignes: lignes.map(([compte, debit, credit]): LigneEcriture => ({ compte, libelle: '', debit, credit })),
    statut,
    numero: statut === 'validee' ? `${journal}-2026-0000${n}` : '',
    creePar: 'Test',
    creeLe: `2026-01-01T00:00:0${n % 10}Z`,
    validePar: '',
    valideLe: '',
  };
}

const AN = new Set(['AN']);
const annee: Periode = { du: '2026-01-01', au: '2026-12-31', brouillards: true };

// Opening: bank 5 000 / capital 5 000. January: purchase 1 191 TTC. March: sale 2 380 TTC, paid in April.
const ecritures = [
  ecriture('AN', '2026-01-01', [
    ['53200000', 5_000_000, 0],
    ['10100000', 0, 5_000_000],
  ]),
  ecriture('ACH', '2026-01-15', [
    ['60700000', 1_000_000, 0],
    ['43662000', 190_000, 0],
    ['40100001', 0, 1_190_000],
  ]),
  ecriture('VTE', '2026-03-10', [
    ['41100001', 2_380_000, 0],
    ['70700000', 0, 2_000_000],
    ['43650000', 0, 380_000],
  ]),
  ecriture(
    'BQ',
    '2026-04-02',
    [
      ['53200000', 2_380_000, 0],
      ['41100001', 0, 2_380_000],
    ],
    'brouillard',
  ),
];

const libelles = (numero: string) => ({ '53200000': 'Banques', '4': 'Tiers' })[numero] ?? `Compte ${numero}`;

describe('balance', () => {
  it('nets the opening and closing balances and stays balanced', () => {
    const b = balance(mouvementsParCompte(ecritures, annee, AN), 'compte', libelles);
    const banque = b.lignes.find((l) => l.compte === '53200000')!;
    expect(banque).toMatchObject({ ouvDebit: 5_000_000, debit: 2_380_000, credit: 0, soldeDebit: 7_380_000, soldeCredit: 0 });
    const client = b.lignes.find((l) => l.compte === '41100001')!;
    expect(client).toMatchObject({ debit: 2_380_000, credit: 2_380_000, soldeDebit: 0, soldeCredit: 0 });
    expect(balanceEquilibree(b.total)).toBe(true);
    expect(b.total.soldeDebit).toBe(5_000_000 + 2_380_000 + 1_000_000 + 190_000);
  });

  it('leaves drafts out when asked', () => {
    const b = balance(mouvementsParCompte(ecritures, { ...annee, brouillards: false }, AN), 'compte', libelles);
    expect(b.lignes.find((l) => l.compte === '53200000')!.debit).toBe(0);
    expect(balanceEquilibree(b.total)).toBe(true);
  });

  it('moves entries before the period into the opening columns', () => {
    const m = mouvementsParCompte(ecritures, { du: '2026-03-01', au: '2026-12-31', brouillards: true }, AN);
    expect(m.get('60700000')).toMatchObject({ ouvDebit: 1_000_000, debit: 0 });
    expect(m.get('70700000')).toMatchObject({ ouvCredit: 0, credit: 2_000_000 });
  });

  it('ignores entries after the period', () => {
    const m = mouvementsParCompte(ecritures, { du: '2026-01-01', au: '2026-01-31', brouillards: true }, AN);
    expect(m.has('70700000')).toBe(false);
  });

  it('groups by class or prefix, with subtotals per class', () => {
    const b = balance(mouvementsParCompte(ecritures, annee, AN), '1', libelles);
    expect(b.lignes.map((l) => l.compte)).toEqual(['1', '4', '5', '6', '7']);
    expect(b.lignes.find((l) => l.compte === '4')!.libelle).toBe('Tiers');
    const b2 = balance(mouvementsParCompte(ecritures, annee, AN), '2', libelles);
    expect(b2.lignes.map((l) => l.compte)).toContain('43');
    expect(b2.classes.map((c) => c.compte)).toEqual(['1', '4', '5', '6', '7']);
  });

  it('filters accounts for a balance auxiliaire', () => {
    const b = balance(mouvementsParCompte(ecritures, annee, AN), 'compte', libelles, (c) => c.startsWith('411'));
    expect(b.lignes.map((l) => l.compte)).toEqual(['41100001']);
  });
});

describe('grand livre', () => {
  it('starts each account with its opening balance and keeps a running balance', () => {
    const gl = grandLivre(ecritures, annee, AN);
    const banque = gl.find((c) => c.compte === '53200000')!;
    expect(banque.report).toBe(5_000_000);
    expect(banque.lignes).toHaveLength(1);
    expect(banque.lignes[0]).toMatchObject({ debit: 2_380_000, solde: 7_380_000, brouillard: true });
    expect(banque.solde).toBe(7_380_000);
  });

  it('lists lines in date order and filters accounts', () => {
    const gl = grandLivre(ecritures, annee, AN, (c) => c.startsWith('411'));
    expect(gl).toHaveLength(1);
    expect(gl[0].lignes.map((l) => l.date)).toEqual(['2026-03-10', '2026-04-02']);
    expect(gl[0].lignes.map((l) => l.solde)).toEqual([2_380_000, 0]);
  });

  it('exports the report, the lines and the total of each account', () => {
    const csv = grandLivreToCsv(grandLivre(ecritures, annee, AN, (c) => c === '53200000'), libelles);
    const rows = csv.replace('﻿', '').split('\r\n');
    expect(rows).toHaveLength(4);
    expect(rows[1]).toContain('Report à nouveau');
    expect(rows[1]).toContain('5000,000 D');
    expect(rows[2]).toContain('Brouillard');
    expect(rows[3]).toContain('7380,000 D');
  });
});

describe('centralisateur', () => {
  it('totals entries per month and journal', () => {
    const c = centralisateur(ecritures, true);
    expect(c.cellules.get('2026-01')!.get('ACH')).toEqual({ debit: 1_190_000, credit: 1_190_000, ecritures: 1 });
    expect(c.parJournal.get('BQ')!.ecritures).toBe(1);
    expect(c.total.ecritures).toBe(4);
    expect(centralisateur(ecritures, false).total.ecritures).toBe(3);
  });
});

describe('report à nouveau', () => {
  it('carries balance-sheet accounts and puts a profit in 1211', () => {
    const r = reportANouveau(ecritures);
    expect(r.resultat).toBe(1_000_000);
    expect(r.brouillards).toBe(1);
    const byCompte = new Map(r.lignes.map((l) => [l.compte, l]));
    expect(byCompte.get('53200000')).toMatchObject({ debit: 7_380_000, credit: 0 });
    expect(byCompte.get(COMPTE_REPORT_CREDITEUR)).toMatchObject({ debit: 0, credit: 1_000_000 });
    expect(byCompte.has('41100001')).toBe(false); // settled
    expect(byCompte.has('60700000')).toBe(false);
    const d = r.lignes.reduce((s, l) => s + l.debit, 0);
    const c = r.lignes.reduce((s, l) => s + l.credit, 0);
    expect(d).toBe(c);
  });

  it('puts a loss in 1218', () => {
    const r = reportANouveau([
      ecriture('ACH', '2025-05-01', [
        ['60700000', 500_000, 0],
        ['53200000', 0, 500_000],
      ]),
    ]);
    expect(r.resultat).toBe(-500_000);
    expect(r.lignes).toEqual([
      { compte: COMPTE_REPORT_DEBITEUR, libelle: '', debit: 500_000, credit: 0 },
      { compte: '53200000', libelle: '', debit: 0, credit: 500_000 },
    ]);
  });

  it('finds the previous exercice', () => {
    const ex = [
      { annee: 2024, debut: '2024-01-01', fin: '2024-12-31' },
      { annee: 2026, debut: '2026-01-01', fin: '2026-12-31' },
      { annee: 2025, debut: '2025-01-01', fin: '2025-12-31' },
    ];
    expect(exercicePrecedent(ex[1], ex)?.annee).toBe(2025);
    expect(exercicePrecedent(ex[0], ex)).toBeUndefined();
  });
});

describe('import de balance', () => {
  const accounts: Account[] = ['10100000', '53200000', '41100001'].map((numero) => ({
    numero,
    libelle: numero,
    actif: true,
    origine: 'sce',
  }));

  it('reads debit / credit columns with a header', () => {
    const rows = parseBalanceImport('Compte;Libellé;Débit;Crédit\n53200000;Banque;5 000,000;\n10100000;Capital;;5000,000\n', accounts);
    expect(rows).toEqual([
      { ligne: 2, compte: '53200000', debit: 5_000_000, credit: 0 },
      { ligne: 3, compte: '10100000', debit: 0, credit: 5_000_000 },
    ]);
  });

  it('reads a single signed balance column and pads short numbers', () => {
    const rows = parseBalanceImport('5320\t1500.5\n1010\t-1500.5', accounts);
    expect(rows.map((r) => [r.compte, r.debit, r.credit])).toEqual([
      ['53200000', 1_500_500, 0],
      ['10100000', 0, 1_500_500],
    ]);
  });

  it('flags unknown accounts and unreadable amounts, skips zero balances', () => {
    const rows = parseBalanceImport('99999999;10;0\n53200000;abc;0\n41100001;0;0', accounts);
    expect(rows).toHaveLength(2);
    expect(rows[0].erreur).toBe('Compte absent du plan comptable.');
    expect(rows[1].erreur).toBe('Montant illisible.');
  });
});
