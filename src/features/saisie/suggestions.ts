/** Names of tiers suggested while typing the label of an entry. Pure, covered by suggestions.test.ts. */
import { normalize } from '@/features/plan-comptable/accounts';
import type { Tiers } from '@/features/tiers/model';
import { emptyLigne, type LigneEcriture } from './ecritures';

export interface Proposition {
  tiers: Tiers;
  /** Where the typed name starts in the label. */
  debut: number;
  /** The whole name is already typed. */
  exact: boolean;
}

/** Words that open a label and are not part of a name. */
const DEBUT = /^(facture|fact|avoir|r[èe]glement|paiement|encaissement|d[ée]caissement|virement|ch[èe]que|achat|vente)s?(\s+(de|du|des|chez|à|a|n°\s*\S+))*\s+/i;

/** Words of a label, with their place in it. */
const mots = (texte: string) => [...texte.matchAll(/\S+/g)].map((m) => m.index);

/** « Facture Sahel » → « Sahel »: the name to give to a new tiers. */
export const nomDansLibelle = (libelle: string): string => libelle.trimStart().replace(DEBUT, '').trim();

/**
 * Tiers whose name matches the end of the label: « Sah », « Facture Sahel » and
 * « Règlement équip » all find « Sahel Équipements ». The longest match comes first.
 */
export function tiersProposes(libelle: string, tiers: Tiers[], limite = 30): Proposition[] {
  const debuts = mots(libelle).map((debut) => ({ debut, fin: normalize(libelle.slice(debut).trim()) }));
  const out: (Proposition & { rang: number })[] = [];
  for (const t of tiers) {
    const nom = normalize(t.nom);
    const trouve = debuts.find(({ fin }) => fin.length >= 2 && (nom.startsWith(fin) || nom.includes(` ${fin}`)));
    if (trouve) out.push({ tiers: t, debut: trouve.debut, exact: nom === trouve.fin, rang: trouve.debut * 2 + (nom.startsWith(trouve.fin) ? 0 : 1) });
  }
  return out
    .sort((a, b) => a.rang - b.rang || a.tiers.nom.localeCompare(b.tiers.nom, 'fr'))
    .slice(0, limite)
    .map(({ tiers: t, debut, exact }) => ({ tiers: t, debut, exact }));
}

/**
 * Puts the account of the chosen tiers on its line: the line of the tiers chosen before,
 * else a line already meant for this kind of tiers, else the first free one.
 */
export function placerTiers(lignes: LigneEcriture[], tiers: Pick<Tiers, 'type' | 'compte'>, avant?: Pick<Tiers, 'compte'> | null): LigneEcriture[] {
  const collectif = tiers.type === 'client' ? '411' : '401';
  let i = avant ? lignes.findIndex((l) => l.compte === avant.compte) : -1;
  if (i < 0) i = lignes.findIndex((l) => l.compte.startsWith(collectif));
  if (i < 0) i = lignes.findIndex((l) => !l.compte);
  return i < 0 ? [...lignes, { ...emptyLigne(), compte: tiers.compte }] : lignes.map((l, k) => (k === i ? { ...l, compte: tiers.compte } : l));
}

/** Line of the client or supplier in an entry already saved: only when there is a single one. */
export function ligneDeTiers(lignes: LigneEcriture[]): LigneEcriture | null {
  const trouvees = lignes.filter((l) => /^4[01]1/.test(l.compte));
  return trouvees.length === 1 ? trouvees[0] : null;
}

/** Keeps what was typed before the name, and writes the name in full. */
export const completerLibelle = (libelle: string, p: Pick<Proposition, 'tiers' | 'debut'>): string => libelle.slice(0, p.debut) + p.tiers.nom;
