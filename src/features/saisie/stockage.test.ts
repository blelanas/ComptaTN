import { describe, expect, it } from 'vitest';
import { exerciceCalendaire, makeExercice } from '@/features/societes/model';
import { createLocalRepository } from '@/lib/repository.local';
import type { Ecriture } from './ecritures';
import {
  avecNumeros,
  ecrirePlages,
  fromStored,
  lirePlages,
  Livres,
  numerosLibres,
  tailleEcriture,
  type DemandeReimputation,
  type ImportRecord,
  type Numeros,
} from './stockage';

const x2026 = exerciceCalendaire(2026);
const x2025 = exerciceCalendaire(2025);

function e(id: string, patch: Partial<Ecriture> = {}): Ecriture {
  return {
    id,
    journal: 'ACH',
    date: '2026-03-15',
    ordre: 0,
    piece: '',
    libelle: id,
    lignes: [
      { compte: '60700000', libelle: id, debit: 100_000, credit: 0 },
      { compte: '40100001', libelle: id, debit: 0, credit: 100_000 },
    ],
    statut: 'brouillard',
    numero: '',
    creePar: 'u',
    creeLe: '2026-03-01T10:00:00Z',
    validePar: '',
    valideLe: '',
    ...patch,
  };
}

const livres = (list: Ecriture[] = [], numeros: Numeros = {}, imports: ImportRecord[] = []) => {
  const mois = new Map<string, Ecriture[]>();
  for (const x of list) mois.set(x.date.slice(0, 7), [...(mois.get(x.date.slice(0, 7)) ?? []), x]);
  return new Livres(mois, numeros, imports);
};
const toutes = (l: Livres) => [...l.mois.values()].flat();
const ordres = (l: Livres) => Object.fromEntries(toutes(l).map((x) => [x.id, x.ordre]));

const record = (id: string, patch: Partial<ImportRecord> = {}): ImportRecord => ({
  id,
  type: 'journaux',
  fichier: 'f.xlsx',
  le: '2026-04-01T00:00:00Z',
  par: 'u',
  nombre: 0,
  debit: 0,
  du: '2026-01-01',
  au: '2026-12-31',
  exercices: [2026],
  statut: 'actif',
  ...patch,
});

describe('plages de numéros', () => {
  it('writes and reads ranges, and finds the free numbers', () => {
    expect(ecrirePlages([3, 1, 2, 7, 9, 8, 12])).toBe('1-3,7-9,12');
    expect([...lirePlages('1-3,7,9-10')]).toEqual([1, 2, 3, 7, 9, 10]);
    expect(lirePlages(undefined).size).toBe(0);
    expect(numerosLibres(lirePlages('1-3,6'))).toEqual([4, 5]);
    expect(numerosLibres(new Set())).toEqual([]);
  });
});

