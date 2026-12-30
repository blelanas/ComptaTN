import { describe, expect, it, vi } from 'vitest';
import type { Repository } from './repository';
import { createLocalRepository } from './repository.local';
import { ecrireVisite, enLectureSeule, LectureSeuleError, lireVisite } from './visite';

/** What a super admin visiting a company may still call: reads, and actions that are their own. */
const PERMIS = [
  'listCompanies', 'createCompany', 'loadPlan', 'loadJournaux', 'loadTiers', 'loadNotes', 'loadEcritures', 'loadCompany',
  'isSuperAdmin', 'listAllCompanies', 'listMyInvitations', 'acceptInvitation', 'declineInvitation',
];

describe('enLectureSeule', () => {
  // Built from the real repository: a new method must be sorted here or be refused.
  const names = Object.entries(createLocalRepository()).filter(([, v]) => typeof v === 'function').map(([k]) => k);
  const spies = Object.fromEntries(names.map((n) => [n, vi.fn(async () => null)]));
  const lecture = enLectureSeule(spies as unknown as Repository) as unknown as Record<string, () => Promise<unknown>>;

  it.each(names.filter((n) => !PERMIS.includes(n)))('refuses %s without calling the server', async (name) => {
    await expect(lecture[name]()).rejects.toThrow(LectureSeuleError);
    expect(spies[name]).not.toHaveBeenCalled();
  });

  it.each(PERMIS)('keeps %s', async (name) => {
    await lecture[name]();
    expect(spies[name]).toHaveBeenCalledOnce();
  });
});

describe('visite', () => {
  it('is remembered until it is left, even without browser storage', () => {
    expect(lireVisite()).toBeNull();
    ecrireVisite('c1');
    expect(lireVisite()).toBe('c1');
    ecrireVisite(null);
    expect(lireVisite()).toBeNull();
  });
});
