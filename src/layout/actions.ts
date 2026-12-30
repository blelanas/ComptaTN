import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * The action buttons are the same on every page (Fermer, Ouvrir, Ajouter…).
 * Each page tells the shell what they do with `usePageActions`; what a page
 * does not declare keeps the shell's default, `false` greys the button out.
 */
export type ActionId = 'ouvrir' | 'ajouter' | 'supprimer' | 'imprimer' | 'importer' | 'exporter';

export interface ActionDef {
  run: () => void;
  /** Says what the button does here (« Ajouter un journal »). */
  titre?: string;
  /** Greyed out here; `titre` says why. */
  inactif?: boolean;
}

export interface PageActionsDef extends Partial<Record<ActionId, ActionDef | false>> {
  /** True while something typed on the page is not saved: closing asks first. */
  modifie?: boolean;
  /** Entry page: entries of the journal wait for their validation, so the page answers before another journal opens. */
  aValider?: boolean;
}

/** What the panel shows: only changes when a button really changes. */
export type ActionsVisibles = Partial<Record<ActionId, { titre?: string; inactif?: boolean } | false>> & { modifie: boolean };

const IDS: ActionId[] = ['ouvrir', 'ajouter', 'supprimer', 'imprimer', 'importer', 'exporter'];

const owners = new Map<object, { path: string; def: PageActionsDef }>();
const listeners = new Set<() => void>();
let visibles: ActionsVisibles = { modifie: false };
let signature = '';
/** Action asked from another page, run once that page is ready. */
let attente: { path: string; id: ActionId } | null = null;

function trouver(id: ActionId): ActionDef | false | undefined {
  let found: ActionDef | false | undefined;
  for (const { def } of owners.values()) if (def[id] !== undefined) found = def[id];
  return found;
}

function refresh() {
  const next: ActionsVisibles = { modifie: [...owners.values()].some((o) => o.def.modifie) };
  for (const id of IDS) {
    const a = trouver(id);
    if (a !== undefined) next[id] = a && { titre: a.titre, inactif: a.inactif };
  }
  const sig = JSON.stringify(next);
  if (sig === signature) return;
  signature = sig;
  visibles = next;
  listeners.forEach((l) => l());
}

/** Declares what the action buttons do on this page (or in this part of it). */
export function usePageActions(def: PageActionsDef) {
  const { pathname } = useLocation();
  const owner = useRef({}).current;
  // Every render: the handlers must see the current state of the page.
  useEffect(() => {
    owners.set(owner, { path: pathname, def });
    refresh();
    const asked = attente;
    const action = asked?.path === pathname ? def[asked.id] : undefined;
    if (asked && action) {
      attente = null;
      setTimeout(() => runPageAction(asked.id), 0);
    }
  });
  useEffect(
    () => () => {
      owners.delete(owner);
      refresh();
    },
    [owner],
  );
}

export function useActionsVisibles(): ActionsVisibles {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => visibles,
  );
}

/** Runs the page's own action. False when the page declares none. */
export function runPageAction(id: ActionId): boolean {
  const a = trouver(id);
  if (!a || a.inactif) return false;
  a.run();
  return true;
}

/** True while something typed on the page is not saved. */
export const estModifie = () => visibles.modifie;

/** True while the entry page holds entries to validate before another journal opens. */
export const resteAValider = () => [...owners.values()].some((o) => o.def.aValider);

/** Forgets an action asked for another page, once the user is somewhere else. */
export function annulerDemande(saufPour?: string) {
  if (attente && attente.path !== saufPour) attente = null;
}

/** Runs an action of another page as soon as that page is shown (the caller navigates). */
export function demanderAction(path: string, id: ActionId) {
  attente = { path, id };
}
