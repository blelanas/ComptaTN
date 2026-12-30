/**
 * Import of journals: rows of a file → pieces → draft entries, with the errors
 * and the possible duplicates of each. Pure logic, covered by imports.test.ts.
 *
 * Two steps, so that changing a choice (an account, a journal) does not read the
 * file again: `lirePieces` groups the rows, `resoudre` turns them into entries.
 */
import { MOUVEMENT_LENGTH, normalize, validateNumero, type Account } from '@/features/plan-comptable/accounts';
import {
  COMPTES,
  LIBELLE_ECRITURE_MAX,
  LIGNES_MAX,
  LIGNES_MAX_AN,
  lignesFacture,
  ORDRE_MAX,
  PIECE_MAX,
  totaux,
  type Ecriture,
  type EcritureDraft,
  type LigneEcriture,
} from '@/features/saisie/ecritures';
import { JOURNAL_CODE_MAX, normalizeJournalCode, type Journal, type JournalType } from '@/features/saisie/journaux';
import { numerosDe } from '@/features/saisie/stockage';
import { exerciceDe, exercicePourDate, formatDate, normalizeMatricule, type Exercice } from '@/features/societes/model';
import { TIERS_NOM_MAX, type Tiers, type TiersType } from '@/features/tiers/model';
import { formatMontant, type Millimes } from '@/lib/money';
import type { CelluleLue } from '@/lib/tableur';
import type { ChampJournal, Colonnes, Disposition } from './colonnes';
import { completer, lireCompte, lireDate, lireMontant, lireTaux, texteDe } from './valeurs';

// ───────────────────────────── Rows → pieces ─────────────────────────────

export interface LigneLue {
  compte: string;
  intitule: string;
  tiers: string;
  libelle: string;
  debit: Millimes;
  credit: Millimes;
}

interface BaseLue {
  compte: string;
  ht: Millimes;
  tva: Millimes;
  timbre: Millimes;
}

export interface PieceLue {
  /** Lines of the file, for the messages. */
  rangs: number[];
  /** As written in the file; '' = the journal chosen for the whole file. */
  journal: string;
  date: string | null;
  numero: string;
  reference: string;
  libelle: string;
  matricule: string;
  erreurs: string[];
  /** Invoice row identical to this line of the file. */
  repete?: number;
  contenu:
    | { type: 'compte'; lignes: LigneLue[] }
    | { type: 'facture'; tiers: string; bases: BaseLue[] }
    /** montant > 0 = received, < 0 = paid. */
    | { type: 'tresorerie'; tiers: string; compte: string; intitule: string; montant: Millimes };
}

/** Droit de timbre over the years: 1 dinar today, less before. */
const TIMBRES: Millimes[] = [1000, 600, 500, 300];

/** HT, TVA and timbre from what the file gives; the total must agree with the TTC when it is there. */
export function montantsFacture(l: { ht: Millimes | null; tva: Millimes | null; taux: number | null; timbre: Millimes | null; ttc: Millimes | null }): Omit<BaseLue, 'compte'> | string {
  const pour = (ht: Millimes, taux: number) => Math.round((ht * taux) / 100);
  let { ht, tva, timbre } = l;
  if (ht === null) {
    if (l.ttc === null) return 'Montant HT ou TTC manquant.';
    const base = l.ttc - (timbre ?? 0);
    if (tva !== null) ht = base - tva;
    else if (l.taux !== null) ht = Math.round(base / (1 + l.taux / 100));
    else return 'Indiquez la TVA ou son taux.';
    tva ??= base - ht;
    timbre ??= 0;
  } else if (tva === null) {
    if (l.taux !== null) tva = pour(ht, l.taux);
    else if (l.ttc === null) return 'Indiquez la TVA, son taux ou le TTC.';
    else {
      const reste = l.ttc - ht - (timbre ?? 0);
      // Without a column for it, the timbre is what is left over a usual rate.
      timbre ??= TIMBRES.find((t) => [19, 13, 7, 0].some((taux) => Math.abs(reste - Math.sign(ht!) * t - pour(ht!, taux)) <= 1)) ?? 0;
      tva = l.ttc - ht - timbre;
    }
  }
  if (l.ttc !== null) {
    const ecart = l.ttc - ht - tva - (timbre ?? 0);
    if (timbre === null && TIMBRES.includes(Math.abs(ecart))) timbre = ecart;
    else if (ecart !== 0 && l.tva === null && Math.abs(ecart) <= 5) tva += ecart;
    else if (ecart !== 0) return `HT + TVA${timbre ? ' + timbre' : ''} = ${formatMontant(l.ttc - ecart)}, mais le TTC du fichier est ${formatMontant(l.ttc)}.`;
  }
  if (ht === 0 && tva === 0) return 'Montant manquant.';
  return { ht, tva, timbre: timbre ?? 0 };
}

