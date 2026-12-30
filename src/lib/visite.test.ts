import { describe, expect, it } from 'vitest';
import { ecrireVisite, lireVisite } from './visite';

describe('visite', () => {
  it('is remembered until it is left, even without browser storage', () => {
    expect(lireVisite('admin')).toBeNull();
    ecrireVisite('admin', 'c1');
    expect(lireVisite('admin')).toBe('c1');
    ecrireVisite('admin', null);
    expect(lireVisite('admin')).toBeNull();
  });

  it('is not inherited by another account in the same tab', () => {
    ecrireVisite('admin', 'c1');
    expect(lireVisite('autre')).toBeNull();
    expect(lireVisite('adm')).toBeNull();
    ecrireVisite('admin', null);
  });
});
