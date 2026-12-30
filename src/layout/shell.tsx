import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Commande } from '@/lib/navigation';

/** What the pages can ask the frame around them. */
interface ShellContextValue {
  executer: (commande: Commande) => void;
  /** Runs now, or after confirmation when it would lose something not saved. */
  proteger: (run: () => void) => void;
  /** The user asked for another journal while entries of this one are not validated: the entry page answers. */
  changementJournal: { continuer: () => void; rester: () => void } | null;
  /** Place under the action buttons where a page puts its totals or filters. */
  aside: HTMLElement | null;
}

export const ShellContext = createContext<ShellContextValue>({ executer: () => {}, proteger: (run) => run(), changementJournal: null, aside: null });

export const useShell = () => useContext(ShellContext);

/** Shows its content under the action buttons (right column). */
export function PageAside({ children }: { children: ReactNode }) {
  const { aside } = useShell();
  return aside ? createPortal(children, aside) : null;
}