/** « Solde initial », « Ancien solde », « Report »: the balance printed on a statement, not a payment. */
const SOLDE_RELEVE = /^((ancien|nouveau) solde|solde( (initial|final|precedent|anterieur|crediteur|debiteur|reporte|au|en|a (nouveau|reporter)|d ouverture|de (debut|fin|depart|cloture))\b.*)?$|report( (a nouveau|du solde|solde))?$|a reporter$)/;

const vide = (row: CelluleLue[]) => row.every((c) => texteDe(c) === '');

/** @param debut index of the first row after the headers. */
export function lirePieces(rows: CelluleLue[][], debut: number, disposition: Disposition, c: Colonnes<ChampJournal>): PieceLue[] {
  const cell = (row: CelluleLue[], champ: ChampJournal) => (c[champ] === undefined ? undefined : row[c[champ]!]);
  const texte = (row: CelluleLue[], champ: ChampJournal) => texteDe(cell(row, champ));
  /** null = no column or empty cell; an unreadable amount adds an error. */
  const montant = (row: CelluleLue[], champ: ChampJournal, erreurs: string[]): Millimes | null => {
    if (texte(row, champ) === '') return null;
    const v = lireMontant(cell(row, champ));
    if (v === null) erreurs.push(`Montant illisible : « ${texte(row, champ)} ».`);
    return v;
  };
  const datee = (row: CelluleLue[], erreurs: string[]): string | null => {
    const d = lireDate(cell(row, 'date'));
    if (!d) erreurs.push(texte(row, 'date') ? `Date invalide : « ${texte(row, 'date')} ».` : 'Date manquante.');
    return d;
  };
  /** Signed amount of a payment or of a line: two columns, or one with its sign or D / C. */
  const signe = (row: CelluleLue[], plus: ChampJournal, moins: ChampJournal, erreurs: string[]): Millimes => {
    if (c[plus] !== undefined || c[moins] !== undefined) return (montant(row, plus, erreurs) ?? 0) - (montant(row, moins, erreurs) ?? 0);
    const m = montant(row, 'montant', erreurs) ?? 0;
    const sens = normalize(texte(row, 'sens'));
    // On a bank statement, « crédit » is money received; in a journal, C is the credit side.
    const negatif = disposition === 'tresorerie' ? /^(d(?!epot)|s|-|pay)/ : /^(c|-)/;
    return negatif.test(sens) ? -Math.abs(m) : sens ? Math.abs(m) : m;
  };

  const out: PieceLue[] = [];
  const parCle = new Map<string, PieceLue>();
  let courante: PieceLue | null = null;
  let dernier = { journal: '', date: null as string | null, texteDate: '' };

  for (let i = debut; i < rows.length; i++) {
    const row = rows[i] ?? [];
    if (vide(row)) continue;
    const erreurs: string[] = [];
    const commun = () => ({
      rangs: [i + 1],
      journal: texte(row, 'journal'),
      numero: texte(row, 'numero'),
      reference: texte(row, 'reference'),
      libelle: texte(row, 'libelle'),
      matricule: texte(row, 'matricule'),
      erreurs,
    });

    if (disposition === 'compte') {
      const { compte, nom } = lireCompte(cell(row, 'compte'));
      const solde = signe(row, 'debit', 'credit', erreurs);
      // « Total », « Report » rows, and titles between the journals.
      if (!compte && (solde === 0 || /total|report|solde/i.test(row.map(texteDe).join(' ')))) continue;
      if (/^(total|report|solde)/i.test(compte)) continue;
      const ligne: LigneLue = {
        compte,
        intitule: texte(row, 'intitule') || nom,
        tiers: texte(row, 'tiers'),
        libelle: texte(row, 'libelle'),
        debit: Math.max(solde, 0),
        credit: Math.max(-solde, 0),
      };
      // Debit and credit both filled on one row: keep both sides.
      if (c.debit !== undefined && c.credit !== undefined) {
        const [d, k] = [montant(row, 'debit', []) ?? 0, montant(row, 'credit', []) ?? 0];
        ligne.debit = Math.max(d, 0) + Math.max(-k, 0);
        ligne.credit = Math.max(k, 0) + Math.max(-d, 0);
      }
      // In a table written in blocks, the date and the journal are only on the first line.
      const base = commun();
      const texteDate = texte(row, 'date');
      const journal = base.journal || dernier.journal;
      const suite: boolean = !texteDate && courante !== null;
      let date: string | null = suite ? dernier.date : datee(row, erreurs);
      if (!suite) dernier = { journal, date, texteDate };
      else dernier.journal = journal;
      const numero = base.numero || (c.numero === undefined ? base.reference : '');
      let cle: string = `${journal}|${date ?? dernier.texteDate}|${numero}`;
      let piece: PieceLue | null | undefined;
      if (numero) piece = parCle.get(cle);
      else if (courante?.contenu.type === 'compte') {
        const equilibree = totaux(courante.contenu.lignes).ecart === 0;
        if (courante.journal === journal && courante.date === date && (!equilibree || (suite && c.numero !== undefined && !base.reference && !base.libelle))) piece = courante;
      }
      if (!piece && suite && (numero || c.numero !== undefined)) {
        // Another piece starts without its date: never give it the date of the one above.
        date = null;
        dernier = { journal, date, texteDate };
        cle = `${journal}||${numero}`;
        piece = numero ? parCle.get(cle) : undefined;
      }
      if (piece?.contenu.type === 'compte') {
        piece.contenu.lignes.push(ligne);
        piece.rangs.push(i + 1);
        piece.erreurs.push(...erreurs);
        piece.reference ||= base.reference;
        piece.libelle ||= base.libelle;
      } else {
        piece = { ...base, journal, date, contenu: { type: 'compte', lignes: [ligne] } };
        out.push(piece);
        if (numero) parCle.set(cle, piece);
      }
      courante = piece;
      continue;
    }

    const base = { ...commun(), date: null as string | null };
    const tiers = texte(row, 'tiers');
    const { compte, nom } = lireCompte(cell(row, 'compte'));
    if (/^(sous )?tota(l|ux)\b/i.test(texteDe(row.find((x) => texteDe(x) !== '')))) continue;

    if (disposition === 'facture') {
      const lus = {
        ht: montant(row, 'ht', erreurs),
        tva: montant(row, 'tva', erreurs),
        taux: lireTaux(cell(row, 'taux')),
        timbre: montant(row, 'timbre', erreurs),
        ttc: montant(row, 'ttc', erreurs),
      };
      // A row without date, name nor number is a total or a note.
      if (!texte(row, 'date') && !tiers && !base.reference) continue;
      base.date = datee(row, erreurs);
      const m = erreurs.some((e) => e.startsWith('Montant')) ? null : montantsFacture(lus);
      if (typeof m === 'string') erreurs.push(m);
      const ligne: BaseLue = { compte, ...(m && typeof m === 'object' ? m : { ht: 0, tva: 0, timbre: 0 }) };
      // Same invoice on several rows: one per TVA rate, per account or per article.
      const cle = base.reference && normalize(`${base.journal}|${base.date}|${base.reference}|${tiers}`);
      const deja = cle ? parCle.get(cle) : undefined;
      const identique = (b: BaseLue) => b.compte === compte && b.ht === ligne.ht && b.tva === ligne.tva && b.timbre === ligne.timbre;
      const copie = deja?.contenu.type === 'facture' && erreurs.length === 0 ? deja.contenu.bases.findIndex(identique) : -1;
      if (deja?.contenu.type === 'facture' && copie < 0) {
        // An unreadable row blocks its whole invoice, never a part of it.
        deja.contenu.bases.push(ligne);
        deja.rangs.push(i + 1);
        deja.erreurs.push(...erreurs);
        continue;
      }
      // The very same row twice: kept apart, for the user to decide.
      const piece: PieceLue = { ...base, ...(deja ? { repete: deja.rangs[copie] } : {}), contenu: { type: 'facture', tiers, bases: [ligne] } };
      out.push(piece);
      if (cle && !deja) parCle.set(cle, piece);
      continue;
    }

    const recu = signe(row, 'entree', 'sortie', erreurs);
    if (!texte(row, 'date') && !tiers && !compte) continue;
    // Opening and closing balances of a bank statement.
    if (recu === 0 && /solde|report/i.test(`${base.libelle} ${tiers}`)) continue;
    if (!tiers && !compte && SOLDE_RELEVE.test(normalize(base.libelle))) continue;
    base.date = datee(row, erreurs);
    if (recu === 0 && erreurs.length === 0) erreurs.push('Montant manquant.');
    out.push({ ...base, contenu: { type: 'tresorerie', tiers, compte, intitule: nom, montant: recu } });
  }
  return out;
}

