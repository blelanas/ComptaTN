/**
 * How entries are changed in the database, shared by the Firestore and local
 * repositories (pure functions, covered by stockage.test.ts).
 *
 * `Livres` holds the documents read by one transaction: the entries of some
 * months and the piece numbers in use. Its methods change them in memory; the
 * repository then writes what changed. Everything or nothing is saved.
 */
import type { Exercice } from '@/features/societes/model';
import type { Millimes } from '@/lib/money';
import { formatNumero, LIBELLE_ECRITURE_MAX, LIGNES_MAX, moisDe, moisDeExercice, ordreDeValidation, type Ecriture, type LigneEcriture } from './ecritures';

export type ExerciceRef = Pick<Exercice, 'annee' | 'debut' | 'fin'>;

export class EcritureVerrouilleeError extends Error {
  constructor() {
    super('Cette écriture a déjà été validée : elle ne peut plus être modifiée.');
  }
}

export class NumeroPrisError extends Error {
  constructor(
    readonly numero: number,
    readonly suivant: number,
  ) {
    super(`Le n° de pièce ${numero} est déjà utilisé. Prochain numéro : ${suivant}.`);
  }
}

/** Only known fields, no `undefined` (Firestore refuses it). */
export function toStored(e: Ecriture): Ecriture {
  return {
    id: e.id,
    journal: e.journal,
    date: e.date,
    ordre: Number.isInteger(e.ordre) && e.ordre > 0 ? e.ordre : 0,
    piece: e.piece,
    libelle: e.libelle,
    lignes: e.lignes.map((l) => ({ compte: l.compte, libelle: l.libelle, debit: l.debit, credit: l.credit })),
    statut: e.statut,
    numero: e.numero ?? '',
    creePar: e.creePar ?? '',
    creeLe: e.creeLe ?? '',
    validePar: e.validePar ?? '',
    valideLe: e.valideLe ?? '',
    ...(e.importId ? { importId: e.importId } : {}),
    ...(Array.isArray(e.corrige) && e.corrige.length ? { corrige: [...e.corrige] } : {}),
  };
}

export function fromStored(raw: unknown): Ecriture[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is Ecriture => Boolean(e && typeof e === 'object' && typeof (e as Ecriture).id === 'string'))
    .map((e) => toStored({ ...e, lignes: Array.isArray(e.lignes) ? e.lignes : [] }));
}

// ───────────────────────────── Piece numbers ─────────────────────────────

/** Numbers in use in an exercice, per journal, written as ranges: { ACH: '1-12,14' }. */
export interface NumerosExercice {
  debut: string;
  fin: string;
  utilises: Record<string, string>;
}
/** By exercice name ('2026'). */
export type Numeros = Record<string, NumerosExercice>;

export function lirePlages(text: string | undefined): Set<number> {
  const out = new Set<number>();
  for (const part of (text ?? '').split(',')) {
    const [a, b = a] = part.split('-').map(Number);
    if (Number.isInteger(a) && Number.isInteger(b) && a > 0) for (let n = a; n <= b; n++) out.add(n);
  }
  return out;
}

export function ecrirePlages(numeros: Iterable<number>): string {
  const sorted = [...new Set(numeros)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(i === j ? `${sorted[i]}` : `${sorted[i]}-${sorted[j]}`);
    i = j + 1;
  }
  return parts.join(',');
}

export function dernierNumero(utilises: Iterable<number>): number {
  let max = 0;
  for (const n of utilises) if (n > max) max = n;
  return max;
}

/** Free numbers left before the last one used (deleted drafts). */
export function numerosLibres(utilises: Set<number>, limite = 5): number[] {
  const out: number[] = [];
  for (let n = 1, max = dernierNumero(utilises); n < max && out.length < limite; n++) if (!utilises.has(n)) out.push(n);
  return out;
}

/** Numbers used by these entries in a journal. */
export const numerosDe = (ecritures: Ecriture[], journal: string): Set<number> =>
  new Set(ecritures.filter((e) => e.journal === journal && e.ordre > 0).map((e) => e.ordre));