describe('n° de pièce', () => {
  it('counts per journal and per exercice', () => {
    const l = livres();
    expect(l.enregistrer(e('a'), x2026).ordre).toBe(1);
    expect(l.enregistrer(e('b'), x2026).ordre).toBe(2);
    expect(l.enregistrer(e('c', { journal: 'VTE' }), x2026).ordre).toBe(1);
    expect(l.enregistrer(e('d', { date: '2025-05-02' }), x2025).ordre).toBe(1);
    expect(l.numeros['2026'].utilises).toEqual({ ACH: '1-2', VTE: '1' });
    expect(l.delta).toBe(4);
  });

  it('gives the next number when another person took it first, or refuses a number typed by hand', () => {
    const l = livres();
    l.enregistrer(e('a', { ordre: 1 }), x2026);
    expect(l.enregistrer(e('b', { ordre: 1 }), x2026).ordre).toBe(2);
    expect(() => l.enregistrer(e('c', { ordre: 2 }), x2026, { impose: true })).toThrow(/n° de pièce 2 est déjà utilisé. Prochain numéro : 3/);
    expect(l.enregistrer(e('c', { ordre: 10 }), x2026, { impose: true }).ordre).toBe(10);
    expect(l.enregistrer(e('d'), x2026).ordre).toBe(11);
  });

  it('two people saving at the same time get two numbers', async () => {
    const repo = createLocalRepository();
    const c = await repo.createCompany({ raisonSociale: 'Deux', matriculeFiscal: '', activite: '', adresse: '', ville: '' }, x2026);
    const saved = await Promise.all(['a', 'b', 'c', 'd'].map((id) => repo.saveEcriture(c.id, x2026, e(id, { ordre: 1 }))));
    expect(saved.map((s) => s.ordre).sort()).toEqual([1, 2, 3, 4]);
  });

  it('keeps its number when edited, moved to another month or validated', () => {
    const l = livres();
    const a = l.enregistrer(e('a'), x2026);
    l.enregistrer(e('b'), x2026);
    const moved = l.enregistrer({ ...a, date: '2026-04-02' }, x2026, { ancienMois: '2026-03' });
    expect(moved.ordre).toBe(1);
    expect(toutes(l).filter((x) => x.id === 'a')).toHaveLength(1);
    const [done] = l.valider([moved], x2026, 'v', 'now');
    expect(done).toMatchObject({ ordre: 1, numero: 'ACH-2026-00001', statut: 'validee', validePar: 'v' });
  });

  it('frees the number of a deleted draft and of a changed journal or number', () => {
    const l = livres();
    const a = l.enregistrer(e('a'), x2026);
    const b = l.enregistrer(e('b'), x2026);
    l.supprimer('b', '2026-03', x2026);
    expect(l.numeros['2026'].utilises.ACH).toBe('1');
    expect(l.enregistrer(e('c'), x2026).ordre).toBe(2);
    expect(l.enregistrer({ ...a, journal: 'OD', ordre: 0 }, x2026).ordre).toBe(1);
    expect(l.numeros['2026'].utilises).toEqual({ ACH: '2', OD: '1' });
    expect(b.ordre).toBe(2);
    // Same journal, another number: the old one is free again.
    const c = toutes(l).find((x) => x.id === 'c')!;
    expect(l.enregistrer({ ...c, ordre: 3 }, x2026, { impose: true }).ordre).toBe(3);
    expect(l.numeros['2026'].utilises.ACH).toBe('3');
  });

  it('saves and validates in one step', () => {
    const l = livres();
    expect(l.enregistrer(e('a'), x2026, { valider: { par: 'v', le: 'now' } })).toMatchObject({ statut: 'validee', numero: 'ACH-2026-00001' });
  });

  it('numbers existing entries: validated ones keep theirs, drafts follow by date, references stay', () => {
    const old = [
      e('v2', { statut: 'validee', numero: 'ACH-2026-00002', piece: 'FA-7' }),
      e('v1', { statut: 'validee', numero: 'ACH-2026-00001', date: '2026-02-01' }),
      e('b2', { date: '2026-05-10', piece: 'FA-9' }),
      e('b1', { date: '2026-04-10' }),
    ];
    const l = livres(old);
    expect(l.enregistrer(e('new'), x2026).ordre).toBe(5);
    expect(ordres(l)).toEqual({ v1: 1, v2: 2, b1: 3, b2: 4, new: 5 });
    expect(toutes(l).find((x) => x.id === 'b2')!.piece).toBe('FA-9');
    // The screen shows the same numbers before they are recorded.
    expect(Object.fromEntries(avecNumeros(old).map((x) => [x.id, x.ordre]))).toEqual({ v1: 1, v2: 2, b1: 3, b2: 4 });
  });

  it('reads every month only until the numbers are recorded', () => {
    expect(Livres.moisALire({}, [x2026], ['2026-03'])).toHaveLength(12);
    const l = livres();
    l.enregistrer(e('a'), x2026);
    expect(Livres.moisALire(l.numeros, [x2026], ['2026-03'])).toEqual(['2026-03']);
  });

  it('locks validated entries', () => {
    const l = livres();
    const a = l.enregistrer(e('a'), x2026, { valider: { par: 'v', le: 'now' } });
    expect(() => l.enregistrer(a, x2026)).toThrow(/validée/);
    expect(() => l.supprimer('a', '2026-03', x2026)).toThrow(/validée/);
    expect(l.valider([a, e('gone')], x2026, 'v', 'now')).toEqual([]);
  });

  it('keeps the new fields when stored, and leaves out the empty ones', () => {
    const [back] = fromStored([{ ...e('a', { ordre: 4, importId: 'i1', corrige: ['z#0'] }), inconnu: 1 }]);
    expect(back).toMatchObject({ ordre: 4, importId: 'i1', corrige: ['z#0'] });
    expect(back).not.toHaveProperty('inconnu');
    expect(fromStored([e('b')])[0]).not.toHaveProperty('importId');
  });
});