// ───────────────────────────── Pieces → entries ─────────────────────────────

export interface Contexte {
  journaux: Journal[];
  accounts: Account[];
  tiers: Tiers[];
  exercices: Exercice[];
  /** Entries already in Raqib, for the exercices of the file. */
  existantes: Ecriture[];
}

export const CREER = '+';

/** Decisions of the user, by key; nothing = not decided yet. */
export interface Choix {
  /** Journal for the rows that name none. */
  journalParDefaut: string;
  /** Journal of the file → code in Raqib, or « +type » to create it. */
  journaux: Record<string, string>;
  /** Treasury account of a banque or caisse journal to create. */
  tresoreries: Record<string, string>;
  /** Unknown account → existing account, or « + » to create it. */
  comptes: Record<string, string>;
  /** Unknown name → id of a tiers, or « + » to create it. */
  tiers: Record<string, string>;
  /** Accounts used when the file names none. */
  compteAchats: string;
  compteVentes: string;
  compteTresorerie: string;
}

export const choixInitial = (journalParDefaut = ''): Choix => ({
  journalParDefaut,
  journaux: {},
  tresoreries: {},
  comptes: {},
  tiers: {},
  compteAchats: COMPTES.achats,
  compteVentes: COMPTES.ventes,
  compteTresorerie: '',
});

