import { describe, expect, it } from 'vitest';
import { referenceAccounts } from '@/features/plan-comptable/accounts';
import { exerciceCalendaire } from '@/features/societes/model';
import { emptyTiers, suggestTiersCompte, validateTiers, type Tiers } from '@/features/tiers/model';
import { formatMontant, montantInput, parseMontant } from '@/lib/money';
import {
  COMPTES,
  cleanEcriture,
  ecrituresToCsv,
  genererLignes,
  hasErrors,
  ligneDEquilibre,
  matchesEcriture,
  moisDeExercice,
  soldeDesComptes,
  soldesParCompte,
  totaux,
  validateEcriture,
  ventiler,
  type Ecriture,
  type EcritureDraft,
} from './ecritures';
import { defaultJournaux, normalizeJournalCode, validateJournal } from './journaux';
import { remove, upsert, valider } from './stockage';

const accounts = referenceAccounts();
const journaux = defaultJournaux();
const ctx = { accounts, journaux, exercice: exerciceCalendaire(2026) };

function draft(patch: Partial<EcritureDraft> = {}): EcritureDraft {
  return {
    journal: 'ACH',
    date: '2026-03-15',
    piece: 'FA-102',
    libelle: 'Facture Sahel',
    lignes: [
      { compte: '60700000', libelle: '', debit: 100_000, credit: 0 },
      { compte: '40100000', libelle: '', debit: 0, credit: 100_000 },
    ],
    ...patch,
  };
}

function ecriture(id: string, patch: Partial<Ecriture> = {}): Ecriture {
  return {
    ...draft(),
    id,
    statut: 'brouillard',
    numero: '',
    creePar: 'u1',
    creeLe: `2026-03-01T10:00:0${id.length}Z`,
    validePar: '',
    valideLe: '',
    ...patch,
  };
}

describe('montants (millimes)', () => {
  it('reads French and plain formats', () => {
    expect(parseMontant('1 191,5')).toBe(1_191_500);
    expect(parseMontant('1191.500')).toBe(1_191_500);
    expect(parseMontant('1.191,5')).toBe(1_191_500);
    expect(parseMontant('1,191.5')).toBe(1_191_500);
    expect(parseMontant('12')).toBe(12_000);
    expect(parseMontant('0,001')).toBe(1);
    expect(parseMontant('')).toBe(0);
    expect(parseMontant('-5')).toBe(-5_000);
  });

  it('refuses text and more than 3 decimals', () => {
    expect(parseMontant('abc')).toBeNull();
    expect(parseMontant('1,0001')).toBeNull();
    expect(parseMontant('1 2 3,4,5')).toBeNull();
  });

  it('formats with 3 decimals and gives back an editable value', () => {
    expect(formatMontant(1_191_000).replace(/\s/g, ' ')).toBe('1 191,000');
    expect(formatMontant(-0)).toBe('0,000');
    expect(montantInput(1_191_500)).toBe('1191,5');
    expect(montantInput(0)).toBe('');
    expect(parseMontant(montantInput(123_456_789))).toBe(123_456_789);
  });
});

describe('journaux', () => {
  it('ships the usual Tunisian journals with bank and cash accounts that exist', () => {
    expect(journaux.map((j) => j.code)).toEqual(['ACH', 'VTE', 'BQ', 'CAI', 'OD', 'AN']);
    const numeros = new Set(accounts.map((a) => a.numero));
    for (const j of journaux) if (j.contrepartie) expect(numeros.has(j.contrepartie)).toBe(true);
  });

  it('validates code, label and counterpart', () => {
    expect(normalizeJournalCode(' bq 2 ')).toBe('BQ2');
    expect(validateJournal({ code: 'BQ2', libelle: 'BIAT', contrepartie: '53200000' }, journaux, accounts, null)).toEqual({});
    expect(validateJournal({ code: 'ACH', libelle: 'x', contrepartie: '' }, journaux, accounts, null).code).toMatch(/déjà/);
    expect(validateJournal({ code: 'X', libelle: '', contrepartie: '' }, journaux, accounts, null)).toMatchObject({
      code: expect.any(String),
      libelle: expect.any(String),
    });
    expect(validateJournal({ code: 'BQ2', libelle: 'B', contrepartie: '53' }, journaux, accounts, null).contrepartie).toMatch(
      /8 chiffres/,
    );
  });
});

