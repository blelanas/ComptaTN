/**
 * How entries are changed inside a stored month, shared by the Firestore and
 * local repositories (pure functions, covered by ecritures.test.ts).
 */
import { EcritureVerrouilleeError } from '@/lib/repository';
import { compteurKey, formatNumero, moisDe, ordreDeValidation, type Ecriture } from './ecritures';

export type Compteurs = Record<string, number>;

/** Only known fields, no `undefined` (Firestore refuses it). */
export function toStored(e: Ecriture): Ecriture {
  return {
    id: e.id,
    journal: e.journal,
    date: e.date,
    piece: e.piece,
    libelle: e.libelle,
    lignes: e.lignes.map((l) => ({ compte: l.compte, libelle: l.libelle, debit: l.debit, credit: l.credit })),
    statut: e.statut,
    numero: e.numero ?? '',
    creePar: e.creePar ?? '',
    creeLe: e.creeLe ?? '',
    validePar: e.validePar ?? '',
    valideLe: e.valideLe ?? '',
  };
}

export function fromStored(raw: unknown): Ecriture[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is Ecriture => Boolean(e && typeof e === 'object' && typeof (e as Ecriture).id === 'string'))
    .map((e) => toStored({ ...e, lignes: Array.isArray(e.lignes) ? e.lignes : [] }));
}

/** Adds or replaces a draft in a month. */
export function upsert(list: Ecriture[], ecriture: Ecriture): Ecriture[] {
  const existing = list.find((e) => e.id === ecriture.id);
  if (existing?.statut === 'validee') throw new EcritureVerrouilleeError();
  const stored = toStored(ecriture);
  return existing ? list.map((e) => (e.id === ecriture.id ? stored : e)) : [...list, stored];
}

/** Removes a draft from a month (no-op if it is not there). */
export function remove(list: Ecriture[], id: string): Ecriture[] {
  const existing = list.find((e) => e.id === id);
  if (existing?.statut === 'validee') throw new EcritureVerrouilleeError();
  return list.filter((e) => e.id !== id);
}

/**
 * Validates drafts stored in `byMonth` (changed in place) and moves the counters.
 * Entries no longer found as drafts (deleted or validated by someone else) are skipped.
 */
export function valider(
  byMonth: Map<string, Ecriture[]>,
  compteurs: Compteurs,
  ecritures: Ecriture[],
  annee: number,
  par: string,
  le: string,
): Ecriture[] {
  const validated: Ecriture[] = [];
  for (const wanted of ordreDeValidation(ecritures)) {
    const mois = moisDe(wanted.date);
    const list = byMonth.get(mois) ?? [];
    const current = list.find((e) => e.id === wanted.id);
    if (!current || current.statut !== 'brouillard') continue;
    const key = compteurKey(current.journal, annee);
    const next = (compteurs[key] ?? 0) + 1;
    compteurs[key] = next;
    const done: Ecriture = {
      ...current,
      statut: 'validee',
      numero: formatNumero(current.journal, annee, next),
      validePar: par,
      valideLe: le,
    };
    byMonth.set(
      mois,
      list.map((e) => (e.id === done.id ? done : e)),
    );
    validated.push(done);
  }
  return validated;
}