export interface PieceImport {
  /** Position in the file: the key of the piece. */
  cle: number;
  rangs: number[];
  statut: 'valide' | 'doublon' | 'erreur';
  erreurs: string[];
  /** Why it may be a duplicate. */
  doublon?: string;
  /** Exercice name, null when the date has none. */
  annee: number | null;
  /** Entry to create, with « ordre » when the number of the file can be kept. */
  draft: EcritureDraft;
  tiers: string;
}

export interface CompteInconnu {
  compte: string;
  numero: string | null;
  libelle: string;
  pieces: number;
}
export interface TiersInconnu {
  cle: string;
  nom: string;
  type: TiersType;
  matricule: string;
  pieces: number;
}
export interface JournalInconnu {
  /** As written in the file. */
  nom: string;
  /** Code it would be created with. */
  code: string;
  type: JournalType;
  pieces: number;
}

export interface Resolution {
  pieces: PieceImport[];
  comptes: CompteInconnu[];
  tiers: TiersInconnu[];
  journaux: JournalInconnu[];
  /** Exercices to create for the dates of the file. */
  exercices: { exercice: Exercice; pieces: number }[];
  /** To create before saving, from the choices made. */
  aCreer: {
    comptes: { numero: string; libelle: string }[];
    tiers: { cle: string; nom: string; type: TiersType; matricule: string; compte: string }[];
    journaux: Journal[];
  };
}

const TYPES_PAR_NOM: [RegExp, JournalType][] = [
  [/ACH|^HA|^AC\d*$|FOURN/, 'achats'],
  [/VT|VEN|^VE\d*$|CLIENT/, 'ventes'],
  [/B(N)?Q|BANQ|^BK|^BNK/, 'banque'],
  [/CAI|^CA\d*$|^CS\d*$|ESPECE/, 'caisse'],
  [/NOUVEAU|^AN\d*$|^RAN$|OUVERT|REPORT/, 'an'],
];
const LIBELLES_TYPE: Record<JournalType, string> = { achats: 'Achats', ventes: 'Ventes', banque: 'Banque', caisse: 'Caisse', od: 'Opérations diverses', an: 'À-nouveaux' };
export const estTresorerie = (type: JournalType | undefined): boolean => type === 'banque' || type === 'caisse';
export const typeDeJournal = (nom: string): JournalType => TYPES_PAR_NOM.find(([re]) => re.test(normalizeJournalCode(nom)))?.[1] ?? 'od';

const couper = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
/** « 0045 » and « N° 45 » are the same reference. */
const cleReference = (s: string) => normalize(s).replace(/[^a-z0-9]/g, '').replace(/^(no|n)(?=\d)/, '').replace(/^0+(?=\d)/, '');
const estTiersGenerique = (compte: string): TiersType | null => (/^4010*$/.test(compte) ? 'fournisseur' : /^4110*$/.test(compte) ? 'client' : null);