describe('saisie rapide', () => {
  it('uses accounts present in the SCE reference chart', () => {
    const numeros = new Set(accounts.map((a) => a.numero));
    for (const compte of Object.values(COMPTES)) expect(numeros.has(compte), compte).toBe(true);
  });

  it('adds TVA and timbre to the HT amount', () => {
    expect(ventiler(1_000_000, 19, false)).toEqual({ ht: 1_000_000, tva: 190_000, timbre: 0, ttc: 1_190_000 });
    expect(ventiler(1_000_000, 19, true)).toEqual({ ht: 1_000_000, tva: 190_000, timbre: 1_000, ttc: 1_191_000 });
    expect(ventiler(1_000_000, 13, false).ttc).toBe(1_130_000);
    expect(ventiler(1_000_000, 7, false).ttc).toBe(1_070_000);
    expect(ventiler(1_000_000, 0, false)).toEqual({ ht: 1_000_000, tva: 0, timbre: 0, ttc: 1_000_000 });
  });

  it('rounds TVA to the millime and keeps the HT as typed', () => {
    expect(ventiler(100_003, 7, false)).toEqual({ ht: 100_003, tva: 7_000, timbre: 0, ttc: 107_003 });
    expect(ventiler(100_008, 7, false).tva).toBe(7_001);
    expect(ventiler(33_333, 19, false)).toEqual({ ht: 33_333, tva: 6_333, timbre: 0, ttc: 39_666 });
  });

  it('gives nothing, not even the timbre, without an amount', () => {
    expect(ventiler(0, 19, true)).toEqual({ ht: 0, tva: 0, timbre: 0, ttc: 0 });
  });

  it('builds a balanced purchase', () => {
    const lignes = genererLignes({
      journalType: 'achats',
      compteTiers: '40100001',
      compteHT: COMPTES.achats,
      montant: 1_000_000,
      taux: 19,
      timbre: true,
      contrepartie: '',
      encaissement: false,
      libelle: 'Facture 12',
    });
    expect(lignes.map((l) => [l.compte, l.debit, l.credit])).toEqual([
      ['60700000', 1_000_000, 0],
      ['43662000', 190_000, 0],
      ['66500000', 1_000, 0],
      ['40100001', 0, 1_191_000],
    ]);
    expect(totaux(lignes).ecart).toBe(0);
  });

  it('builds a balanced sale without TVA line at 0 %', () => {
    const lignes = genererLignes({
      journalType: 'ventes',
      compteTiers: '41100001',
      compteHT: COMPTES.ventes,
      montant: 500_000,
      taux: 0,
      timbre: false,
      contrepartie: '',
      encaissement: true,
      libelle: 'Export',
    });
    expect(lignes).toHaveLength(2);
    expect(totaux(lignes).ecart).toBe(0);
  });

  it('builds a balanced sale with TVA and timbre', () => {
    const lignes = genererLignes({
      journalType: 'ventes',
      compteTiers: '41100001',
      compteHT: COMPTES.ventes,
      montant: 500_000,
      taux: 19,
      timbre: true,
      contrepartie: '',
      encaissement: true,
      libelle: 'Facture',
    });
    expect(lignes[0]).toMatchObject({ compte: '41100001', debit: 596_000, credit: 0 });
    expect(lignes.map((l) => l.credit).sort((a, b) => a - b)).toEqual([0, 1_000, 95_000, 500_000]);
    expect(totaux(lignes).ecart).toBe(0);
  });

  it('builds bank receipts and payments', () => {
    const base = { journalType: 'banque' as const, compteHT: '', taux: 0 as const, timbre: false, contrepartie: '53200000', libelle: 'Virement', montant: 50_000 };
    expect(genererLignes({ ...base, compteTiers: '41100001', encaissement: true })[0]).toMatchObject({ compte: '53200000', debit: 50_000 });
    expect(genererLignes({ ...base, compteTiers: '40100001', encaissement: false })[0]).toMatchObject({ compte: '40100001', debit: 50_000 });
  });
});

