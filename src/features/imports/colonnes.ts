/** Finds which column of a file holds what, from its headers. Pure logic, covered by imports.test.ts. */
import { normalize } from '@/features/plan-comptable/accounts';
import type { CelluleLue } from '@/lib/tableur';
import { lireDate, lireMontant, texteDe } from './valeurs';

export interface Champ<K extends string = string> {
  id: K;
  label: string;
  requis?: boolean;
  /** Headers, best first, written without accents. */
  motifs: RegExp[];
  /** Several columns match: take the last one (closing balance rather than movements). */
  dernier?: boolean;
}

export type Colonnes<K extends string = string> = Partial<Record<K, number>>;

export interface Entetes<K extends string = string> {
  /** Index of the header row, -1 when the file has none. */
  ligne: number;
  colonnes: Colonnes<K>;
}

const LIGNES_EXAMINEES = 30;

const nettoyer = (s: string) => normalize(s).replace(/[^a-z0-9%]+/g, ' ').trim();

/** Header texts; « Soldes » merged above « Débit | Crédit » gives « soldes debit », « soldes credit ». */
function titres(lignes: CelluleLue[][], i: number): string[] {
  const propres = (lignes[i] ?? []).map((c) => (typeof c === 'string' ? nettoyer(c) : ''));
  const dessus = i > 0 ? (lignes[i - 1] ?? []).map((c) => (typeof c === 'string' ? nettoyer(c) : '')) : [];
  if (dessus.filter(Boolean).length < 2) return propres;
  let parent = '';
  return propres.map((t, k) => {
    parent = dessus[k] || parent;
    return t && parent && parent !== t ? `${parent} ${t}` : t;
  });
}

function associer<K extends string>(entetes: string[], champs: Champ<K>[]): Colonnes<K> {
  const out: Colonnes<K> = {};
  const prises = new Set<number>();
  for (const champ of champs) {
    for (const motif of champ.motifs) {
      const trouvees = entetes.flatMap((t, i) => (t && !prises.has(i) && motif.test(t) ? [i] : []));
      const choisie = champ.dernier ? trouvees.at(-1) : trouvees[0];
      if (choisie === undefined) continue;
      out[champ.id] = choisie;
      prises.add(choisie);
      break;
    }
  }
  return out;
}

export function trouverEntetes<K extends string>(lignes: CelluleLue[][], champs: Champ<K>[]): Entetes<K> {
  let meilleur: Entetes<K> = { ligne: -1, colonnes: {} };
  let score = 1;
  for (let i = 0; i < Math.min(lignes.length, LIGNES_EXAMINEES); i++) {
    const colonnes = associer(titres(lignes, i), champs);
    // A required column counts double: a title row may contain « compte » or « date » by chance.
    const n = champs.reduce((s, c) => s + (colonnes[c.id] === undefined ? 0 : c.requis ? 2 : 1), 0);
    if (n > score && Object.keys(colonnes).length > 1) [meilleur, score] = [{ ligne: i, colonnes }, n];
  }
  return meilleur;
}

/** Name shown for a column: its header, else its letter. */
export function nomColonne(lignes: CelluleLue[][], entete: number, i: number): string {
  let lettre = '';
  for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) lettre = String.fromCharCode(65 + (n % 26)) + lettre;
  const titre = entete >= 0 ? texteDe(lignes[entete]?.[i]) : '';
  return titre ? `${lettre} · ${titre}` : `Colonne ${lettre}`;
}

export const nombreColonnes = (lignes: CelluleLue[][]) => lignes.slice(0, 500).reduce((n, l) => Math.max(n, l.length), 0);

/** First values of a column, to recognise it. */
export function exemples(lignes: CelluleLue[][], entete: number, i: number, combien = 3): string[] {
  const out: string[] = [];
  for (let k = entete + 1; k < lignes.length && out.length < combien; k++) {
    const t = texteDe(lignes[k]?.[i]);
    if (t) out.push(t);
  }
  return out;
}

// ───────────────────────────── Balance ─────────────────────────────

export type ChampBalance = 'compte' | 'libelle' | 'debit' | 'credit' | 'solde';

