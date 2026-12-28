import clsx from 'clsx';
import { FileDown, FileUp, FolderOpen, Plus, Printer, StickyNote, Trash2, X, type LucideIcon } from 'lucide-react';
import type { ActionId } from './actions';

export type BoutonId = 'fermer' | 'notes' | ActionId;

/** Same buttons, same order, same keys on every page. */
export const BOUTONS: { id: BoutonId; label: string; icon: LucideIcon; touche: string; key: string }[] = [
  { id: 'fermer', label: 'Fermer', icon: X, touche: 'Échap', key: 'Escape' },
  { id: 'ouvrir', label: 'Ouvrir', icon: FolderOpen, touche: 'F4', key: 'F4' },
  { id: 'ajouter', label: 'Ajouter', icon: Plus, touche: 'F2', key: 'F2' },
  { id: 'supprimer', label: 'Supprimer', icon: Trash2, touche: 'Suppr', key: 'Delete' },
  { id: 'notes', label: 'Notes', icon: StickyNote, touche: 'F6', key: 'F6' },
  // Ctrl P is the browser's own print shortcut: nothing to intercept.
  { id: 'imprimer', label: 'Imprimer', icon: Printer, touche: 'Ctrl P', key: '' },
  { id: 'importer', label: 'Importer', icon: FileUp, touche: 'F8', key: 'F8' },
  { id: 'exporter', label: 'Exporter', icon: FileDown, touche: 'F9', key: 'F9' },
];

export interface EtatBouton {
  actif: boolean;
  titre: string;
  /** Small dot: this page has a note. */
  point?: boolean;
}

export function ActionsPanel({ etats, onRun }: { etats: Record<BoutonId, EtatBouton>; onRun: (id: BoutonId) => void }) {
  return (
    <div
      role="group"
      aria-label="Actions de la page"
      className="flex shrink-0 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5 [scrollbar-width:none] xl:flex-col"
    >
      {BOUTONS.map((b) => {
        const e = etats[b.id];
        return (
          <button
            key={b.id}
            type="button"
            disabled={!e.actif}
            title={`${e.titre} (${b.touche})`}
            onClick={() => onRun(b.id)}
            className={clsx(
              'relative flex h-11 shrink-0 items-center gap-2 rounded-[10px] px-3 text-[15px] font-semibold transition-colors xl:gap-3 xl:px-2.5 xl:text-base',
              e.actif ? 'text-ink hover:bg-brand-50' : 'cursor-default text-faint',
            )}
          >
            <span className="relative">
              <b.icon className={clsx('size-5', e.actif ? 'text-brand-600' : 'opacity-60')} strokeWidth={1.9} />
              {e.point && <span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-accent-500 ring-2 ring-surface" />}
            </span>
            <span className="flex-1 text-left">
              {b.label}
              {e.point && <span className="sr-only"> (une note existe)</span>}
            </span>
            <span className="hidden text-[13px] font-medium text-muted xl:inline">{b.touche}</span>
          </button>
        );
      })}
    </div>
  );
}