describe('validation des écritures', () => {
  it('accepts a balanced entry', () => {
    expect(hasErrors(validateEcriture(draft(), ctx, true))).toBe(false);
  });

  it('lets an unbalanced draft be saved but not validated', () => {
    const d = draft({ lignes: [{ compte: '60700000', libelle: '', debit: 100_000, credit: 0 }] });
    expect(hasErrors(validateEcriture(d, ctx, false))).toBe(false);
    expect(validateEcriture(d, ctx, true).global).toBeTruthy();
    const unbalanced = draft({
      lignes: [
        { compte: '60700000', libelle: '', debit: 100_000, credit: 0 },
        { compte: '40100000', libelle: '', debit: 0, credit: 90_000 },
      ],
    });
    expect(validateEcriture(unbalanced, ctx, true).global).toMatch(/équilibrée/);
  });

  it('checks accounts, amounts, dates and journal', () => {
    const errors = validateEcriture(
      draft({
        journal: 'ZZZ',
        date: '2025-12-31',
        lignes: [
          { compte: '40', libelle: '', debit: 10, credit: 0 },
          { compte: '99999999', libelle: '', debit: 0, credit: 0 },
          { compte: '60700000', libelle: '', debit: 5, credit: 5 },
          { compte: '', libelle: '', debit: 0, credit: 0 },
        ],
      }),
      ctx,
      false,
    );
    expect(errors.journal).toBeTruthy();
    expect(errors.date).toMatch(/exercice/);
    expect(errors.lignes[0].compte).toMatch(/8 chiffres/);
    expect(errors.lignes[1]).toMatchObject({ compte: 'Compte inconnu.', montant: 'Montant manquant.' });
    expect(errors.lignes[2].montant).toMatch(/pas les deux/);
    expect(errors.lignes[3]).toBeUndefined();
    expect(validateEcriture(draft({ date: '2026-02-30' }), ctx, false).date).toBe('Date invalide.');
  });

  it('refuses entries in a closed exercice', () => {
    expect(validateEcriture(draft(), { ...ctx, exercice: { ...ctx.exercice, statut: 'cloture' } }, false).date).toMatch(/clôturé/);
  });

  it('cleans lines and proposes the balancing amount', () => {
    const cleaned = cleanEcriture(draft({ lignes: [...draft().lignes, { compte: '', libelle: '', debit: 0, credit: 0 }] }));
    expect(cleaned.lignes).toHaveLength(2);
    expect(cleaned.lignes[0].libelle).toBe('Facture Sahel');
    expect(ligneDEquilibre([{ compte: 'x', libelle: '', debit: 300, credit: 0 }])).toEqual({ debit: 0, credit: 300 });
  });
});