const estDansExercice = (e: Ecriture, x: ExerciceRef) => e.date >= x.debut && e.date <= x.fin;

/**
 * Gives a number to the entries that have none (saved before piece numbers
 * existed): ACH-2026-00012 becomes 12, then the drafts follow by date.
 * `utilises` is completed in place. Returns only the entries that changed.
 */
export function completerNumeros(ecritures: Ecriture[], utilises: Map<string, Set<number>>): Ecriture[] {
  const of = (journal: string) => {
    const set = utilises.get(journal) ?? new Set<number>();
    utilises.set(journal, set);
    return set;
  };
  const sans = ecritures.filter((e) => !e.ordre);
  const out: Ecriture[] = [];
  const donner = (e: Ecriture, n: number) => {
    of(e.journal).add(n);
    out.push({ ...e, ordre: n });
  };
  const reste: Ecriture[] = [];
  for (const e of sans) {
    const n = Number(/-(\d+)$/.exec(e.numero)?.[1] ?? 0);
    if (e.statut === 'validee' && n > 0 && !of(e.journal).has(n)) donner(e, n);
    else reste.push(e);
  }
  for (const e of ordreDeValidation(reste)) donner(e, dernierNumero(of(e.journal)) + 1);
  return out;
}

/** Entries of one exercice as shown on screen: every one has a number. */
export function avecNumeros(ecritures: Ecriture[]): Ecriture[] {
  if (ecritures.every((e) => e.ordre)) return ecritures;
  const utilises = new Map<string, Set<number>>();
  for (const e of ecritures) {
    if (!e.ordre) continue;
    const set = utilises.get(e.journal) ?? new Set<number>();
    utilises.set(e.journal, set.add(e.ordre));
  }
  const changed = new Map(completerNumeros(ecritures, utilises).map((e) => [e.id, e]));
  return ecritures.map((e) => changed.get(e.id) ?? e);
}

// ───────────────────────────── Imports ─────────────────────────────

export interface ImportRecord {
  id: string;
  type: 'journaux' | 'balance';
  fichier: string;
  /** ISO date-time and name of the person. */
  le: string;
  par: string;
  /** Number of entries created. */
  nombre: number;
  debit: Millimes;
  /** First and last entry dates. */
  du: string;
  au: string;
  exercices: number[];
  statut: 'actif' | 'annule' | 'remplace';
}

/** Closing balance of the year before an exercice, kept for the comparison column. */
export interface BalancePrecedente {
  /** Exercice it opens. */
  annee: number;
  /** Closing date. */
  au: string;
  lignes: { compte: string; debit: Millimes; credit: Millimes }[];
  fichier: string;
  importId: string;
}

export interface LotImport {
  /** New drafts; `ordre` is the wanted number (0 = the next one). */
  ecritures: Ecriture[];
  record: ImportRecord;
  /** Balance import: the opening draft it replaces, and the closing balance to keep. */
  ouverture?: { remplace?: Pick<Ecriture, 'id'>; balance: BalancePrecedente };
}

// ───────────────────────────── Réimputation ─────────────────────────────

/** « id of the entry # index of the line »: marks the lines moved by a correcting entry. */
export const cleLigne = (ecritureId: string, index: number) => `${ecritureId}#${index}`;

export interface LigneAReimputer {
  ecritureId: string;
  index: number;
  /** As shown to the user: refused if it changed since. */
  compte: string;
  debit: Millimes;
  credit: Millimes;
}

export interface DemandeReimputation {
  lignes: LigneAReimputer[];
  vers: string;
  /** Correcting entry for the lines of validated entries. */
  od: { id: string; journal: string; date: string; libelle: string; valider: boolean };
  par: string;
  le: string;
}

export interface ResultatReimputation {
  modifiees: Ecriture[];
  od: Ecriture | null;
}