export const CHAMPS_BALANCE: Champ<ChampBalance>[] = [
  { id: 'compte', label: 'N° de compte', requis: true, motifs: [/^(n|no|num|numero|code)?( de| du)? ?(compte|cpte|cpt)( n| no| num| numero| general)?$/, /\b(compte|cpte|cpt)\b/, /^(code|numero|account)$/] },
  { id: 'libelle', label: 'Libellé', motifs: [/libelle|intitule|designation|description/, /^nom\b/] },
  {
    id: 'debit',
    label: 'Solde débiteur',
    dernier: true,
    motifs: [/(solde|cloture|final|fin\b).*\b(debit|debiteur|d)\b/, /\bdebit\w*.*(solde|cloture|final)/, /^debiteurs?$/, /debit/],
  },
  {
    id: 'credit',
    label: 'Solde créditeur',
    dernier: true,
    motifs: [/(solde|cloture|final|fin\b).*\b(credit|crediteur|c)\b/, /\bcredit\w*.*(solde|cloture|final)/, /^crediteurs?$/, /credit/],
  },
  { id: 'solde', label: 'Solde (négatif = créditeur)', dernier: true, motifs: [/^soldes?( final| de cloture| net)?$/] },
];

/**
 * Columns of a balance. « Report | Débit | Crédit | Solde »: débit and crédit are the
 * movements there, and the signed « Solde » is the closing balance.
 */
export function trouverColonnesBalance(lignes: CelluleLue[][]): Entetes<ChampBalance> {
  const e = trouverEntetes(lignes, CHAMPS_BALANCE);
  const { solde, debit, credit, ...reste } = e.colonnes;
  if (solde === undefined || (debit === undefined && credit === undefined)) return e;
  const deCloture = [debit, credit].every((i) => i !== undefined && /solde|cloture|final|debiteur|crediteur/.test(titres(lignes, e.ligne)[i]));
  const signe = lignes.slice(e.ligne + 1).some((l) => (lireMontant(l[solde]) ?? 0) < 0);
  return { ligne: e.ligne, colonnes: signe && !deCloture ? { ...reste, solde } : { ...reste, debit, credit } };
}

/** A balance without headers: compte ; (libellé) ; débit ; crédit, or compte ; solde. */
export function devinerSansEntetes(lignes: CelluleLue[][]): Colonnes<ChampBalance> {
  const estCompte = (t: string) => /^\d{2,8}$/.test(t.replace(/[\s.]/g, '')) && !(t.includes('.') && lireDate(t));
  const ligne = lignes.find((l) => estCompte(texteDe(l[0])) && l.length > 1);
  if (!ligne) return {};
  const texte = /[a-z]/i.test(texteDe(ligne[1])) && lireMontant(ligne[1]) === null ? 1 : undefined;
  const debut = texte ? 2 : 1;
  const largeur = nombreColonnes(lignes);
  const base = { compte: 0, ...(texte ? { libelle: texte } : {}) };
  return largeur - debut >= 2 ? { ...base, debit: largeur - 2, credit: largeur - 1 } : { ...base, solde: debut };
}

// ───────────────────────────── Journals ─────────────────────────────

/** compte = one line per account; facture = one per invoice; tresorerie = one per payment. */
export type Disposition = 'compte' | 'facture' | 'tresorerie';

export type ChampJournal =
  | 'journal' | 'date' | 'numero' | 'reference' | 'libelle' | 'compte' | 'intitule' | 'tiers' | 'matricule'
  | 'debit' | 'credit' | 'montant' | 'sens' | 'ht' | 'taux' | 'tva' | 'timbre' | 'ttc' | 'entree' | 'sortie';

const C: Record<ChampJournal, Omit<Champ<ChampJournal>, 'id'>> = {
  journal: { label: 'Journal', motifs: [/^(code )?(journal|jnl|jrn)( code)?$/, /\bjournal\b/] },
  date: { label: 'Date', requis: true, motifs: [/^date$/, /^date (de )?(la )?(piece|facture|ecriture|operation|comptable|compta)/, /^date(?! (d )?echeance)/, /^jour$/] },
  numero: { label: 'N° de pièce', motifs: [/^(n|no|num|numero)( de)?( la)? (piece|ecriture|mouvement|mvt)$/, /^piece( n| no| num)?$/, /^(n|no|num|numero)\b.*\b(piece|ecriture|mouvement|mvt)\b/, /^(n|no|num|numero)$/] },
  reference: { label: 'N° de facture / Référence', motifs: [/facture|\bfact\b/, /^ref|reference/, /cheque|piece/] },
  libelle: { label: 'Libellé', motifs: [/^libelle( (de l )?(ecriture|operation|mouvement))?$/, /^(libelle|description|designation|objet|motif|operation|nature)/] },
  compte: { label: 'Compte', motifs: [/^(n|no|num|numero|code)?( de| du)? ?(compte|cpte|cpt)( general)?$/, /^(compte|cpte|cpt)(?! ?(libelle|intitule|tiers))/, /\bcompte (de )?(charge|produit|contrepartie)/] },
  intitule: { label: 'Intitulé du compte', motifs: [/intitule|nom (du )?compte|libelle (du )?(compte|cpte)|compte libelle/] },
  tiers: { label: 'Fournisseur ou client', motifs: [/fournisseur|client|tiers|beneficiaire/, /raison sociale/, /^nom\b/] },
  matricule: { label: 'Matricule fiscal', motifs: [/matricule|\bmf\b|identifiant fiscal/] },
  debit: { label: 'Débit', motifs: [/^(montant )?debit/, /\bdebit\b/] },
  credit: { label: 'Crédit', motifs: [/^(montant )?credit/, /\bcredit\b/] },
  montant: { label: 'Montant', motifs: [/^montant$/, /^(montant|somme|valeur)\b/] },
  sens: { label: 'Sens (D ou C)', motifs: [/^sens|^d c$|^dc$/] },
  ht: { label: 'Montant HT', motifs: [/\bht\b|hors tax|\bbase\b/] },
  taux: { label: 'Taux de TVA', motifs: [/taux|^tva %|% ?tva|^%/] },
  tva: { label: 'Montant de la TVA', motifs: [/^(montant |mt )?(de la )?tva( deductible| collectee)?$/, /\btva\b/] },
  timbre: { label: 'Timbre fiscal', motifs: [/timbre/] },
  ttc: { label: 'Montant TTC', motifs: [/\bttc\b|toutes taxes|net a payer/] },
  entree: { label: 'Entrée (encaissement)', motifs: [/entree|recette|encaiss|^credit/] },
  sortie: { label: 'Sortie (décaissement)', motifs: [/sortie|depense|decaiss|^debit/] },
};

