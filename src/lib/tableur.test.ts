import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dateDeSerie, estFormatDate, lireCsv, lireTableur } from './tableur';
import { classeur } from './xlsx';

const octets = (s: string) => new TextEncoder().encode(s);
/** Files saved by Microsoft Excel itself. */
const fichier = (nom: string) => new Uint8Array(readFileSync(`src/lib/essais/${nom}`));

describe('Excel', () => {
  it('reads a file saved by Excel: sheets, text, numbers, formulas and empty rows', async () => {
    const [balance, autres] = await lireTableur('excel.xlsx', fichier('excel.xlsx'));
    expect(balance.nom).toBe('Balance 2025');
    expect(balance.lignes[0]).toEqual(['Societe Exemple']);
    expect(balance.lignes[1]).toEqual([]);
    expect(balance.lignes[2]).toEqual(['Compte', 'Intitule', 'Debit', 'Credit', 'Solde debiteur', 'Solde crediteur']);
    expect(balance.lignes[4]).toEqual(['401', 'Fournisseurs', 5000, 15000, 0, 10000]);
    expect(balance.lignes[9]).toEqual(['TOTAL', '', '', '', 110000.125, 110000.125]);
    expect(autres.nom).toBe('Dates & co');
    expect(autres.lignes[0]).toEqual(['2026-03-15', '2026-03-15', 1191.5, 'Ste L\'Olivier & Fils <Sfax>']);
    expect(autres.lignes[2]).toEqual(['', 0.19]);
  });

  it('reads the dates of a file made on an old Mac (1904)', async () => {
    const [, autres] = await lireTableur('excel1904.xlsx', fichier('excel1904.xlsx'));
    expect(autres.lignes[0][0]).toBe('2026-03-15');
  });

  it('reads the files Raqib writes', async () => {
    const f = classeur([{ nom: 'Modèle', largeurs: [10], lignes: [{ style: 'entete', cellules: ['Compte', 'Débit'] }, { cellules: ['60700000', { millimes: 1_191_500 }] }] }]);
    expect(await lireTableur('x.xlsx', f)).toEqual([{ nom: 'Modèle', lignes: [['Compte', 'Débit'], ['60700000', 1191.5]] }]);
  });

  it('knows which formats are dates', () => {
    for (const f of ['dd/mm/yyyy', '[$-40C]d mmmm yyyy;@', 'yyyy-mm-dd hh:mm']) expect(estFormatDate(f)).toBe(true);
    for (const f of ['#,##0.000 "DT"', '0.00\\ \\d', '[Red]0', 'hh:mm:ss', 'General']) expect(estFormatDate(f)).toBe(false);
    expect(dateDeSerie(46096)).toBe('2026-03-15');
  });

  it('explains the files it cannot read', async () => {
    await expect(lireTableur('a.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]))).rejects.toThrow(/Ancien format Excel/);
    await expect(lireTableur('a.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).rejects.toThrow(/abîmé/);
    await expect(lireTableur('a.xls', octets('<html><table></table></html>'))).rejects.toThrow(/n’en est pas un/);
    await expect(lireTableur('a.csv', new Uint8Array())).rejects.toThrow(/vide/);
    await expect(lireTableur('a.csv', octets(';;\n;;'))).rejects.toThrow(/aucune donnée/);
  });
});

describe('CSV', () => {
  it('finds the separator, keeps quoted text and line breaks', () => {
    expect(lireCsv('\ufeffCompte;Débit\r\n607;1 191,500\r\n')).toEqual([['Compte', 'Débit'], ['607', '1 191,500']]);
    expect(lireCsv('a,b\n"x, ""y""",2')).toEqual([['a', 'b'], ['x, "y"', '2']]);
    expect(lireCsv('a\tb\n1,5\t2')).toEqual([['a', 'b'], ['1,5', '2']]);
    expect(lireCsv('sep=|\na|b')).toEqual([['a', 'b']]);
    expect(lireCsv('a;"deux\nlignes";c')).toEqual([['a', 'deux\nlignes', 'c']]);
  });

  it('refuses a quote that is never closed instead of swallowing the rows after it', () => {
    expect(() => lireCsv('a;b\n"x;1\ny;2\n')).toThrow(/ouvert à la ligne 2 /);
  });

  it('reads accents from UTF-8, UTF-16 and old Excel files', async () => {
    const attendu = [{ nom: 'Fichier', lignes: [['Libellé', 'Crédit']] }];
    expect(await lireTableur('a.csv', octets('Libellé;Crédit'))).toEqual(attendu);
    expect(await lireTableur('a.csv', Uint8Array.from([...'Libellé;Crédit'].map((c) => c.charCodeAt(0))))).toEqual(attendu);
    const utf16 = [0xff, 0xfe, ...[...'Libellé;Crédit'].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])];
    expect(await lireTableur('a.txt', Uint8Array.from(utf16))).toEqual(attendu);
  });
});