/** Names the corrected entry on its correcting lines, for whoever checks the accounts. */
export const libelleCorrection = (e: Pick<Ecriture, 'journal' | 'ordre' | 'numero' | 'libelle'>): string =>
  `Réimputation ${e.numero || `${e.journal} n° ${e.ordre}`} ${e.libelle}`.trim().slice(0, LIBELLE_ECRITURE_MAX);

/** Two lines per moved line: taken off the old account, put on the new one. */
export function lignesDeCorrection(lignes: (Pick<LigneAReimputer, 'compte' | 'debit' | 'credit'> & { motif?: string })[], vers: string, libelle: string): LigneEcriture[] {
  return lignes.flatMap(({ compte, debit, credit, motif = libelle }) => [
    { compte, libelle: motif, debit: credit, credit: debit },
    { compte: vers, libelle: motif, debit, credit },
  ]);
}

/** Lines already moved by a correcting entry, draft or validated. */
export const lignesCorrigees = (ecritures: Ecriture[]): Set<string> => new Set(ecritures.flatMap((e) => e.corrige ?? []));

// ───────────────────────────── Document size ─────────────────────────────

/** Firestore refuses a document over 1 MiB; one write call over 10 MiB. */
export const MOIS_OCTETS_MAX = 1_000_000;
export const TOTAL_OCTETS_MAX = 9_000_000;

const encoder = new TextEncoder();
const texte = (s: string) => encoder.encode(s).length + 1;

/** Size of an entry in Firestore (field names + values). */
export function tailleEcriture(e: Ecriture): number {
  let n = 260; // field names, fixed-size values and margins
  for (const s of [e.id, e.journal, e.date, e.piece, e.libelle, e.statut, e.numero, e.creePar, e.creeLe, e.validePar, e.valideLe, e.importId ?? '']) n += texte(s);
  for (const c of e.corrige ?? []) n += texte(c);
  for (const l of e.lignes) n += texte(l.compte) + texte(l.libelle) + 50;
  return n;
}

// ───────────────────────────── The transaction ─────────────────────────────

export class Livres {
  /** Months to write back. */
  readonly modifies = new Set<string>();
  numerosModifies = false;
  importsModifies = false;
  /** Closing balances to write (null = delete), by first month of the exercice they open. */
  readonly balances = new Map<string, BalancePrecedente | null>();
  /** Entries added minus entries removed. */
  delta = 0;

  constructor(
    readonly mois: Map<string, Ecriture[]>,
    readonly numeros: Numeros,
    public imports: ImportRecord[] = [],
  ) {}

  /** Months a transaction must read: all of an exercice until its numbers are recorded. */
  static moisALire(numeros: Numeros, exercices: ExerciceRef[], mois: string[]): string[] {
    const out = new Set(mois);
    for (const x of exercices) if (!Livres.numerote(numeros, x)) for (const m of moisDeExercice(x)) out.add(m);
    return [...out];
  }

  private static numerote(numeros: Numeros, x: ExerciceRef): boolean {
    const n = numeros[x.annee];
    return Boolean(n && n.debut === x.debut && n.fin === x.fin);
  }

  private toutes(): Ecriture[] {
    return [...this.mois.values()].flat();
  }

  private trouver(id: string, mois?: string): Ecriture | undefined {
    return (mois ? (this.mois.get(mois) ?? []) : this.toutes()).find((e) => e.id === id);
  }

  private poser(e: Ecriture) {
    const m = moisDe(e.date);
    const list = this.mois.get(m) ?? [];
    const stored = toStored(e);
    this.mois.set(m, list.some((x) => x.id === e.id) ? list.map((x) => (x.id === e.id ? stored : x)) : [...list, stored]);
    this.modifies.add(m);
  }

  private oter(e: Ecriture) {
    const m = moisDe(e.date);
    this.mois.set(m, (this.mois.get(m) ?? []).filter((x) => x.id !== e.id));
    this.modifies.add(m);
  }

  private utilises(x: ExerciceRef, journal: string): Set<number> {
    return lirePlages(this.numeros[x.annee]?.utilises[journal]);
  }

