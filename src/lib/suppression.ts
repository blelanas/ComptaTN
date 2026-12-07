import type { Company } from '@/features/societes/model';

/** Firestore accepts at most 500 writes in one batch. */
export const BATCH_MAX = 500;

export function chunk<T>(list: T[], size = BATCH_MAX): T[][] {
  if (size < 1) throw new Error('size must be positive');
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Documents of `companies/{id}/data` that do not depend on the date. */
export const FIXED_DATA_DOCS = ['plan', 'journaux', 'tiers', 'compteurs'] as const;

/**
 * Every data document a company may hold, without reading the collection
 * (the super admin may delete company data but never read it): the fixed
 * documents and one `ecritures-YYYY-MM` per month, from the year before the
 * first exercice to the year after the last one.
 */
export function dataDocNames(company: Pick<Company, 'exercices'>, thisYear = new Date().getFullYear()): string[] {
  const years = company.exercices.flatMap((e) => [Number(e.debut.slice(0, 4)), Number(e.fin.slice(0, 4))]).filter(Number.isFinite);
  const from = (years.length ? Math.min(...years) : thisYear) - 1;
  const to = (years.length ? Math.max(...years) : thisYear) + 1;
  const names: string[] = [...FIXED_DATA_DOCS];
  for (let y = from; y <= to; y++) {
    for (let m = 1; m <= 12; m++) names.push(`ecritures-${y}-${String(m).padStart(2, '0')}`);
  }
  return names;
}