export function resoudre(lues: PieceLue[], ctx: Contexte, choix: Choix): Resolution {
  const plan = new Map(ctx.accounts.map((a) => [a.numero, a]));
  const tiersParNom = new Map<string, Tiers[]>();
  for (const t of ctx.tiers) tiersParNom.set(normalize(t.nom), [...(tiersParNom.get(normalize(t.nom)) ?? []), t]);
  const comptes = new Map<string, CompteInconnu>();
  const inconnus = new Map<string, TiersInconnu>();
  const journauxInconnus = new Map<string, JournalInconnu>();
  const exercices = new Map<string, { exercice: Exercice; pieces: number }>();
  const nouveauxComptes = new Map<string, string>();
  const nouveauxTiers = new Map<string, Resolution['aCreer']['tiers'][number]>();
  const nouveauxJournaux = new Map<string, Journal>();

  /** Next free 401… / 411… account, counting those this import creates. */
  const compteTiersLibre = (type: TiersType): string => {
    const base = type === 'client' ? 41_100_000 : 40_100_000;
    const pris = (n: number) => plan.has(String(n)) || nouveauxComptes.has(String(n)) || [...nouveauxTiers.values()].some((t) => t.compte === String(n));
    let n = base + 1;
    for (const numero of plan.keys()) if (numero.length === MOUVEMENT_LENGTH && numero.startsWith(String(base).slice(0, 3))) n = Math.max(n, Number(numero) + 1);
    while (pris(n)) n++;
    return String(n);
  };

  // « BQ » and « BQ2 » in one file are two journals: never merged without asking.
  const codesParType = new Map<JournalType, Set<string>>();
  for (const { journal } of lues) {
    if (!journal) continue;
    const type = typeDeJournal(journal);
    codesParType.set(type, (codesParType.get(type) ?? new Set()).add(normalizeJournalCode(journal)));
  }

  const journalDe = (nom: string, erreurs: string[]): Journal | undefined => {
    const code = nom ? '' : choix.journalParDefaut;
    if (!nom && !code) {
      erreurs.push('Journal manquant.');
      return undefined;
    }
    const cle = nom || code;
    const voulu = choix.journaux[cle];
    const normal = normalizeJournalCode(cle);
    let journal = voulu
      ? ctx.journaux.find((j) => j.code === voulu)
      : (ctx.journaux.find((j) => j.code === normal) ?? ctx.journaux.find((j) => normalizeJournalCode(j.libelle) === normal));
    if (!journal) {
      const type = voulu?.startsWith(CREER) ? (voulu.slice(1) as JournalType) : typeDeJournal(cle);
      // « ACHATS » or « BNQ » when there is exactly one journal of that kind.
      const memeType = ctx.journaux.filter((j) => j.type === type && j.actif);
      if (!voulu && memeType.length === 1 && type !== 'od' && (codesParType.get(type)?.size ?? 0) <= 1) journal = memeType[0];
      else {
        let propose = normal.slice(0, JOURNAL_CODE_MAX);
        if (propose.length < 2) propose = `${propose}J`.padStart(2, 'J');
        for (let n = 2; ctx.journaux.some((j) => j.code === propose) || [...journauxInconnus.values()].some((j) => j.code === propose && j.nom !== cle); n++) {
          propose = `${normal.slice(0, JOURNAL_CODE_MAX - 1)}${n}`;
        }
        const inconnu = journauxInconnus.get(cle) ?? { nom: cle, code: propose, type, pieces: 0 };
        inconnu.pieces++;
        inconnu.type = type;
        journauxInconnus.set(cle, inconnu);
        if (!voulu) {
          erreurs.push(`Journal inconnu : « ${cle} ».`);
          return undefined;
        }
        const contrepartie = estTresorerie(type) ? (choix.tresoreries[cle] ?? '') : '';
        journal = { code: inconnu.code, libelle: couper(cle.length > 5 ? cle : `${LIBELLES_TYPE[type]} ${cle}`, 60), type, contrepartie, actif: true };
        nouveauxJournaux.set(inconnu.code, journal);
      }
    }
    if (!journal.actif) erreurs.push(`Le journal ${journal.code} est fermé.`);
    return journal;
  };

  /** Counted once per piece, whatever the number of its lines. */
  const compter = <T extends { pieces: number }>(map: Map<string, T>, cle: string, vus: Set<string>, creer: () => T): T => {
    const x = map.get(cle) ?? creer();
    map.set(cle, x);
    if (!vus.has(cle)) x.pieces++;
    vus.add(cle);
    return x;
  };

  const compteDe = (ecrit: string, libelle: string, erreurs: string[], vus: Set<string>): string => {
    if (!ecrit) {
      erreurs.push('Compte manquant.');
      return '';
    }
    const numero = completer(ecrit);
    const connu = plan.get(numero);
    if (connu?.actif && numero.length === MOUVEMENT_LENGTH) return numero;
    const creable = !connu && numero.length === MOUVEMENT_LENGTH && validateNumero(numero, new Set()) === undefined;
    const inconnu = compter(comptes, ecrit, vus, () => ({ compte: ecrit, numero: creable ? numero : null, libelle: '', pieces: 0 }));
    inconnu.libelle ||= couper(libelle, 120);
    const voulu = choix.comptes[ecrit];
    if (voulu && voulu !== CREER) return voulu;
    if (voulu === CREER && creable) {
      nouveauxComptes.set(numero, inconnu.libelle || `Compte ${numero}`);
      return numero;
    }
    erreurs.push(connu ? `Compte fermé : ${numero}.` : `Compte inconnu : ${ecrit}.`);
    return numero;
  };

  /** @param autreType a payment may also come from a supplier or go to a customer (refund); an invoice may not. */
  const tiersDe = (nom: string, matricule: string, type: TiersType, erreurs: string[], vus: Set<string>, autreType = false): string => {
    const propre = nom.trim();
    const mf = matricule ? normalizeMatricule(matricule) : '';
    const candidats = [...(tiersParNom.get(normalize(propre)) ?? []), ...(mf ? ctx.tiers.filter((t) => normalizeMatricule(t.matriculeFiscal) === mf) : [])];
    // The kind expected by the journal first.
    const trouve = candidats.find((t) => t.type === type && t.actif) ?? (autreType ? candidats.find((t) => t.actif) : undefined);
    if (trouve) return trouve.compte;
    if (/^\d{3,8}$/.test(propre.replace(/\s/g, ''))) {
      const compte = compteDe(propre.replace(/\s/g, ''), '', erreurs, vus);
      // An invoice of a supplier never goes to a customer account, nor the other way round.
      if (!autreType && !compte.startsWith(type === 'client' ? '41' : '40')) erreurs.push(`Le compte ${compte} n’est pas un compte de ${type} (${type === 'client' ? '41' : '40'}…).`);
      return compte;
    }
    if (!propre) {
      erreurs.push(type === 'client' ? 'Client manquant.' : 'Fournisseur manquant.');
      return '';
    }
    const cle = `${type}:${normalize(propre)}`;
    const inconnu = compter(inconnus, cle, vus, () => ({ cle, nom: couper(propre, TIERS_NOM_MAX), type, matricule: mf || '', pieces: 0 }));
    inconnu.matricule ||= mf || '';
    const voulu = choix.tiers[cle];
    if (voulu === CREER) {
      const t = nouveauxTiers.get(cle) ?? { cle, nom: inconnu.nom, type, matricule: inconnu.matricule, compte: compteTiersLibre(type) };
      nouveauxTiers.set(cle, t);
      return t.compte;
    }
    const existant = ctx.tiers.find((t) => t.id === voulu);
    if (existant) return existant.compte;
    erreurs.push(`${type === 'client' ? 'Client' : 'Fournisseur'} inconnu : « ${propre} ».`);
    return '';
  };

  const pieces = lues.map((p, cle): PieceImport => {
    const erreurs = [...p.erreurs];
    const vus = new Set<string>();
    const journal = journalDe(p.journal, erreurs);
    let compteJournal = '';
    if (journal && estTresorerie(journal.type)) {
      const nouveau = nouveauxJournaux.has(journal.code);
      if (!journal.contrepartie) {
        if (nouveau) erreurs.push(`Choisissez le compte de ${journal.type} du journal ${journal.code}.`);
        else if (p.contenu.type === 'tresorerie') erreurs.push(`Le journal ${journal.code} n’a pas de compte de trésorerie : ajoutez-le dans Journaux.`);
      } else if (nouveau || p.contenu.type === 'tresorerie') {
        compteJournal = compteDe(journal.contrepartie, journal.libelle, erreurs, vus);
        if (nouveau) journal.contrepartie = compteJournal;
      }
    }
    if (!p.date && !erreurs.some((e) => e.startsWith('Date '))) erreurs.push('Date manquante.');
    const exercice = p.date ? exerciceDe(p.date, ctx.exercices) : undefined;
    if (exercice?.statut === 'cloture') erreurs.push(`L’exercice ${exercice.annee} est clôturé.`);
    if (p.date && !exercice) {
      const manquant = exercicePourDate(p.date, [...ctx.exercices, ...[...exercices.values()].map((x) => x.exercice)]);
      const connu = manquant ?? exerciceDe(p.date, [...exercices.values()].map((x) => x.exercice)) ?? null;
      if (connu) {
        const x = exercices.get(connu.debut) ?? { exercice: connu, pieces: 0 };
        x.pieces++;
        exercices.set(connu.debut, x);
      }
      erreurs.push(connu ? `L’exercice ${connu.annee} n’existe pas.` : `Aucun exercice pour le ${formatDate(p.date)}.`);
    }

    let tiers = '';
    let reference = p.reference;
    let lignes: LigneEcriture[] = [];
    const contenu = p.contenu;
    if (contenu.type !== 'compte') tiers = contenu.tiers;
    const parDefaut = tiers || (reference ? `Pièce ${reference}` : journal ? journal.libelle : 'Import');
    const libelle = couper(p.libelle || (contenu.type === 'compte' ? contenu.lignes.find((l) => l.libelle)?.libelle : '') || parDefaut, LIBELLE_ECRITURE_MAX);

    if (contenu.type === 'compte') {
      lignes = contenu.lignes.map((l) => {
        const generique = l.tiers ? estTiersGenerique(l.compte) : null;
        const compte = generique ? tiersDe(l.tiers, '', generique, erreurs, vus) : compteDe(l.compte, l.intitule || l.tiers || l.libelle, erreurs, vus);
        if (!tiers && /^4[01]/.test(compte)) tiers = l.tiers;
        return { compte, libelle: couper(l.libelle || libelle, LIBELLE_ECRITURE_MAX), debit: l.debit, credit: l.credit };
      });
      if (lignes.some((l) => l.debit > 0 && l.credit > 0)) erreurs.push('Débit et crédit remplis sur la même ligne.');
      lignes = lignes.filter((l) => l.debit !== 0 || l.credit !== 0);
      const { ecart } = totaux(lignes);
      if (lignes.length < 2) erreurs.push('Une écriture a au moins deux lignes.');
      else if (ecart !== 0) erreurs.push(`Écriture non équilibrée : écart de ${formatMontant(Math.abs(ecart))}.`);
      if (lignes.length > (journal?.type === 'an' ? LIGNES_MAX_AN : LIGNES_MAX)) erreurs.push(`${journal?.type === 'an' ? LIGNES_MAX_AN : LIGNES_MAX} lignes au maximum par écriture.`);
    } else if (contenu.type === 'facture') {
      const ventes = journal?.type === 'ventes';
      if (journal && !ventes && journal.type !== 'achats') erreurs.push(`Le journal ${journal.code} n’est ni un journal d’achats ni un journal de ventes.`);
      const compteTiers = journal ? tiersDe(tiers, p.matricule, ventes ? 'client' : 'fournisseur', erreurs, vus) : '';
      // One line per account, whatever the number of rows.
      const parCompte = new Map<string, Millimes>();
      for (const b of contenu.bases) {
        const compte = compteDe(b.compte || (ventes ? choix.compteVentes : choix.compteAchats), '', erreurs, vus);
        parCompte.set(compte, (parCompte.get(compte) ?? 0) + b.ht);
      }
      const bases = [...parCompte].map(([compte, ht]) => ({ compte, ht }));
      const somme = (k: 'tva' | 'timbre') => contenu.bases.reduce((s, b) => s + b[k], 0);
      lignes = lignesFacture({ ventes, compteTiers, bases, tva: somme('tva'), timbre: somme('timbre'), libelle });
      // TVA and timbre accounts: they may be missing from the plan too.
      lignes = lignes.map((l) => (l.compte && !bases.some((b) => b.compte === l.compte) && l.compte !== compteTiers ? { ...l, compte: compteDe(l.compte, '', erreurs, vus) } : l));
    } else {
      if (journal && !estTresorerie(journal.type)) erreurs.push(`Le journal ${journal.code} n’est ni un journal de banque ni un journal de caisse.`);
      const recu = contenu.montant > 0;
      let compte = '';
      if (contenu.compte && !(tiers && estTiersGenerique(contenu.compte))) compte = compteDe(contenu.compte, contenu.intitule || tiers, erreurs, vus);
      else if (tiers) compte = tiersDe(tiers, p.matricule, recu ? 'client' : 'fournisseur', erreurs, vus, true);
      else if (choix.compteTresorerie) compte = compteDe(choix.compteTresorerie, '', erreurs, vus);
      else erreurs.push('Indiquez le tiers ou le compte de cette ligne.');
      const m = Math.abs(contenu.montant);
      const banque = { compte: compteJournal, libelle };
      const autre = { compte, libelle };
      lignes = recu
        ? [{ ...banque, debit: m, credit: 0 }, { ...autre, debit: 0, credit: m }]
        : [{ ...autre, debit: m, credit: 0 }, { ...banque, debit: 0, credit: m }];
    }

    const ordre = /^\d{1,6}$/.test(p.numero) ? Number(p.numero) : 0;
    if (!reference && p.numero && !ordre) reference = p.numero;
    return {
      cle,
      rangs: p.rangs,
      statut: erreurs.length ? 'erreur' : 'valide',
      erreurs: [...new Set(erreurs)],
      annee: exercice?.annee ?? null,
      tiers,
      draft: {
        journal: journal?.code ?? (p.journal || choix.journalParDefaut),
        date: p.date ?? '',
        ...(ordre >= 1 && ordre <= ORDRE_MAX ? { ordre } : {}),
        piece: couper(reference, PIECE_MAX),
        libelle,
        lignes,
      },
    };
  });

  const journaux = [...ctx.journaux, ...nouveauxJournaux.values()];
  marquerOuvertures(pieces, ctx, journaux);
  marquerDoublons(pieces, lues, ctx.existantes);
  garderNumeros(pieces, ctx);
  return {
    pieces,
    comptes: [...comptes.values()].sort((a, b) => a.compte.localeCompare(b.compte)),
    tiers: [...inconnus.values()].sort((a, b) => a.type.localeCompare(b.type) || a.nom.localeCompare(b.nom, 'fr')),
    journaux: [...journauxInconnus.values()],
    exercices: [...exercices.values()].sort((a, b) => a.exercice.debut.localeCompare(b.exercice.debut)),
    aCreer: {
      comptes: [...nouveauxComptes].map(([numero, libelle]) => ({ numero, libelle })),
      tiers: [...nouveauxTiers.values()],
      journaux: [...nouveauxJournaux.values()],
    },
  };
}