  private noter(x: ExerciceRef, journal: string, utilises: Set<number>) {
    this.numeros[x.annee].utilises[journal] = ecrirePlages(utilises);
    this.numerosModifies = true;
  }

  private liberer(x: ExerciceRef, e: Ecriture) {
    const u = this.utilises(x, e.journal);
    if (e.ordre && u.delete(e.ordre)) this.noter(x, e.journal, u);
  }

  /** First use of an exercice: records its numbers. Later: numbers what an old version of the site saved. */
  private preparer(x: ExerciceRef) {
    const presentes = this.toutes().filter((e) => estDansExercice(e, x));
    const utilises = new Map<string, Set<number>>();
    if (Livres.numerote(this.numeros, x)) {
      if (presentes.every((e) => e.ordre)) return;
      for (const j of Object.keys(this.numeros[x.annee].utilises)) utilises.set(j, this.utilises(x, j));
    } else {
      for (const e of presentes) if (e.ordre) utilises.set(e.journal, (utilises.get(e.journal) ?? new Set()).add(e.ordre));
    }
    for (const e of completerNumeros(presentes, utilises)) this.poser(e);
    this.numeros[x.annee] = {
      debut: x.debut,
      fin: x.fin,
      utilises: Object.fromEntries([...utilises].map(([j, set]) => [j, ecrirePlages(set)])),
    };
    this.numerosModifies = true;
  }

  /**
   * Adds or replaces a draft, and validates it when asked.
   * @param impose the user typed the number: refuse it when taken, instead of giving the next one.
   */
  enregistrer(
    ecriture: Ecriture,
    x: ExerciceRef,
    { ancienMois, impose = false, valider }: { ancienMois?: string; impose?: boolean; valider?: { par: string; le: string } } = {},
  ): Ecriture {
    this.preparer(x);
    const existante = this.trouver(ecriture.id, moisDe(ecriture.date)) ?? (ancienMois ? this.trouver(ecriture.id, ancienMois) : undefined);
    if (existante?.statut === 'validee') throw new EcritureVerrouilleeError();
    const garde = existante?.journal === ecriture.journal ? existante.ordre : 0;
    let ordre = ecriture.ordre || garde;
    if (existante && !garde) this.liberer(x, existante);
    const utilises = this.utilises(x, ecriture.journal);
    if (!ordre || ordre !== garde) {
      if (ordre && utilises.has(ordre)) {
        if (impose) throw new NumeroPrisError(ordre, dernierNumero(utilises) + 1);
        ordre = garde;
      }
      ordre ||= dernierNumero(utilises) + 1;
      if (garde) utilises.delete(garde);
      utilises.add(ordre);
      this.noter(x, ecriture.journal, utilises);
    }
    if (existante) this.oter(existante);
    else this.delta++;
    const saved = toStored({ ...ecriture, ordre, importId: existante?.importId ?? ecriture.importId, corrige: existante?.corrige ?? ecriture.corrige });
    this.poser(saved);
    return valider ? this.validerUne(saved, x, valider.par, valider.le) : saved;
  }

  supprimer(id: string, mois: string, x: ExerciceRef) {
    this.preparer(x);
    const e = this.trouver(id, mois);
    if (!e) return;
    if (e.statut === 'validee') throw new EcritureVerrouilleeError();
    this.oter(e);
    this.liberer(x, e);
    this.delta--;
  }

  private validerUne(e: Ecriture, x: ExerciceRef, par: string, le: string): Ecriture {
    const done: Ecriture = { ...e, statut: 'validee', numero: formatNumero(e.journal, x.annee, e.ordre), validePar: par, valideLe: le };
    this.poser(done);
    return done;
  }

