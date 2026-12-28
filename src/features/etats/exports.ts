/** The statements as an Excel workbook and as a PDF. Pure: returns the bytes. */
import { formatDate } from '@/features/societes/model';
import { formatMontant } from '@/lib/money';
import { A4, largeurTexte, Pdf, type Couleur } from '@/lib/pdf';
import { classeur, type Feuille, type StyleCellule } from '@/lib/xlsx';
import { ACTIFS, detailLigne, lignesUtiles, PASSIFS, RESULTAT, type Etats, type LigneEtat, type NiveauLigne } from './calculs';

export interface ColonneEtat {
  /** Closing date (ISO): heading of the column. */
  date: string;
  etats: Etats;
}

export interface Dossier {
  raisonSociale: string;
  matriculeFiscal: string;
  annee: number;
  /** « Exercice 2026, arrêté au 31/12/2026 · écritures validées uniquement » */
  periode: string;
  /** Warns that the figures can still change; empty when they are final. */
  provisoire: string;
  bilan: ColonneEtat[];
  resultat: ColonneEtat[];
  libelle: (compte: string) => string;
  /** « 28/12/2026 » */
  editeLe: string;
}

const EN_GRAS: NiveauLigne[] = ['titre', 'section', 'soustotal', 'total'];

// ───────────────────────────── Excel ─────────────────────────────

function feuille(d: Dossier, nom: string, colonnes: ColonneEtat[], blocs: { titre: string; lignes: LigneEtat[] }[]): Feuille {
  const lignes: Feuille['lignes'] = [
    { style: 'titre', cellules: [d.raisonSociale] },
    { style: 'gras', cellules: [`${nom} — ${d.periode}`] },
    { cellules: [`${d.matriculeFiscal ? `Matricule fiscal : ${d.matriculeFiscal} · ` : ''}Montants en dinars tunisiens`] },
  ];
  if (d.provisoire) lignes.push({ cellules: [d.provisoire] });
  for (const bloc of blocs) {
    lignes.push({ cellules: [] }, { style: 'entete', cellules: [bloc.titre, ...colonnes.map((c) => formatDate(c.date))] });
    for (const l of lignesUtiles(bloc.lignes, colonnes.map((c) => c.etats))) {
      const style: StyleCellule = EN_GRAS.includes(l.niveau) ? 'gras' : 'normal';
      const retrait = l.niveau === 'moins' || l.niveau === 'net' ? '      ' : l.niveau === 'ligne' ? '   ' : '';
      lignes.push({ style, cellules: [retrait + l.label, ...colonnes.map((c) => (l.valeur ? { millimes: l.valeur(c.etats) } : null))] });
    }
  }
  return { nom, largeurs: [62, ...colonnes.map(() => 18)], lignes };
}

/** Every account with the line it was put on: what an accountant reviews. */
function feuilleDetail(d: Dossier): Feuille {
  const lignes: Feuille['lignes'] = [
    { style: 'titre', cellules: ['Comptes de chaque ligne'] },
    { cellules: ['Une colonne vide : pas de comparaison pour cet état.'] },
    { cellules: [] },
    { style: 'entete', cellules: ['État', 'Ligne', 'Compte', 'Libellé', ...d.bilan.map((c) => formatDate(c.date))] },
  ];
  const ajouter = (etat: string, modele: LigneEtat[], colonnes: ColonneEtat[]) => {
    for (const l of modele) {
      for (const c of detailLigne(l, colonnes.map((x) => x.etats))) {
        lignes.push({ cellules: [etat, l.labelSeul ?? l.label, c.compte, d.libelle(c.compte), ...d.bilan.map((_, i) => (i < c.montants.length ? { millimes: c.montants[i] } : null))] });
      }
    }
  };
  ajouter('Bilan', [...ACTIFS, ...PASSIFS], d.bilan);
  ajouter('État de résultat', RESULTAT, d.resultat);
  return { nom: 'Détail des comptes', largeurs: [16, 50, 12, 48, ...d.bilan.map(() => 18)], lignes };
}

export function etatsToXlsx(d: Dossier): Uint8Array {
  return classeur([
    feuille(d, 'Bilan', d.bilan, [
      { titre: 'Actifs', lignes: ACTIFS },
      { titre: 'Capitaux propres et passifs', lignes: PASSIFS },
    ]),
    feuille(d, 'État de résultat', d.resultat, [{ titre: 'État de résultat', lignes: RESULTAT }]),
    feuilleDetail(d),
  ]);
}