const refuser = (p: PieceImport, erreur: string) => {
  p.erreurs.push(erreur);
  p.statut = 'erreur';
};

/** Only one opening balance per exercice. */
function marquerOuvertures(pieces: PieceImport[], ctx: Contexte, journaux: Journal[]) {
  const an = new Set(journaux.filter((j) => j.type === 'an').map((j) => j.code));
  const ouverts = new Set<number>();
  for (const e of ctx.existantes) {
    const x = an.has(e.journal) ? exerciceDe(e.date, ctx.exercices) : undefined;
    if (x) ouverts.add(x.annee);
  }
  for (const p of pieces) {
    if (!an.has(p.draft.journal) || p.annee === null) continue;
    if (ouverts.has(p.annee)) refuser(p, `L’exercice ${p.annee} a déjà une balance d’ouverture.`);
    else if (p.statut !== 'erreur') ouverts.add(p.annee);
  }
}

function marquerDoublons(pieces: PieceImport[], lues: PieceLue[], existantes: Ecriture[]) {
  const total = (lignes: LigneEcriture[]) => totaux(lignes).debit;
  const comptes = (lignes: LigneEcriture[]) => [...new Set(lignes.map((l) => l.compte))].sort().join(',');
  const parReference = (e: Pick<EcritureDraft, 'journal' | 'piece' | 'lignes'>) => {
    const tiers = e.lignes.find((l) => /^4[01]/.test(l.compte))?.compte ?? '';
    return e.piece && `${e.journal}|${cleReference(e.piece)}|${tiers}|${total(e.lignes)}`;
  };
  const parContenu = (e: Pick<EcritureDraft, 'journal' | 'date' | 'lignes'>) => `${e.journal}|${e.date}|${comptes(e.lignes)}|${total(e.lignes)}`;
  const refs = new Map<string, string>();
  const contenus = new Map<string, { ou: string; reference: string }>();
  const noter = (e: Pick<EcritureDraft, 'journal' | 'date' | 'piece' | 'lignes'>, ou: string) => {
    const r = parReference(e);
    if (r && !refs.has(r)) refs.set(r, ou);
    const k = parContenu(e);
    if (!contenus.has(k)) contenus.set(k, { ou, reference: cleReference(e.piece) });
  };
  for (const e of existantes) noter(e, `la pièce ${e.journal} n° ${e.ordre} du ${formatDate(e.date)}`);
  for (const p of pieces) {
    if (p.statut === 'erreur') continue;
    const memeRef = refs.get(parReference(p.draft));
    const meme = contenus.get(parContenu(p.draft));
    const reference = cleReference(p.draft.piece);
    if (memeRef) p.doublon = `Même référence et même montant que ${memeRef}.`;
    else if (lues[p.cle].repete) p.doublon = `Ligne identique à la ligne ${lues[p.cle].repete} du fichier.`;
    // Two different references are two documents, even on the same day for the same amount.
    else if (meme && !(reference && meme.reference && reference !== meme.reference)) p.doublon = `Même date, mêmes comptes et même montant que ${meme.ou}.`;
    if (p.doublon) p.statut = 'doublon';
    noter(p.draft, `la ligne ${p.rangs[0]} du fichier`);
  }
}