describe('stockage et numérotation', () => {
  it('numbers by date then creation, with no gaps, per journal', () => {
    const a = ecriture('a', { date: '2026-03-20' });
    const b = ecriture('bb', { date: '2026-03-05' });
    const c = ecriture('ccc', { date: '2026-03-10', journal: 'VTE' });
    const byMonth = new Map([['2026-03', [a, b, c]]]);
    const compteurs = { 'ACH-2026': 4 };
    const done = valider(byMonth, compteurs, [a, b, c], 2026, 'u2', 'now');
    expect(done.map((e) => [e.id, e.numero])).toEqual([
      ['bb', 'ACH-2026-00005'],
      ['ccc', 'VTE-2026-00001'],
      ['a', 'ACH-2026-00006'],
    ]);
    expect(compteurs).toEqual({ 'ACH-2026': 6, 'VTE-2026': 1 });
    expect(byMonth.get('2026-03')!.every((e) => e.statut === 'validee')).toBe(true);
  });

  it('skips entries already validated or deleted', () => {
    const a = ecriture('a', { statut: 'validee', numero: 'ACH-2026-00001' });
    const byMonth = new Map([['2026-03', [a]]]);
    const compteurs = { 'ACH-2026': 1 };
    expect(valider(byMonth, compteurs, [a, ecriture('gone')], 2026, 'u', 'now')).toEqual([]);
    expect(compteurs['ACH-2026']).toBe(1);
  });

  it('locks validated entries', () => {
    const v = ecriture('a', { statut: 'validee' });
    expect(() => upsert([v], { ...v, statut: 'brouillard' })).toThrow(/validée/);
    expect(() => remove([v], 'a')).toThrow(/validée/);
    expect(upsert([ecriture('a')], ecriture('a', { libelle: 'Nouveau' }))[0].libelle).toBe('Nouveau');
    expect(remove([ecriture('a')], 'a')).toEqual([]);
  });
});

describe('consultation', () => {
  it('computes balances by account and by prefix', () => {
    const soldes = soldesParCompte([ecriture('a'), ecriture('b')]);
    expect(soldes.get('60700000')).toEqual({ debit: 200_000, credit: 0 });
    expect(soldeDesComptes(soldes, ['6'])).toBe(200_000);
    expect(soldeDesComptes(soldes, ['40'])).toBe(-200_000);
  });

  it('finds entries by text, account or amount', () => {
    const e = ecriture('a');
    expect(matchesEcriture(e, 'sahel')).toBe(true);
    expect(matchesEcriture(e, 'FA-102')).toBe(true);
    expect(matchesEcriture(e, '607')).toBe(true);
    expect(matchesEcriture(e, '100')).toBe(true);
    expect(matchesEcriture(e, 'loyer')).toBe(false);
  });

  it('exports one CSV row per line', () => {
    const csv = ecrituresToCsv([ecriture('a', { statut: 'validee', numero: 'ACH-2026-00001' })]);
    const rows = csv.replace('﻿', '').split('\r\n');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toBe('ACH;ACH-2026-00001;15/03/2026;FA-102;60700000;Facture Sahel;100,000;;Validée');
  });

  it('lists the months of an exercice, including shifted ones', () => {
    expect(moisDeExercice(exerciceCalendaire(2026))).toHaveLength(12);
    expect(moisDeExercice({ debut: '2025-07-01', fin: '2026-06-30' })[0]).toBe('2025-07');
    expect(moisDeExercice({ debut: '2025-07-01', fin: '2026-06-30' }).at(-1)).toBe('2026-06');
  });
});

describe('tiers', () => {
  it('gets the next auxiliary account under 401 / 411', () => {
    expect(suggestTiersCompte('fournisseur', accounts)).toBe('40100001');
    expect(suggestTiersCompte('client', [...accounts, { numero: '41100001', libelle: 'A', actif: true, origine: 'perso' }])).toBe(
      '41100002',
    );
  });

  it('validates name, matricule, e-mail and payment terms', () => {
    const existing: Tiers = { ...emptyTiers('client'), id: 't1', nom: 'A', matriculeFiscal: '1234567A', compte: '41100001', actif: true };
    expect(validateTiers({ ...emptyTiers('client'), nom: 'Sahel' }, [existing], null)).toEqual({});
    const errors = validateTiers(
      { ...emptyTiers('client'), nom: '', matriculeFiscal: '1234567 a', email: 'x@', delaiPaiement: 400 },
      [existing],
      null,
    );
    expect(Object.keys(errors).sort()).toEqual(['delaiPaiement', 'email', 'matriculeFiscal', 'nom']);
    expect(validateTiers({ ...emptyTiers('client'), nom: 'A', matriculeFiscal: '1234567A' }, [existing], 't1')).toEqual({});
  });
});
