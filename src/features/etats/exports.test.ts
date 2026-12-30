import { describe, expect, it } from 'vitest';
import { largeurTexte, pdfPeutEcrire } from '@/lib/pdf';
import { colonne, crc32 } from '@/lib/xlsx';
import { etatsDepuisSoldes } from './calculs';
import { couper, etatsToPdf, etatsToXlsx, type Dossier } from './exports';

const etats = etatsDepuisSoldes(new Map([['53200000', 1_500_500], ['10130000', -1_000_000], ['70600000', -600_500], ['62700000', 100_000]]));
const colonne2026 = { date: '2026-12-31', etats };
const dossier: Dossier = {
  raisonSociale: 'Société « Été & Fils » (Sfax)',
  matriculeFiscal: '1234567A/M/000',
  annee: 2026,
  periode: 'Exercice 2026, arrêté au 31/12/2026',
  provisoire: '',
  bilan: [colonne2026, { date: '2026-01-01', etats }],
  resultat: [colonne2026],
  libelle: (c) => `Compte ${c}`,
  editeLe: '28/12/2026',
};
const texte = (b: Uint8Array) => new TextDecoder('utf-8').decode(b);

describe('Excel', () => {
  it('writes real numbers in dinars and escapes the text', () => {
    const x = texte(etatsToXlsx(dossier));
    expect(x.startsWith('PK')).toBe(true);
    expect(x).toContain('Société « Été &amp; Fils » (Sfax)');
    expect(x).toContain('<v>1500.5</v>');
    expect(x).toContain('Compte 53200000');
    expect(x).toContain('name="État de résultat"');
  });

  it('names columns and computes checksums like everybody else', () => {
    expect([0, 25, 26, 701, 702].map(colonne)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('PDF', () => {
  it('has one page for the assets, one for the liabilities, one for the result', () => {
    const p = texte(etatsToPdf(dossier));
    expect(p.startsWith('%PDF-1.4')).toBe(true);
    expect(p).toContain('/Count 3');
    expect(p).toContain('(1 500,500)');
    // Parentheses are escaped, accents written in octal.
    expect(p).toContain('\\(Sfax\\)');
    expect(p).toContain('Soci\\351t\\351');
  });

  it('points at every object of the file', () => {
    const p = texte(etatsToPdf(dossier));
    const table = p.slice(p.lastIndexOf('xref\n0 ')).split('\n').filter((l) => / 00000 n /.test(l));
    table.forEach((l, i) => expect(p.slice(Number(l.slice(0, 10)))).toMatch(new RegExp(`^${i + 1} 0 obj`)));
    expect(table).toHaveLength(5 + 3 * 2);
  });

  it('knows what the standard font can write', () => {
    expect(pdfPeutEcrire('Société d’Études — œuvre n° 1')).toBe(true);
    expect(pdfPeutEcrire('شركة')).toBe(false);
  });

  it('cuts a name that is too long', () => {
    const court = couper('Société '.repeat(30), 200, 15, true);
    expect(court.endsWith('…')).toBe(true);
    expect(largeurTexte(court, 15, true)).toBeLessThanOrEqual(200);
    expect(couper('SARL', 200, 15)).toBe('SARL');
  });
});
