import type { Millimes } from './money';

/** Quotes a cell when it contains a separator, a quote or a line break. */
export function csvCell(value: string): string {
  return /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** 1191000 → « 1191,000 » (empty when zero). */
export function csvMontant(value: Millimes): string {
  return value === 0 ? '' : (value / 1000).toFixed(3).replace('.', ',');
}

/** Semicolon-separated rows + UTF-8 BOM: opens directly in French Excel. */
export function toCsv(rows: string[][]): string {
  return '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n');
}

/** Saves a text file through the browser. */
export function download(name: string, content: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