// ───────────────────────────── PDF ─────────────────────────────

const MARGE = 46;
const DROITE = A4.largeur - MARGE;
const LARGEUR_COLONNE = 96;
const INDIGO: Couleur = [58, 44, 155];
const NUIT: Couleur = [23, 18, 63];
const GRIS: Couleur = [98, 96, 122];
const FOND: Couleur = [241, 240, 250];

/** Cuts a text that would run over the next column. */
export function couper(texte: string, largeur: number, taille: number, gras = false): string {
  if (largeurTexte(texte, taille, gras) <= largeur) return texte;
  let court = texte;
  while (court && largeurTexte(`${court}…`, taille, gras) > largeur) court = court.slice(0, -1);
  return `${court.trimEnd()}…`;
}

function pageEtat(pdf: Pdf, d: Dossier, titre: string, entete: string, colonnes: ColonneEtat[], lignes: LigneEtat[]) {
  pdf.page();
  const largeur = DROITE - MARGE;
  pdf.texte(MARGE, 58, couper(d.raisonSociale, largeur, 15, true), { taille: 15, gras: true, couleur: NUIT });
  if (d.matriculeFiscal) pdf.texte(MARGE, 73, `Matricule fiscal : ${d.matriculeFiscal}`, { couleur: GRIS });
  pdf.texte(MARGE, 100, titre, { taille: 13, gras: true, couleur: INDIGO });
  pdf.texte(MARGE, 114, `${d.periode} · en dinars tunisiens`, { couleur: GRIS });
  if (d.provisoire) pdf.texte(MARGE, 127, d.provisoire, { couleur: GRIS });

  let y = 138;
  pdf.rectangle(MARGE, y, largeur, 19, INDIGO);
  const bord = (i: number) => DROITE - 8 - (colonnes.length - 1 - i) * LARGEUR_COLONNE;
  pdf.texte(MARGE + 8, y + 13, entete, { gras: true, couleur: [255, 255, 255] });
  colonnes.forEach((c, i) => pdf.texte(bord(i), y + 13, formatDate(c.date), { gras: true, couleur: [255, 255, 255], droite: true }));
  y += 19;

  const largeurLabel = largeur - colonnes.length * LARGEUR_COLONNE - 8;
  for (const l of lignesUtiles(lignes, colonnes.map((c) => c.etats))) {
    const gras = EN_GRAS.includes(l.niveau);
    const h = l.niveau === 'titre' ? 21 : l.niveau === 'total' ? 20 : 16.5;
    if (l.niveau === 'total') pdf.rectangle(MARGE, y, largeur, h, FOND);
    const base = y + h - 5.5;
    const couleur = l.niveau === 'titre' ? INDIGO : l.niveau === 'moins' || l.niveau === 'net' ? GRIS : NUIT;
    const retrait = l.niveau === 'moins' || l.niveau === 'net' ? 28 : l.niveau === 'ligne' ? 16 : 8;
    pdf.texte(MARGE + retrait, base, couper(l.label, largeurLabel - retrait, 9, gras), { gras, couleur });
    colonnes.forEach((c, i) => {
      if (!l.valeur) return;
      const montant = l.valeur(c.etats);
      // An empty line stays readable: a dash rather than a row of zeros.
      pdf.texte(bord(i), base, montant === 0 && !gras ? '–' : formatMontant(montant), { gras, couleur, droite: true });
    });
    y += h;
    pdf.trait(MARGE, y, DROITE, l.niveau === 'total' ? INDIGO : undefined, l.niveau === 'total' ? 1 : 0.4);
  }
}

export function etatsToPdf(d: Dossier): Uint8Array {
  const pdf = new Pdf(`États financiers ${d.annee} — ${d.raisonSociale}`);
  pageEtat(pdf, d, 'Bilan', 'Actifs', d.bilan, ACTIFS);
  pageEtat(pdf, d, 'Bilan', 'Capitaux propres et passifs', d.bilan, PASSIFS);
  pageEtat(pdf, d, 'État de résultat', 'Charges classées par nature', d.resultat, RESULTAT);
  for (let i = 0; i < pdf.nombrePages; i++) {
    pdf.texte(MARGE, A4.hauteur - 30, `Édité avec Raqib le ${d.editeLe}`, { taille: 8, couleur: GRIS }, i);
    pdf.texte(DROITE, A4.hauteur - 30, `Page ${i + 1} / ${pdf.nombrePages}`, { taille: 8, couleur: GRIS, droite: true }, i);
  }
  return pdf.octets();
}
