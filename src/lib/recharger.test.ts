import { describe, expect, it, vi } from 'vitest';
import { rechargerUneFois } from './recharger';

function memoire() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('rechargerUneFois', () => {
  it('reloads once, then only after a while', () => {
    const m = memoire();
    const store = () => m;
    const recharger = vi.fn();
    const t = 1_800_000_000_000;
    expect(rechargerUneFois(store, recharger, t)).toBe(true);
    expect(rechargerUneFois(store, recharger, t + 5_000)).toBe(false);
    expect(recharger).toHaveBeenCalledTimes(1);
    expect(rechargerUneFois(store, recharger, t + 3_600_000)).toBe(true);
    expect(recharger).toHaveBeenCalledTimes(2);
  });

  it('does not reload when the storage is blocked', () => {
    const recharger = vi.fn();
    const bloque = () => {
      throw new Error('blocked');
    };
    expect(rechargerUneFois(() => ({ getItem: bloque, setItem: bloque }), recharger)).toBe(false);
    expect(rechargerUneFois(bloque, recharger)).toBe(false);
    expect(recharger).not.toHaveBeenCalled();
  });
});