describe('import', () => {
  it('puts each entry in its month and exercice, keeps free numbers and numbers the others by date', () => {
    const l = livres();
    l.enregistrer(e('deja'), x2026);
    const lot = {
      record: record('i1', { exercices: [2025, 2026] }),
      ecritures: [
        e('n2', { date: '2026-06-02' }),
        e('n1', { date: '2026-06-01' }),
        e('garde', { ordre: 8 }),
        e('pris', { ordre: 1, date: '2026-07-01' }),
        e('vieux', { date: '2025-12-31' }),
      ],
    };
    const out = l.importer(lot, [x2025, x2026]);
    expect(ordres(l)).toEqual({ deja: 1, garde: 8, n1: 9, n2: 10, pris: 11, vieux: 1 });
    expect(out.every((x) => x.importId === 'i1' && x.statut === 'brouillard')).toBe(true);
    expect(l.mois.get('2025-12')).toHaveLength(1);
    // Sent twice (lost connection): nothing is added again.
    expect(l.importer(lot, [x2025, x2026])).toEqual([]);
    expect(toutes(l)).toHaveLength(6);
  });

  it('refuses a date outside the exercices given', () => {
    expect(() => livres().importer({ record: record('i'), ecritures: [e('a', { date: '2024-01-01' })] }, [x2026])).toThrow(/dehors/);
  });

  it('cancels a whole import, even when a draft moved to another month', () => {
    const l = livres();
    l.enregistrer(e('main'), x2026);
    const [a] = l.importer({ record: record('i1'), ecritures: [e('a'), e('b')] }, [x2026]);
    l.enregistrer({ ...a, date: '2026-09-09' }, x2026, { ancienMois: '2026-03' });
    expect(l.annulerImport('i1', [x2026])).toBe(2);
    expect(toutes(l).map((x) => x.id)).toEqual(['main']);
    expect(l.numeros['2026'].utilises.ACH).toBe('1');
    expect(l.imports[0].statut).toBe('annule');
    expect(l.delta).toBe(1);
    expect(() => l.annulerImport('i1', [x2026])).toThrow(/déjà annulé/);
  });

  it('refuses to cancel once an entry is validated', () => {
    const l = livres();
    const [a] = l.importer({ record: record('i1'), ecritures: [e('a'), e('b')] }, [x2026]);
    l.valider([a], x2026, 'v', 'now');
    expect(() => l.annulerImport('i1', [x2026])).toThrow(/1 écriture de cet import est déjà validée/);
    expect(toutes(l)).toHaveLength(2);
  });

  it('replaces the opening balance it was shown, never another one nor a validated one', () => {
    const an = (id: string) => e(id, { journal: 'AN', date: '2026-01-01' });
    const balance = { annee: 2026, au: '2025-12-31', lignes: [], fichier: 'b.xlsx', importId: 'i2' };
    const lot = (remplace?: Ecriture) => ({ record: record('i2', { type: 'balance' }), ecritures: [an('new')], ouverture: { remplace, balance } });
    const l = livres();
    l.importer({ record: record('i1', { type: 'balance' }), ecritures: [an('old')], ouverture: { balance } }, [x2026]);
    expect(() => l.importer(lot(), [x2026])).toThrow(/existe déjà/);
    l.importer(lot(an('old')), [x2026]);
    expect(ordres(l)).toEqual({ new: 1 });
    expect(l.imports.map((i) => i.statut)).toEqual(['remplace', 'actif']);
    expect(l.balances.get('2026-01')).toBe(balance);
    l.annulerImport('i2', [x2026]);
    expect(l.balances.get('2026-01')).toBeNull();

    const v = livres([e('v', { journal: 'AN', date: '2026-01-01', statut: 'validee', numero: 'AN-2026-00001' })]);
    expect(() => v.importer(lot(an('v')), [x2026])).toThrow(/déjà validée/);
  });

  it('replaces an opening balance written in another opening journal', () => {
    const ancien = e('old', { journal: 'RAN', date: '2026-01-01', ordre: 1 });
    const l = livres([ancien]);
    const balance = { annee: 2026, au: '2025-12-31', lignes: [], fichier: 'b.xlsx', importId: 'i1' };
    l.importer({ record: record('i1', { type: 'balance' }), ecritures: [e('new', { journal: 'AN', date: '2026-01-01' })], ouverture: { remplace: ancien, balance } }, [x2026]);
    expect(toutes(l).map((x) => [x.id, x.journal])).toEqual([['new', 'AN']]);
    expect(l.delta).toBe(0);
  });

  it('the kept closing balance follows an exercice whose end moves to another year', async () => {
    const repo = createLocalRepository();
    const c = await repo.createCompany({ raisonSociale: 'Gamma', matriculeFiscal: '', activite: '', adresse: '', ville: '' }, x2026);
    const balance = { annee: 2026, au: '2025-12-31', lignes: [], fichier: 'b.xlsx', importId: 'i1' };
    await repo.importer(c.id, [x2026], { record: record('i1', { type: 'balance' }), ecritures: [e('an', { journal: 'AN', date: '2026-01-01' })], ouverture: { balance } });
    const long = makeExercice('2026-01-01', '2027-06-30');
    expect(long.annee).toBe(2027);
    expect(await repo.loadBalancePrecedente(c.id, long.debut)).toMatchObject({ importId: 'i1' });
    await repo.annulerImport(c.id, [long], 'i1');
    expect(await repo.loadBalancePrecedente(c.id, long.debut)).toBeNull();
  });

  it('a balance import whose draft was deleted by hand no longer owns the kept closing balance', () => {
    const lot = (id: string) => ({
      record: record(id, { type: 'balance' }),
      ecritures: [e(`an-${id}`, { journal: 'AN', date: '2026-01-01' })],
      ouverture: { balance: { annee: 2026, au: '2025-12-31', lignes: [], fichier: 'b.xlsx', importId: id } },
    });
    const l = livres();
    l.importer(lot('i1'), [x2026]);
    l.supprimer('an-i1', '2026-01', x2026);
    l.importer(lot('i2'), [x2026]);
    expect(l.imports.map((i) => i.statut)).toEqual(['remplace', 'actif']);
    expect(() => l.annulerImport('i1', [x2026])).toThrow();
    expect(l.balances.get('2026-01')?.importId).toBe('i2');
  });

  it('refuses a month that would not fit in the database', () => {
    const lignes = Array.from({ length: 200 }, () => ({ compte: '60700000', libelle: 'x'.repeat(100), debit: 1, credit: 0 }));
    const gros = Array.from({ length: 40 }, (_, i) => e(`g${i}`, { lignes }));
    expect(tailleEcriture(gros[0])).toBeGreaterThan(25_000);
    const l = livres();
    l.importer({ record: record('i'), ecritures: gros }, [x2026]);
    expect(() => l.verifierTaille()).toThrow(/03\/2026/);
  });
});

