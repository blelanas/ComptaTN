import clsx from 'clsx';
import { Check, Copy, Delete, ListTree, NotebookTabs, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal, useToast } from '@/components/ui';
import { calculer, formatResultat } from '@/lib/calcul';
import { BOUTONS } from './ActionsPanel';
import { useEtapes } from './etapes';

interface DialogueProps {
  open: boolean;
  onClose: () => void;
}

const TOUCHES = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', ',', '%', '+'];

export function Calculatrice({ open, onClose }: DialogueProps) {
  const [texte, setTexte] = useState('');
  const toast = useToast();
  const resultat = calculer(texte);
  const affiche = resultat === null ? null : formatResultat(resultat);

  const egal = () => affiche && setTexte(affiche);
  const copier = async () => {
    if (!affiche) return;
    try {
      await navigator.clipboard.writeText(affiche);
      toast(`${affiche} copié`);
    } catch {
      toast('Copie impossible dans ce navigateur.', 'danger');
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Calculatrice" size="sm">
      <input
        autoFocus
        className="input num h-12 text-right text-lg"
        aria-label="Calcul"
        placeholder="1000 + 19 %"
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === '=') {
            e.preventDefault();
            egal();
          }
        }}
      />
      <div className="panel-deep mt-3 flex min-h-20 items-center justify-between gap-3 rounded-2xl px-4 text-white" aria-live="polite">
        <button
          type="button"
          className="grid size-11 shrink-0 place-items-center rounded-[10px] hover:bg-white/10 disabled:opacity-40"
          aria-label="Copier le résultat"
          title="Copier le résultat"
          disabled={!affiche}
          onClick={() => void copier()}
        >
          <Copy className="size-5" />
        </button>
        <span className="num min-w-0 truncate font-title text-[28px] text-accent-500">{affiche ?? '0,000'}</span>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2">
        <button type="button" className="btn btn-secondary col-span-2 h-12" onClick={() => setTexte('')}>
          Effacer
        </button>
        <button type="button" className="btn btn-secondary h-12" aria-label="Corriger" onClick={() => setTexte((t) => t.slice(0, -1))}>
          <Delete className="size-5" />
        </button>
        <button type="button" className="btn btn-accent h-12 text-lg" aria-label="Égal" onClick={egal}>
          =
        </button>
        {TOUCHES.map((t) => (
          <button
            key={t}
            type="button"
            className={clsx('btn h-12 text-lg', /[\d,]/.test(t) ? 'btn-secondary' : 'bg-brand-50 text-brand-700 hover:bg-brand-100')}
            onClick={() => setTexte((x) => x + t)}
          >
            {t}
          </button>
        ))}
      </div>
    </Modal>
  );
}

const AUTRES = [
  ['Rechercher une page ou un compte', 'Ctrl K'],
  ['Valider la pièce (Saisie de journaux)', 'Ctrl Entrée'],
  ['Enregistrer le brouillard (Saisie de journaux)', 'Ctrl S'],
];

export function RaccourcisClavier({ open, onClose }: DialogueProps) {
  const rows = [...BOUTONS.map((b) => [b.label, b.touche]), ...AUTRES];
  return (
    <Modal open={open} onClose={onClose} title="Raccourcis clavier" description="Les mêmes touches sur toutes les pages." size="sm">
      <dl className="divide-y divide-line">
        {rows.map(([label, touche]) => (
          <div key={label} className="flex min-h-10 items-center justify-between gap-4 py-1.5">
            <dt>{label}</dt>
            <dd className="kbd shrink-0">{touche}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

export function PremiersPas({ open, onClose }: DialogueProps) {
  const etapes = useEtapes();
  return (
    <Modal open={open} onClose={onClose} title="Premiers pas" description="Quatre étapes pour commencer avec cette société.">
      <ol className="space-y-2.5">
        {etapes.map((e, i) => (
          <li key={e.titre} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line p-4">
            <span
              className={clsx(
                'grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold',
                e.fait ? 'bg-success-50 text-success-600' : 'bg-brand-100 text-brand-800',
              )}
            >
              {e.fait ? <Check className="size-4" aria-label="Fait" /> : i + 1}
            </span>
            <span className="min-w-[12rem] flex-1">
              <span className="block font-semibold">{e.titre}</span>
              <span className="block text-sm text-muted">{e.texte}</span>
            </span>
            <Link to={e.to} className="btn btn-secondary" onClick={onClose}>
              {e.cta}
            </Link>
          </li>
        ))}
      </ol>
    </Modal>
  );
}

const IMPORTS = [
  {
    path: '/app/saisie/importer',
    icon: NotebookTabs,
    titre: 'Des journaux',
    texte: 'Achats, ventes, banque, caisse et OD, depuis Excel ou CSV.',
  },
  {
    path: '/app/comptabilite/importer-balance',
    icon: Wallet,
    titre: 'La balance précédente',
    texte: 'Les soldes de clôture d’une année deviennent la balance d’ouverture de la suivante.',
  },
  {
    path: '/app/comptabilite/plan-comptable',
    icon: ListTree,
    titre: 'Un plan comptable',
    texte: 'Fichier CSV avec le numéro et le libellé de chaque compte.',
    /** Opens the file dialog of the page at once. */
    direct: true,
  },
];

export function ChoixImport({ open, onClose, onChoix }: DialogueProps & { onChoix: (path: string, direct: boolean) => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Que voulez-vous importer ?">
      <div className="space-y-2.5">
        {IMPORTS.map((i) => (
          <button
            key={i.path}
            type="button"
            className="flex w-full items-center gap-4 rounded-xl border border-line p-4 text-left hover:border-brand-400 hover:bg-brand-50"
            onClick={() => onChoix(i.path, Boolean(i.direct))}
          >
            <span className="tile-icon grid size-11 shrink-0 place-items-center rounded-xl">
              <i.icon className="size-5" />
            </span>
            <span>
              <span className="block font-semibold">{i.titre}</span>
              <span className="block text-sm text-muted">{i.texte}</span>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
