/**
 * Minimal Excel (.xlsx) writer: a few sheets of text and amounts, with bold
 * rows and column widths. No dependency. An .xlsx is a zip of XML files, stored
 * here without compression.
 */

export type StyleCellule = 'normal' | 'gras' | 'titre' | 'entete';
/** Text, or an amount in millimes written as a real number in dinars. */
export type Cellule = string | { millimes: number } | null;

export interface Feuille {
  nom: string;
  /** Column widths, in characters. */
  largeurs: number[];
  lignes: { style?: StyleCellule; cellules: Cellule[] }[];
}

// Control characters are not allowed in XML 1.0.
// eslint-disable-next-line no-control-regex
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 0 → A, 26 → AA. */
export function colonne(i: number): string {
  return (i >= 26 ? colonne(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
}

/** Excel refuses these characters in a sheet name, and more than 31 characters. */
const nomFeuille = (s: string) => s.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);

// Order of <cellXfs> below: text style, then the same style for amounts.
const STYLES: Record<StyleCellule, [texte: number, montant: number]> = { normal: [0, 1], gras: [2, 3], titre: [4, 4], entete: [5, 5] };

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.000;\\-#,##0.000;0.000"/></numFmts><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF3A2C9B"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf/><xf numFmtId="164" applyNumberFormat="1"/><xf fontId="1" applyFont="1"/><xf numFmtId="164" fontId="1" applyNumberFormat="1" applyFont="1"/><xf fontId="2" applyFont="1"/><xf fontId="3" fillId="2" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`;

function feuilleXml(f: Feuille): string {
  const cols = f.largeurs.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rows = f.lignes
    .map((l, r) => {
      const [texte, montant] = STYLES[l.style ?? 'normal'];
      const cells = l.cellules
        .map((c, i) => {
          const ref = `${colonne(i)}${r + 1}`;
          if (c === null) return l.style === 'entete' ? `<c r="${ref}" s="${texte}"/>` : '';
          if (typeof c === 'string') return `<c r="${ref}" s="${texte}" t="inlineStr"><is><t xml:space="preserve">${xml(c)}</t></is></c>`;
          return `<c r="${ref}" s="${montant}"><v>${c.millimes / 1000}</v></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols>${cols}</cols><sheetData>${rows}</sheetData><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

export function classeur(feuilles: Feuille[]): Uint8Array {
  const n = feuilles.map((_, i) => i + 1);
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const P = 'http://schemas.openxmlformats.org/package/2006';
  const M = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  return zip([
    [
      '[Content_Types].xml',
      `${head}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${M}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${M}.styles+xml"/>${n.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${M}.worksheet+xml"/>`).join('')}</Types>`,
    ],
    ['_rels/.rels', `${head}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    [
      'xl/workbook.xml',
      `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${feuilles.map((f, i) => `<sheet name="${xml(nomFeuille(f.nom))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `${head}<Relationships xmlns="${P}/relationships">${n.map((i) => `<Relationship Id="rId${i}" Type="${R}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId${n.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', STYLES_XML],
    ...feuilles.map((f, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, feuilleXml(f)]),
  ]);
}

// ───────────────────────────── Zip (stored) ─────────────────────────────

const CRC = Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: [name: string, content: string][]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  /** Little-endian fields: [value, size in bytes]. */
  const bytes = (fields: [number, 2 | 4][]) => {
    const out = new Uint8Array(fields.reduce((s, [, size]) => s + size, 0));
    const view = new DataView(out.buffer);
    let p = 0;
    for (const [value, size] of fields) {
      if (size === 2) view.setUint16(p, value, true);
      else view.setUint32(p, value, true);
      p += size;
    }
    return out;
  };
  for (const [name, content] of files) {
    const nom = enc.encode(name);
    const data = enc.encode(content);
    // Version, flags, method (0 = stored), time, date (1 January 1980), CRC, sizes, name length, extra length.
    const commun: [number, 2 | 4][] = [[20, 2], [0, 2], [0, 2], [0, 2], [0x21, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [nom.length, 2], [0, 2]];
    const local = bytes([[0x04034b50, 4], ...commun]);
    parts.push(local, nom, data);
    central.push(bytes([[0x02014b50, 4], [20, 2], ...commun, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), nom);
    offset += local.length + nom.length + data.length;
  }
  const taille = central.reduce((s, p) => s + p.length, 0);
  const fin = bytes([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [taille, 4], [offset, 4], [0, 2]]);
  return joindre([...parts, ...central, fin]);
}

function joindre(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let p = 0;
  for (const part of parts) {
    out.set(part, p);
    p += part.length;
  }
  return out;
}