describe('réimputation', () => {
  const demande = (lignes: DemandeReimputation['lignes'], valider = false): DemandeReimputation => ({
    lignes,
    vers: '61300000',
    od: { id: `od${lignes[0].ecritureId}`, journal: 'OD', date: '2026-04-01', libelle: 'Réimputation', valider },
    par: 'u',
    le: 'now',
  });
  const ligne = (ecritureId: string) => ({ ecritureId, index: 0, compte: '60700000', debit: 100_000, credit: 0 });

  it('changes the account of a draft directly', () => {
    const l = livres();
    l.enregistrer(e('a'), x2026);
    const r = l.reimputer(demande([ligne('a')]), x2026);
    expect(r.od).toBeNull();
    expect(r.modifiees[0].lignes.map((x) => x.compte)).toEqual(['61300000', '40100001']);
  });

  it('keeps a validated entry locked and creates one balanced correcting entry', () => {
    const l = livres();
    for (const id of ['a', 'b']) l.enregistrer(e(id), x2026, { valider: { par: 'v', le: 'now' } });
    const { od } = l.reimputer(demande([ligne('a'), ligne('b')]), x2026);
    expect(toutes(l).find((x) => x.id === 'a')!.lignes[0].compte).toBe('60700000');
    expect(od).toMatchObject({ journal: 'OD', ordre: 1, statut: 'brouillard', corrige: ['a#0', 'b#0'] });
    expect(od!.lignes.slice(0, 2).map((x) => [x.compte, x.debit, x.credit])).toEqual([
      ['60700000', 0, 100_000],
      ['61300000', 100_000, 0],
    ]);
    const net = (compte: string) => toutes(l).flatMap((x) => x.lignes).filter((x) => x.compte === compte).reduce((s, x) => s + x.debit - x.credit, 0);
    expect(net('60700000')).toBe(0);
    expect(net('61300000')).toBe(200_000);
  });

  it('refuses to move a line twice, until the correcting draft is deleted', () => {
    const l = livres();
    l.enregistrer(e('a'), x2026, { valider: { par: 'v', le: 'now' } });
    const { od } = l.reimputer(demande([ligne('a')]), x2026);
    expect(() => l.reimputer(demande([ligne('a')]), x2026)).toThrow(/changé entre-temps/);
    l.supprimer(od!.id, '2026-04', x2026);
    expect(l.reimputer(demande([ligne('a')], true), x2026).od!.statut).toBe('validee');
  });

  it('changes nothing when a line is no longer the one shown', () => {
    const l = livres();
    l.enregistrer(e('a'), x2026);
    l.enregistrer(e('b'), x2026);
    expect(() => l.reimputer(demande([ligne('a'), { ...ligne('b'), debit: 5 }]), x2026)).toThrow(/Rien n’a été déplacé/);
    expect(toutes(l).every((x) => x.lignes[0].compte === '60700000')).toBe(true);
  });
});