  /** Locks drafts. Those deleted or validated by someone else meanwhile are skipped. */
  valider(demandees: Pick<Ecriture, 'id' | 'date'>[], x: ExerciceRef, par: string, le: string): Ecriture[] {
    this.preparer(x);
    const out: Ecriture[] = [];
    for (const { id, date } of demandees) {
      const e = this.trouver(id, moisDe(date));
      if (e?.statut === 'brouillard') out.push(this.validerUne(e, x, par, le));
    }
    return out;
  }

  /** Adds the drafts of a file. Sending the same import twice changes nothing. */
  importer(lot: LotImport, exercices: ExerciceRef[]): Ecriture[] {
    if (this.imports.some((i) => i.id === lot.record.id)) return [];
    for (const x of exercices) this.preparer(x);
    if (lot.ouverture) this.remplacerOuverture(lot, exercices[0]);

    const out: Ecriture[] = [];
    for (const x of exercices) {
      const parJournal = new Map<string, Ecriture[]>();
      for (const e of lot.ecritures) if (estDansExercice(e, x)) parJournal.set(e.journal, [...(parJournal.get(e.journal) ?? []), e]);
      for (const [journal, list] of parJournal) {
        const utilises = this.utilises(x, journal);
        // Numbers written in the file first, then the others by date.
        const garder = new Map<string, number>();
        for (const e of list) {
          if (e.ordre && !utilises.has(e.ordre)) {
            garder.set(e.id, e.ordre);
            utilises.add(e.ordre);
          }
        }
        let suivant = dernierNumero(utilises) + 1;
        const rang = new Map(list.map((e, i) => [e.id, i]));
        for (const e of [...list].sort((a, b) => a.date.localeCompare(b.date) || rang.get(a.id)! - rang.get(b.id)!)) {
          const ordre = garder.get(e.id) ?? suivant++;
          utilises.add(ordre);
          out.push(toStored({ ...e, ordre, importId: lot.record.id }));
        }
        this.noter(x, journal, utilises);
      }
    }
    if (out.length !== lot.ecritures.length) throw new Error('Une date du fichier est en dehors des exercices ouverts.');
    // One pass per month: a file may hold thousands of entries.
    const parMois = new Map<string, Ecriture[]>();
    for (const e of out) {
      const m = moisDe(e.date);
      const list = parMois.get(m);
      if (list) list.push(e);
      else parMois.set(m, [...(this.mois.get(m) ?? []), e]);
    }
    for (const [m, list] of parMois) {
      this.mois.set(m, list);
      this.modifies.add(m);
    }
    this.delta += out.length;
    this.imports = [...this.imports, lot.record];
    this.importsModifies = true;
    return out;
  }

  /** The draft to replace may be in another opening journal than the one used now. */
  private remplacerOuverture(lot: LotImport, x: ExerciceRef) {
    const { remplace, balance } = lot.ouverture!;
    const journal = lot.ecritures[0]?.journal;
    for (const e of this.toutes().filter((o) => (o.journal === journal || o.id === remplace?.id) && estDansExercice(o, x))) {
      if (e.statut === 'validee') throw new Error(`La balance d’ouverture ${x.annee} est déjà validée : elle ne peut plus être remplacée.`);
      if (e.id !== remplace?.id) throw new Error(`Une balance d’ouverture ${x.annee} existe déjà. Rechargez la page pour la voir.`);
      this.oter(e);
      this.liberer(x, e);
      this.delta--;
      this.imports = this.imports.map((i) => (i.id === e.importId ? { ...i, statut: 'remplace' as const } : i));
    }
    // An earlier import whose draft was deleted by hand: cancelling it later must not touch this one.
    this.imports = this.imports.map((i) => (i.type === 'balance' && i.statut === 'actif' && moisDe(i.du) === moisDe(x.debut) ? { ...i, statut: 'remplace' as const } : i));
    this.balances.set(moisDe(x.debut), balance);
  }

