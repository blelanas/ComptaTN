/**
 * Minimal PDF writer: A4 pages of text, lines and filled rectangles, in the
 * standard Helvetica font (nothing to embed). No dependency.
 * Coordinates are in points from the top left corner.
 */

export const A4 = { largeur: 595, hauteur: 842 };

/** Characters of the Windows-1252 page that are not at their Unicode position. */
const CP1252: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94,
  '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f, '−': 0x96,
};

const nettoyer = (s: string) => s.normalize('NFC').replace(/[\u00a0\u202f\u2009]/g, ' ');

function octet(c: string): number | null {
  const code = c.codePointAt(0)!;
  if ((code >= 0x20 && code < 0x7f) || (code > 0xa0 && code <= 0xff)) return code;
  return CP1252[c] ?? null;
}

/** False when the standard font cannot write this text (Arabic, for example). */
export const pdfPeutEcrire = (texte: string) => [...nettoyer(texte)].every((c) => octet(c) !== null);

const encoder = (texte: string) =>
  [...nettoyer(texte)]
    .map((c) => {
      const o = octet(c) ?? 0x3f;
      if (o === 0x28 || o === 0x29 || o === 0x5c) return `\\${String.fromCharCode(o)}`;
      return o < 0x7f ? String.fromCharCode(o) : `\\${o.toString(8).padStart(3, '0')}`;
    })
    .join('');

// Helvetica widths (thousandths of the size) for ASCII 32–126, regular then bold.
const NORMAL = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584]; // prettier-ignore
const GRAS = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584]; // prettier-ignore

/** Width of a text in points. Accented letters are as wide as the plain ones. */
export function largeurTexte(texte: string, taille: number, gras = false): number {
  const table = gras ? GRAS : NORMAL;
  let w = 0;
  for (const c of nettoyer(texte)) {
    const base = c.normalize('NFD').codePointAt(0)!;
    w += base >= 32 && base <= 126 ? table[base - 32] : c === '’' || c === '‘' ? (gras ? 278 : 222) : c === '—' || c === 'Œ' ? 1000 : c === 'œ' ? 944 : 556;
  }
  return (w * taille) / 1000;
}

export type Couleur = [r: number, g: number, b: number];

interface OptionsTexte {
  taille?: number;
  gras?: boolean;
  couleur?: Couleur;
  /** x is the right edge of the text. */
  droite?: boolean;
}

const nb = (n: number) => String(Math.round(n * 100) / 100);
const rgb = (c: Couleur) => c.map((x) => nb(x / 255)).join(' ');

export class Pdf {
  private pages: string[][] = [];

  constructor(private readonly titre: string) {}

  get nombrePages() {
    return this.pages.length;
  }

  page() {
    this.pages.push([]);
  }

  /** Writes on the last page, or on page `sur` (0-based). */
  texte(x: number, y: number, texte: string, { taille = 9, gras = false, couleur = [27, 27, 47], droite = false }: OptionsTexte = {}, sur = this.pages.length - 1) {
    const gauche = droite ? x - largeurTexte(texte, taille, gras) : x;
    this.pages[sur].push(`BT ${rgb(couleur)} rg /${gras ? 'F2' : 'F1'} ${nb(taille)} Tf ${nb(gauche)} ${nb(A4.hauteur - y)} Td (${encoder(texte)}) Tj ET`);
  }

  trait(x1: number, y: number, x2: number, couleur: Couleur = [216, 214, 230], epaisseur = 0.5) {
    this.pages[this.pages.length - 1].push(`${rgb(couleur)} RG ${nb(epaisseur)} w ${nb(x1)} ${nb(A4.hauteur - y)} m ${nb(x2)} ${nb(A4.hauteur - y)} l S`);
  }

  rectangle(x: number, y: number, largeur: number, hauteur: number, couleur: Couleur) {
    this.pages[this.pages.length - 1].push(`${rgb(couleur)} rg ${nb(x)} ${nb(A4.hauteur - y - hauteur)} ${nb(largeur)} ${nb(hauteur)} re f`);
  }

  /** The whole file. Everything in it is ASCII, so one character = one byte. */
  octets(): Uint8Array {
    const n = this.pages.length;
    const objets = [
      '<< /Type /Catalog /Pages 2 0 R /Lang (fr) >>',
      `<< /Type /Pages /Count ${n} /Kids [${this.pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      `<< /Title (${encoder(this.titre)}) /Producer (Raqib) >>`,
    ];
    this.pages.forEach((contenu, i) => {
      const flux = contenu.join('\n');
      objets.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.largeur} ${A4.hauteur}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`,
        `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`,
      );
    });
    let out = '%PDF-1.4\n';
    const positions = objets.map((o, i) => {
      const p = out.length;
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
      return p;
    });
    const xref = out.length;
    out += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${positions.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new TextEncoder().encode(out);
  }
}
