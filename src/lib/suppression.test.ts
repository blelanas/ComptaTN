import { describe, expect, it } from 'vitest';
import type { Ecriture } from '@/features/saisie/ecritures';
import { exerciceCalendaire } from '@/features/societes/model';
import { emptyTiers } from '@/features/tiers/model';
import { sameName } from '@/features/societes/DangerConfirm';
import { createLocalRepository } from './repository.local';
import { BATCH_MAX, chunk, dataDocNames, FIXED_DATA_DOCS } from './suppression';

describe('chunk', () => {
  it('splits into batches of at most 500', () => {
    const parts = chunk(Array.from({ length: 1201 }, (_, i) => i));
    expect(parts.map((p) => p.length)).toEqual([BATCH_MAX, BATCH_MAX, 201]);
    expect(parts.flat()).toHaveLength(1201);
  });

  it('rejects a size that is not a positive integer', () => {
    expect(() => chunk([1], 0)).toThrow();
    expect(() => chunk([1], 1.5)).toThrow();
  });

  it('returns no batch for an empty list', () => {
    expect(chunk([])).toEqual([]);
  });
});

describe('dataDocNames', () => {
  it('covers the fixed documents and every month around the exercices', () => {
    const names = dataDocNames({ exercices: [exerciceCalendaire(2025), exerciceCalendaire(2026)] });
    for (const f of FIXED_DATA_DOCS) expect(names).toContain(f);
    expect(names).toContain('ecritures-2024-01');
    expect(names).toContain('ecritures-2026-12');
    expect(names).toContain('ecritures-2027-12');
    expect(names).not.toContain('ecritures-2023-12');
    expect(names).toHaveLength(FIXED_DATA_DOCS.length + 4 * 12 * 2);
  });

  it('adds the recorded months, even outside the exercices', () => {
    const names = dataDocNames({ exercices: [exerciceCalendaire(2026)] }, ['2019-05', '2026-03', 'bad']);
    expect(names).toContain('ecritures-2019-05');
    // The closing balance kept with an opening entry of that month.
    expect(names).toContain('precedente-2019-05');
    expect(names.filter((n) => n === 'ecritures-2026-03')).toHaveLength(1);
    expect(names.some((n) => n.includes('bad'))).toBe(false);
  });

  it('uses the current year when there is no exercice', () => {
    const names = dataDocNames({ exercices: [] }, [], 2030);
    expect(names).toContain('ecritures-2029-01');
    expect(names).toContain('ecritures-2031-12');
  });
});

describe('sameName', () => {
  it('requires the exact name, spaces around it aside', () => {
    expect(sameName('  Société Atlas ', 'Société Atlas')).toBe(true);
    expect(sameName('Societe Atlas', 'Société Atlas')).toBe(false);
    expect(sameName('société atlas', 'Société Atlas')).toBe(false);
    expect(sameName('Atlas', 'Atlas SARL')).toBe(false);
    expect(sameName('', '')).toBe(false);
  });
});

const ecriture = (id: string, date: string): Ecriture => ({
  id,
  journal: 'ACH',
  date,
  ordre: 1,
  piece: '',
  libelle: 'Test',
  lignes: [
    { compte: '60100000', libelle: '', debit: 1000, credit: 0 },
    { compte: '40100000', libelle: '', debit: 0, credit: 1000 },
  ],
  statut: 'brouillard',
  numero: '',
  creePar: 'demo',
  creeLe: '2026-01-01T00:00:00Z',
  validePar: '',
  valideLe: '',
});

describe('local repository: reset and delete', () => {
  it('erases one company and leaves the others untouched', async () => {
    const repo = createLocalRepository();
    const ex = exerciceCalendaire(2026);
    const a = await repo.createCompany({ raisonSociale: 'Alpha', matriculeFiscal: '', activite: '', adresse: '', ville: '' }, ex);
    const b = await repo.createCompany({ raisonSociale: 'Beta', matriculeFiscal: '', activite: '', adresse: '', ville: '' }, ex);
    for (const c of [a, b]) {
      await repo.savePlan(c.id, [{ numero: '60100001', libelle: 'Achats spéciaux', actif: true, origine: 'perso' }]);
      await repo.saveJournaux(c.id, [{ code: 'XX', libelle: 'Spécial', type: 'od', contrepartie: '', actif: true }]);
      await repo.saveTiers(c.id, [{ ...emptyTiers('fournisseur'), id: 't1', nom: 'Fournisseur', compte: '40100001', actif: true }]);
      await repo.saveEcriture(c.id, ex, ecriture(`${c.id}-1`, '2026-02-10'));
      await repo.saveEcriture(c.id, ex, ecriture(`${c.id}-2`, '2026-03-10'));
    }

    let all = await repo.listAllCompanies();
    expect(all.find((c) => c.id === a.id)?.ecritures).toBe(2);

    await repo.resetCompanyData(a);
    expect(await repo.loadJournaux(a.id)).toBeNull();
    expect(await repo.loadPlan(a.id)).toBeNull();
    expect(await repo.loadTiers(a.id)).toEqual([]);
    expect(await repo.loadPlan(b.id)).not.toBeNull();
    expect(await repo.loadEcritures(a.id, ['2026-02', '2026-03'])).toEqual([]);
    expect((await repo.listCompanies()).some((c) => c.id === a.id)).toBe(true);
    // Beta keeps its data.
    expect(await repo.loadEcritures(b.id, ['2026-02', '2026-03'])).toHaveLength(2);

    await repo.deleteCompany(b);
    expect((await repo.listCompanies()).some((c) => c.id === b.id)).toBe(false);
    expect(await repo.loadEcritures(b.id, ['2026-02', '2026-03'])).toEqual([]);
    expect(await repo.loadJournaux(b.id)).toBeNull();

    all = await repo.listAllCompanies();
    expect(all.find((c) => c.id === a.id)?.ecritures).toBe(0);
  });

  it('keeps an empty list once every company is deleted', async () => {
    const repo = createLocalRepository();
    for (const c of await repo.listCompanies()) await repo.deleteCompany(c);
    expect(await repo.listCompanies()).toEqual([]);
  });
});
