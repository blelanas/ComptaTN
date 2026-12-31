/**
 * Reads an Excel (.xlsx) or CSV file in the browser. No dependency: an .xlsx is
 * a zip of XML files, unzipped with the browser's own DecompressionStream.
 * Nothing is sent anywhere. Covered by tableur.test.ts.
 */

/** Text, a number, or a date written YYYY-MM-DD. Empty cells are ''. */
export type CelluleLue = string | number;

export interface FeuilleLue {
  nom: string;
  lignes: CelluleLue[][];
}

export const FICHIER_OCTETS_MAX = 15_000_000;
/** Unzipped: a small file could otherwise fill the memory. */
const CONTENU_OCTETS_MAX = 250_000_000;
const LIGNES_LUES_MAX = 100_000;
const COLONNES_LUES_MAX = 200;

/** Message meant for the user. */
export class FichierIllisibleError extends Error {}

const ILLISIBLE = 'Ce fichier est abîmé ou n’est pas un vrai fichier Excel. Ouvrez-le dans Excel, puis enregistrez-le à nouveau.';

export async function lireTableur(nom: string, octets: Uint8Array): Promise<FeuilleLue[]> {
  if (octets.length === 0) throw new FichierIllisibleError('Ce fichier est vide.');
  if (octets.length > FICHIER_OCTETS_MAX) throw new FichierIllisibleError('Ce fichier dépasse 15 Mo. Découpez-le, par exemple une année par fichier.');
  const debute = (...bytes: number[]) => bytes.every((b, i) => octets[i] === b);
  if (debute(0xd0, 0xcf, 0x11, 0xe0)) {
    throw new FichierIllisibleError(
      'Ancien format Excel (.xls) ou fichier protégé par un mot de passe. Dans Excel : Fichier, Enregistrer sous, « Classeur Excel (.xlsx) », sans mot de passe.',
    );
  }
  let feuilles: FeuilleLue[];
  if (debute(0x50, 0x4b)) feuilles = await lireXlsx(octets);
  else if (/\.xlsx?$/i.test(nom)) {
    // Many programs export a web page or a text file under an Excel name.
    const texte = decoder(octets);
    if (/<html|<table|<\?xml/i.test(texte.slice(0, 2000))) {
      throw new FichierIllisibleError('Ce fichier porte un nom Excel mais n’en est pas un. Ouvrez-le dans Excel, puis enregistrez-le en « Classeur Excel (.xlsx) ».');
    }
    feuilles = [{ nom: 'Fichier', lignes: lireCsv(texte) }];
  } else feuilles = [{ nom: 'Fichier', lignes: lireCsv(decoder(octets)) }];

  const remplies = feuilles.filter((f) => f.lignes.some((l) => l.some((c) => c !== '')));
  if (remplies.length === 0) throw new FichierIllisibleError('Ce fichier ne contient aucune donnée.');
  return remplies;
}

// ───────────────────────────── CSV ─────────────────────────────

/** UTF-8, UTF-16, or the old Windows encoding of French Excel. */
function decoder(octets: Uint8Array): string {
  if (octets[0] === 0xff && octets[1] === 0xfe) return new TextDecoder('utf-16le').decode(octets);
  if (octets[0] === 0xfe && octets[1] === 0xff) return new TextDecoder('utf-16be').decode(octets);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(octets);
  } catch {
    return new TextDecoder('windows-1252').decode(octets);
  }
}

/** The separator that splits the first lines most often, outside quotes. */
function separateur(texte: string): string {
  const debut = texte.slice(0, 20_000).replace(/"[^"]*"/g, '').split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  let meilleur = ';';
  let max = 0;
  for (const s of [';', '\t', ',', '|']) {
    // A comma is also a decimal sign: it only wins when nothing else splits the lines.
    const lignes = debut.filter((l) => l.includes(s)).length;
    if (lignes > max) [meilleur, max] = [s, lignes];
  }
  return meilleur;
}

export function lireCsv(source: string): string[][] {
  let texte = source.replace(/^\ufeff/, '');
  const impose = /^sep=(.)\r?\n/i.exec(texte);
  if (impose) texte = texte.slice(impose[0].length);
  const sep = impose?.[1] ?? separateur(texte);
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let cellule = '';
  let guillemets = false;
  let ouvertA = 0;
  const finCellule = () => {
    ligne.push(cellule.trim());
    cellule = '';
  };
  const finLigne = () => {
    finCellule();
    lignes.push(ligne);
    ligne = [];
    if (lignes.length > LIGNES_LUES_MAX) throw new FichierIllisibleError(`Ce fichier dépasse ${LIGNES_LUES_MAX.toLocaleString('fr-FR')} lignes. Découpez-le.`);
  };
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c !== '"') cellule += c;
      else if (texte[i + 1] === '"') {
        cellule += '"';
        i++;
      } else guillemets = false;
    } else if (c === '"' && cellule.trim() === '') {
      cellule = '';
      guillemets = true;
      ouvertA = lignes.length + 1;
    } else if (c === sep) finCellule();
    else if (c === '\n') finLigne();
    else if (c !== '\r') cellule += c;
  }
  if (guillemets) throw new FichierIllisibleError(`Un guillemet ouvert à la ligne ${ouvertA} n’est jamais refermé : la suite du fichier serait perdue. Corrigez-le puis réessayez.`);
  if (cellule !== '' || ligne.length > 0) finLigne();
  return lignes;
}