  /** Removes everything an import created. Refused once one of its entries is validated. */
  annulerImport(id: string, exercices: ExerciceRef[]): number {
    const record = this.imports.find((i) => i.id === id);
    if (!record || record.statut !== 'actif') throw new Error('Cet import est déjà annulé.');
    for (const x of exercices) this.preparer(x);
    const siennes = this.toutes().filter((e) => e.importId === id);
    const validees = siennes.filter((e) => e.statut === 'validee').length;
    if (validees) {
      throw new Error(
        `${validees} écriture${validees > 1 ? 's' : ''} de cet import ${validees > 1 ? 'sont déjà validées' : 'est déjà validée'} : il ne peut plus être annulé en entier.`,
      );
    }
    for (const e of siennes) {
      const x = exercices.find((y) => estDansExercice(e, y));
      this.oter(e);
      if (x) this.liberer(x, e);
    }
    this.delta -= siennes.length;
    this.imports = this.imports.map((i) => (i.id === id ? { ...i, statut: 'annule' as const } : i));
    this.importsModifies = true;
    if (record.type === 'balance') this.balances.set(moisDe(record.du), null);
    return siennes.length;
  }

  /** Moves lines to another account: drafts directly, validated entries through one correcting entry. */
  reimputer(d: DemandeReimputation, x: ExerciceRef): ResultatReimputation {
    this.preparer(x);
    const corrigees = lignesCorrigees(this.toutes());
    const modifiees = new Map<string, Ecriture>();
    const aCorriger: (LigneAReimputer & { motif: string })[] = [];
    for (const l of d.lignes) {
      const e = modifiees.get(l.ecritureId) ?? this.trouver(l.ecritureId);
      const actuelle = e?.lignes[l.index];
      const cle = cleLigne(l.ecritureId, l.index);
      if (!e || !actuelle || actuelle.compte !== l.compte || actuelle.debit !== l.debit || actuelle.credit !== l.credit || corrigees.has(cle)) {
        throw new Error('Une des lignes choisies a changé entre-temps. Rien n’a été déplacé : rouvrez la réimputation.');
      }
      if (e.statut === 'validee') aCorriger.push({ ...l, motif: libelleCorrection(e) });
      else if (e.corrige?.length) throw new Error('Une écriture de correction en brouillard se modifie depuis la saisie.');
      else modifiees.set(e.id, { ...e, lignes: e.lignes.map((o, i) => (i === l.index ? { ...o, compte: d.vers } : o)) });
    }
    if (aCorriger.length * 2 > LIGNES_MAX) throw new Error(`${LIGNES_MAX / 2} lignes validées au maximum par réimputation.`);
    for (const e of modifiees.values()) this.poser(e);
    if (aCorriger.length === 0) return { modifiees: [...modifiees.values()], od: null };
    const od = this.enregistrer(
      {
        id: d.od.id,
        journal: d.od.journal,
        date: d.od.date,
        ordre: 0,
        piece: '',
        libelle: d.od.libelle,
        lignes: lignesDeCorrection(aCorriger, d.vers, d.od.libelle),
        statut: 'brouillard',
        numero: '',
        creePar: d.par,
        creeLe: d.le,
        validePar: '',
        valideLe: '',
        corrige: aCorriger.map((l) => cleLigne(l.ecritureId, l.index)),
      },
      x,
      { valider: d.od.valider ? { par: d.par, le: d.le } : undefined },
    );
    return { modifiees: [...modifiees.values()], od };
  }

  /** To call before writing: a month that is too big would be refused by the server. */
  verifierTaille() {
    let total = 0;
    for (const m of this.modifies) {
      const octets = (this.mois.get(m) ?? []).reduce((n, e) => n + tailleEcriture(e), 0);
      if (octets > MOIS_OCTETS_MAX) {
        const [a, mm] = m.split('-');
        throw new Error(`Trop d’écritures en ${mm}/${a} : ce mois dépasse la taille maximale (environ 1 500 pièces). Rien n’a été enregistré.`);
      }
      total += octets;
    }
    if (total > TOTAL_OCTETS_MAX) throw new Error('Ce fichier est trop volumineux pour un seul import. Importez-le année par année. Rien n’a été enregistré.');
  }
}
