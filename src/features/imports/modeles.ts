/** Excel templates offered on the import pages: an empty sheet to fill in, then a filled example. */
import { download } from '@/lib/csv';
import { classeur, type Cellule, type Feuille } from '@/lib/xlsx';
import type { Disposition } from './colonnes';

const TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const m = (dinars: number): Cellule => ({ millimes: Math.round(dinars * 1000) });

interface Modele {
  fichier: string;
  largeurs: number[];
  entetes: string[];
  exemple: Cellule[][];
  regles: string[];
}

const DATE = 'Date : jour/mois/année, par exemple 15/03/2026. Un même fichier peut couvrir un jour, un mois ou plusieurs années.';
const JOURNAL = 'Journal : le code de Raqib (ACH, VTE, BQ, CAI, OD…). Colonne inutile si tout le fichier va dans un seul journal.';
const PIECE = 'N° de pièce : facultatif, Raqib numérote les pièces qui n’en ont pas.';

const MODELES: Record<Disposition | 'balance', Modele> = {
  balance: {
    fichier: 'modele-balance.xlsx',
    largeurs: [16, 44, 18, 18],
    entetes: ['Compte', 'Libellé', 'Solde débiteur', 'Solde créditeur'],
    exemple: [
      ['10130000', 'Capital', null, m(30000)],
      ['40100001', 'Fournisseur Exemple', null, m(10000)],
      ['53200000', 'Banque', m(50000), null],
      ['60700000', 'Achats de marchandises', m(60000), null],
      ['70700000', 'Ventes de marchandises', null, m(70000)],
    ],
    regles: [
      'Une ligne par compte, avec le solde de fin d’année dans une seule des deux colonnes.',
      'Le total des soldes débiteurs doit être égal au total des soldes créditeurs.',
      'Classes 6 et 7 : si elles sont dans le fichier, Raqib calcule le résultat et le reporte.',
      'Les lignes de total sont ignorées.',
    ],
  },
  compte: {
    fichier: 'modele-journaux.xlsx',
    largeurs: [10, 13, 13, 24, 13, 40, 16, 16],
    entetes: ['Journal', 'Date', 'N° de pièce', 'N° de facture / Référence', 'Compte', 'Libellé', 'Débit', 'Crédit'],
    exemple: [
      ['ACH', '15/01/2026', '1', 'F-1042', '60700000', 'Achat de marchandises', m(1000), null],
      ['ACH', '15/01/2026', '1', 'F-1042', '43662000', 'TVA 19 %', m(190), null],
      ['ACH', '15/01/2026', '1', 'F-1042', '40100001', 'Fournisseur Exemple', null, m(1190)],
      ['BQ', '20/01/2026', '1', 'CHQ 55', '40100001', 'Règlement F-1042', m(1190), null],
      ['BQ', '20/01/2026', '1', 'CHQ 55', '53200000', 'Règlement F-1042', null, m(1190)],
    ],
    regles: ['Une ligne par compte : les lignes d’une même pièce ont le même journal, la même date et le même numéro.', 'Dans chaque pièce, total débit = total crédit.', DATE, JOURNAL, PIECE],
  },
  facture: {
    fichier: 'modele-factures.xlsx',
    largeurs: [10, 13, 24, 34, 18, 13, 16, 12, 12, 16],
    entetes: ['Journal', 'Date', 'N° de facture / Référence', 'Fournisseur ou client', 'Matricule fiscal', 'Compte', 'Montant HT', 'Taux de TVA', 'Timbre', 'Montant TTC'],
    exemple: [
      ['ACH', '15/01/2026', 'F-1042', 'Fournisseur Exemple', '', '60700000', m(1000), '19', m(1), m(1191)],
      ['VTE', '18/01/2026', 'V-001', 'Client Exemple', '', '70700000', m(2000), '19', m(1), m(2381)],
      ['ACH', '22/01/2026', 'A-12', 'Fournisseur Exemple', '', '60700000', m(-100), '19', null, m(-119)],
    ],
    regles: [
      'Une ligne par facture. Une facture à plusieurs taux de TVA : une ligne par taux, avec le même numéro.',
      'Un avoir s’écrit avec des montants négatifs.',
      'Compte : facultatif, c’est le compte d’achat ou de vente. Sans lui, Raqib prend celui choisi pendant l’import.',
      DATE,
      JOURNAL,
    ],
  },
  tresorerie: {
    fichier: 'modele-banque-caisse.xlsx',
    largeurs: [10, 13, 20, 40, 34, 13, 16, 16],
    entetes: ['Journal', 'Date', 'Référence', 'Libellé', 'Fournisseur ou client', 'Compte', 'Entrée', 'Sortie'],
    exemple: [
      ['BQ', '20/01/2026', 'CHQ 55', 'Règlement F-1042', 'Fournisseur Exemple', '', null, m(1190)],
      ['BQ', '25/01/2026', 'VIR 8', 'Encaissement V-001', 'Client Exemple', '', m(2381), null],
      ['CAI', '26/01/2026', '', 'Timbres-poste', '', '62600000', null, m(12.5)],
    ],
    regles: ['Une ligne par encaissement ou décaissement.', 'Indiquez le fournisseur, le client ou le compte. Raqib ajoute la ligne de banque ou de caisse.', DATE, JOURNAL],
  },
};

export function modele(id: Disposition | 'balance'): Uint8Array {
  const { largeurs, entetes, exemple, regles } = MODELES[id];
  const entete: Feuille['lignes'][number] = { style: 'entete', cellules: entetes };
  return classeur([
    { nom: 'À remplir', largeurs, lignes: [entete] },
    {
      nom: 'Exemple',
      largeurs,
      lignes: [entete, ...exemple.map((cellules) => ({ cellules })), { cellules: [] }, { style: 'gras' as const, cellules: ['Règles'] }, ...regles.map((r) => ({ cellules: [r] }))],
    },
  ]);
}

export const telechargerModele = (id: Disposition | 'balance') => download(MODELES[id].fichier, modele(id) as BlobPart, TYPE_XLSX);