const champs = (requis: ChampJournal[], ...ids: ChampJournal[]): Champ<ChampJournal>[] => ids.map((id) => ({ id, ...C[id], requis: requis.includes(id) }));

export const CHAMPS_JOURNAL: Record<Disposition, Champ<ChampJournal>[]> = {
  // The most specific headers first: a column is given to one field only.
  compte: champs(['date', 'compte'], 'journal', 'date', 'intitule', 'compte', 'numero', 'reference', 'libelle', 'tiers', 'debit', 'credit', 'sens', 'montant'),
  facture: champs(['date'], 'journal', 'date', 'matricule', 'compte', 'numero', 'reference', 'tiers', 'libelle', 'taux', 'ht', 'timbre', 'ttc', 'tva'),
  tresorerie: champs(['date'], 'journal', 'date', 'compte', 'tiers', 'numero', 'reference', 'libelle', 'entree', 'sortie', 'sens', 'montant'),
};

/** The layout whose own columns are present in the headers. */
export function trouverDisposition(lignes: CelluleLue[][]): { disposition: Disposition; entetes: Entetes<ChampJournal> } {
  const lu = (d: Disposition) => ({ disposition: d, entetes: trouverEntetes(lignes, CHAMPS_JOURNAL[d]) });
  const facture = lu('facture');
  const f = facture.entetes.colonnes;
  if ((f.ht !== undefined || f.ttc !== undefined) && f.date !== undefined) return facture;
  const tresorerie = lu('tresorerie');
  const titresTreso = tresorerie.entetes.ligne >= 0 ? (lignes[tresorerie.entetes.ligne] ?? []).map((c) => nettoyer(texteDe(c))) : [];
  if (titresTreso.some((t) => /entree|recette|encaiss|sortie|depense|decaiss/.test(t))) return tresorerie;
  const compte = lu('compte');
  return compte.entetes.colonnes.compte === undefined && tresorerie.entetes.colonnes.date !== undefined ? tresorerie : compte;
}

/** Columns still missing before the file can be read. */
export function colonnesManquantes(disposition: Disposition | 'balance', c: Colonnes): string[] {
  const a = (id: string) => c[id] !== undefined;
  const out: string[] = [];
  if (disposition === 'balance') {
    if (!a('compte')) out.push('N° de compte');
    if (!a('solde') && !(a('debit') && a('credit'))) out.push('Solde débiteur et solde créditeur (ou une seule colonne Solde)');
    return out;
  }
  if (!a('date')) out.push('Date');
  if (disposition === 'compte') {
    if (!a('compte')) out.push('Compte');
    if (!(a('debit') && a('credit')) && !a('montant')) out.push('Débit et crédit (ou Montant et Sens)');
  } else if (disposition === 'facture') {
    if (!a('tiers')) out.push('Fournisseur ou client');
    if (!a('ht') && !a('ttc')) out.push('Montant HT (ou TTC)');
    else if (!a('tva') && !a('taux') && !(a('ht') && a('ttc'))) out.push('Montant ou taux de TVA');
  } else {
    if (!a('tiers') && !a('compte')) out.push('Fournisseur ou client (ou Compte)');
    if (!(a('entree') && a('sortie')) && !a('montant')) out.push('Entrée et sortie (ou Montant)');
  }
  return out;
}