// ───────────────────────────── Zip ─────────────────────────────

interface EntreeZip {
  methode: number;
  debut: number;
  taille: number;
  tailleReelle: number;
}

function annuaire(octets: Uint8Array): Map<string, EntreeZip> {
  const vue = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  let fin = -1;
  for (let i = octets.length - 22; i >= Math.max(0, octets.length - 65_557); i--) {
    if (vue.getUint32(i, true) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) throw new FichierIllisibleError(ILLISIBLE);
  const out = new Map<string, EntreeZip>();
  let p = vue.getUint32(fin + 16, true);
  for (let n = vue.getUint16(fin + 10, true); n > 0; n--) {
    if (vue.getUint32(p, true) !== 0x02014b50) throw new FichierIllisibleError(ILLISIBLE);
    const nom = new TextDecoder().decode(octets.subarray(p + 46, p + 46 + vue.getUint16(p + 28, true)));
    const local = vue.getUint32(p + 42, true);
    out.set(nom.replace(/\\/g, '/').replace(/^\//, '').toLowerCase(), {
      methode: vue.getUint16(p + 10, true),
      taille: vue.getUint32(p + 20, true),
      tailleReelle: vue.getUint32(p + 24, true),
      debut: local + 30 + vue.getUint16(local + 26, true) + vue.getUint16(local + 28, true),
    });
    p += 46 + vue.getUint16(p + 28, true) + vue.getUint16(p + 30, true) + vue.getUint16(p + 32, true);
  }
  return out;
}

async function extraire(octets: Uint8Array, e: EntreeZip, budget: { reste: number }): Promise<string> {
  const brut = octets.subarray(e.debut, e.debut + e.taille);
  const trop = () => new FichierIllisibleError('Ce fichier est trop volumineux une fois ouvert. Découpez-le, par exemple une année par fichier.');
  if (e.tailleReelle > budget.reste) throw trop();
  if (e.methode === 0) {
    budget.reste -= brut.length;
    return new TextDecoder().decode(brut);
  }
  if (e.methode !== 8) throw new FichierIllisibleError(ILLISIBLE);
  const lecteur = new Blob([brut as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const decodeur = new TextDecoder();
  let texte = '';
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    budget.reste -= value.length;
    if (budget.reste < 0) {
      await lecteur.cancel();
      throw trop();
    }
    texte += decodeur.decode(value, { stream: true });
  }
  return texte + decodeur.decode();
}

// ───────────────────────────── XML of a workbook ─────────────────────────────

const ENTITES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const texteXml = (s: string) =>
  s
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (tout, e: string) => {
      if (e[0] !== '#') return ENTITES[e] ?? tout;
      const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/_x([0-9A-F]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

/** Some programs write <x:row> instead of <row>. */
const sansPrefixe = (xml: string) => xml.replace(/<(\/?)[A-Za-z_][\w.-]*:/g, '<$1');
const attribut = (attrs: string, nom: string) => {
  const m = new RegExp(`(?:^|[\\s:])${nom}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? texteXml(m[1] ?? m[2]) : undefined;
};
/** Every <t> of a text, without the phonetic guides. */
const textes = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => texteXml(m[1])).join('');

/** Date formats built into Excel. */
const estFormatDateStandard = (id: number) => (id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58);
export const estFormatDate = (code: string) => /[dy]/i.test(code.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, ''));

/** Styles (by position) that show a date. */
function stylesDates(xml: string): boolean[] {
  const formats = new Map<number, string>();
  for (const m of xml.matchAll(/<numFmt\b([^>]*?)\/?>/g)) formats.set(Number(attribut(m[1], 'numFmtId')), attribut(m[1], 'formatCode') ?? '');
  const bloc = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? '';
  return [...bloc.matchAll(/<xf\b([^>]*?)\/?>/g)].map((m) => {
    const id = Number(attribut(m[1], 'numFmtId') ?? 0);
    const code = formats.get(id);
    return code === undefined ? estFormatDateStandard(id) : estFormatDate(code);
  });
}

/** Day number of Excel → YYYY-MM-DD. */
export function dateDeSerie(serie: number, depuis1904 = false): string {
  const jours = Math.floor(serie) + (depuis1904 ? 1462 : 0);
  return new Date(Date.UTC(1899, 11, 30) + jours * 86_400_000).toISOString().slice(0, 10);
}

function indexColonne(ref: string): number {
  let n = 0;
  for (const c of ref) {
    const k = c.charCodeAt(0) - 64;
    if (k < 1 || k > 26) break;
    n = n * 26 + k;
  }
  return n - 1;
}

async function lireXlsx(octets: Uint8Array): Promise<FeuilleLue[]> {
  try {
    const zip = annuaire(octets);
    const budget = { reste: CONTENU_OCTETS_MAX };
    const partie = async (nom: string) => {
      const e = zip.get(nom.toLowerCase());
      return e ? sansPrefixe(await extraire(octets, e, budget)) : null;
    };
    const chemin = (de: string, cible: string) => {
      if (cible.startsWith('/')) return cible.slice(1);
      const parts = de.split('/').slice(0, -1);
      for (const p of cible.split('/')) {
        if (p === '..') parts.pop();
        else if (p !== '.') parts.push(p);
      }
      return parts.join('/');
    };
    const relations = async (de: string) => {
      const i = de.lastIndexOf('/') + 1;
      const xml = (await partie(`${de.slice(0, i)}_rels/${de.slice(i)}.rels`)) ?? '';
      return [...xml.matchAll(/<Relationship\b([^>]*?)\/?>/g)].map((m) => ({
        id: attribut(m[1], 'Id') ?? '',
        type: attribut(m[1], 'Type') ?? '',
        cible: chemin(de, attribut(m[1], 'Target') ?? ''),
      }));
    };

    const racine = (await relations('')).find((r) => r.type.endsWith('/officeDocument'))?.cible ?? 'xl/workbook.xml';
    const classeur = await partie(racine);
    if (!classeur) {
      throw new FichierIllisibleError(
        zip.has('content.xml')
          ? 'Fichier LibreOffice (.ods). Enregistrez-le au format « Excel 2007-365 (.xlsx) ».'
          : 'Ce fichier n’est pas un classeur Excel. Choisissez un fichier .xlsx ou .csv.',
      );
    }
    const depuis1904 = /<workbookPr\b[^>]*\bdate1904\s*=\s*["'](?:1|true)["']/.test(classeur);
    const liens = await relations(racine);
    const cible = (type: string) => liens.find((r) => r.type.endsWith(type))?.cible;
    const communs = await partie(cible('/sharedStrings') ?? 'xl/sharedStrings.xml');
    const chaines = communs ? [...communs.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textes(m[1] ?? '')) : [];
    const dates = stylesDates((await partie(cible('/styles') ?? 'xl/styles.xml')) ?? '');

    const feuilles: FeuilleLue[] = [];
    for (const m of classeur.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
      // Hidden sheets hold lists and settings, not the data.
      if (/hidden/i.test(attribut(m[1], 'state') ?? '')) continue;
      const lien = liens.find((r) => r.id === attribut(m[1], 'id'));
      const xml = lien && lien.type.endsWith('/worksheet') ? await partie(lien.cible) : null;
      if (xml) feuilles.push({ nom: attribut(m[1], 'name') ?? 'Feuille', lignes: lireFeuille(xml, chaines, dates, depuis1904) });
    }
    return feuilles;
  } catch (e) {
    if (e instanceof FichierIllisibleError) throw e;
    throw new FichierIllisibleError(ILLISIBLE);
  }
}

function lireFeuille(xml: string, chaines: string[], dates: boolean[], depuis1904: boolean): CelluleLue[][] {
  const lignes: CelluleLue[][] = [];
  for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const numero = Number(attribut(r[1], 'r') ?? lignes.length + 1);
    if (!r[2]) continue;
    const cellules: CelluleLue[] = [];
    let i = -1;
    for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attribut(c[1], 'r');
      i = ref ? indexColonne(ref) : i + 1;
      if (i >= COLONNES_LUES_MAX || !c[2]) continue;
      const valeur = lireCellule(c[1], c[2], chaines, dates, depuis1904);
      if (valeur === '') continue;
      while (cellules.length < i) cellules.push('');
      cellules[i] = valeur;
    }
    if (cellules.length === 0) continue;
    if (numero > LIGNES_LUES_MAX) throw new FichierIllisibleError(`Ce fichier dépasse ${LIGNES_LUES_MAX.toLocaleString('fr-FR')} lignes. Découpez-le.`);
    // Empty rows are kept: line numbers match those seen in Excel.
    while (lignes.length < numero - 1) lignes.push([]);
    lignes[numero - 1] = cellules;
  }
  return lignes;
}

function lireCellule(attrs: string, contenu: string, chaines: string[], dates: boolean[], depuis1904: boolean): CelluleLue {
  const type = attribut(attrs, 't') ?? 'n';
  if (type === 'inlineStr') return textes(contenu).trim();
  const brut = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(contenu)?.[1];
  if (brut === undefined) return '';
  if (type === 's') return (chaines[Number(brut)] ?? '').trim();
  if (type === 'str' || type === 'e') return texteXml(brut).trim();
  if (type === 'b') return brut === '1' ? 'VRAI' : 'FAUX';
  if (type === 'd') return brut.slice(0, 10);
  const n = Number(brut);
  if (!Number.isFinite(n)) return texteXml(brut).trim();
  return dates[Number(attribut(attrs, 's') ?? 0)] && n >= 1 && n < 2_958_466 ? dateDeSerie(n, depuis1904) : n;
}