/** A number of the file is kept when it is free and used once; else Raqib gives the next one. */
function garderNumeros(pieces: PieceImport[], ctx: Contexte) {
  const pris = new Map<string, Set<number>>();
  const compte = new Map<string, number>();
  for (const p of pieces) if (p.draft.ordre) compte.set(`${p.draft.journal}|${p.annee}|${p.draft.ordre}`, (compte.get(`${p.draft.journal}|${p.annee}|${p.draft.ordre}`) ?? 0) + 1);
  for (const p of pieces) {
    const { ordre, journal } = p.draft;
    if (!ordre || p.annee === null) continue;
    const cle = `${journal}|${p.annee}`;
    let utilises = pris.get(cle);
    if (!utilises) {
      const x = ctx.exercices.find((e) => e.annee === p.annee)!;
      utilises = numerosDe(ctx.existantes.filter((e) => e.date >= x.debut && e.date <= x.fin), journal);
      pris.set(cle, utilises);
    }
    if (utilises.has(ordre) || compte.get(`${cle}|${ordre}`)! > 1) delete p.draft.ordre;
  }
}

// ───────────────────────────── Entries → import ─────────────────────────────

/** Only what the chosen pieces really use is created. */
export function aCreerPour(r: Resolution, pieces: PieceImport[]): Resolution['aCreer'] {
  const codes = new Set(pieces.map((p) => p.draft.journal));
  const journaux = r.aCreer.journaux.filter((j) => codes.has(j.code));
  const comptes = new Set([...pieces.flatMap((p) => p.draft.lignes.map((l) => l.compte)), ...journaux.map((j) => j.contrepartie)]);
  return {
    comptes: r.aCreer.comptes.filter((c) => comptes.has(c.numero)),
    tiers: r.aCreer.tiers.filter((t) => comptes.has(t.compte)),
    journaux,
  };
}
