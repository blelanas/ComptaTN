import { describe, expect, it } from 'vitest';
import { calculer, formatResultat } from './calcul';

describe('calculer', () => {
  it('respects priorities and parentheses', () => {
    expect(calculer('2 + 3 × 4')).toBe(14);
    expect(calculer('(2 + 3) × 4')).toBe(20);
    expect(calculer('10 − 4 − 3')).toBe(3);
    expect(calculer('-5 + 8')).toBe(3);
  });

  it('accepts the French decimal comma and spaces in amounts', () => {
    expect(calculer('1 000,500 + 0,5')).toBe(1001);
    expect(calculer('1.191,5')).toBe(1191.5);
    expect(calculer('1.234.567,5 + 0.5')).toBe(1234568);
  });

  it('applies a percentage to what is on its left', () => {
    expect(calculer('1000 + 19 %')).toBe(1190);
    expect(calculer('200 - 10%')).toBe(180);
    expect(calculer('1000 + (19 %)')).toBe(1190);
    expect(calculer('1000 × 19 %')).toBe(190);
  });

  it('refuses what cannot be computed', () => {
    for (const bad of ['', '2 +', '(2 + 3', '2 3)', '5 / 0', 'abc', '1.2.3', '2 (3)', '9'.repeat(22), '999999999999,9999']) expect(calculer(bad)).toBeNull();
  });
});

describe('formatResultat', () => {
  it('shows three decimals and groups thousands', () => {
    expect(formatResultat(1191)).toBe('1 191,000');
    expect(formatResultat(-1234567.8915)).toBe('-1 234 567,892');
    expect(formatResultat(0.1 + 0.2)).toBe('0,300');
    expect(formatResultat(-0.0001)).toBe('0,000');
  });
});
