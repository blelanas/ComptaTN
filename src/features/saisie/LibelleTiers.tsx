import clsx from 'clsx';
import { UserPlus } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Tiers } from '@/features/tiers/model';
import type { JournalType } from './journaux';
import { placerListe } from './shared';
import { completerLibelle, nomDansLibelle, tiersProposes } from './suggestions';

const NOM_TYPE: Record<Tiers['type'], string> = { client: 'client', fournisseur: 'fournisseur' };

/** Whose names are suggested in the label of an entry. */
export function typesDeTiers(journal: JournalType): Tiers['type'][] {
  if (journal === 'achats') return ['fournisseur'];
  if (journal === 'ventes') return ['client'];
  return journal === 'banque' || journal === 'caisse' ? ['client', 'fournisseur'] : [];
}

/** Label of an entry: typing a name suggests the fournisseurs or clients; choosing one fills in its account. */
export function LibelleTiers({
  value,
  onChange,
  tiers,
  types,
  onTiers,
  onCreer,
  disabled,
  placeholder,
}: {
  value: string;
  onChange: (libelle: string) => void;
  tiers: Tiers[];
  types: Tiers['type'][];
  onTiers: (t: Tiers, libelle: string) => void;
  onCreer: (type: Tiers['type'], nom: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const possibles = useMemo(() => tiers.filter((t) => t.actif && types.includes(t.type)), [tiers, types]);
  const proposes = useMemo(() => (open ? tiersProposes(value, possibles) : []), [open, value, possibles]);
  const nom = nomDansLibelle(value);
  const creables = nom.length >= 3 && !proposes.some((p) => p.exact) ? types : [];
  const total = proposes.length + creables.length;
  const visible = open && !disabled && total > 0 && rect !== null;

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => setRect(ref.current?.getBoundingClientRect() ?? null);
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  const choisir = (i: number) => {
    setOpen(false);
    const p = proposes[i];
    if (p) onTiers(p.tiers, completerLibelle(value, p));
    else onCreer(creables[i - proposes.length], nom);
  };

  const option = (i: number) => ({
    id: `${id}-${i}`,
    role: 'option',
    'aria-selected': i === active,
    className: clsx('flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5 text-sm', i === active ? 'bg-brand-50 text-brand-800' : 'hover:bg-paper'),
    onMouseEnter: () => setActive(i),
    onClick: () => choisir(i),
  });

  return (
    <>
      <input
        ref={ref}
        className="input"
        role="combobox"
        aria-expanded={visible}
        aria-controls={visible ? id : undefined}
        aria-activedescendant={visible ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(types.length > 0 && e.target.value.trim().length >= 2);
          setActive(0);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (!visible) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : total - 1)) % total);
          } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            choisir(active);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {visible &&
        createPortal(
          <ul
            id={id}
            role="listbox"
            aria-label="Tiers proposés"
            className="fixed z-[70] overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-pop"
            style={placerListe(rect, 300)}
            onMouseDown={(e) => e.preventDefault()}
          >
            {proposes.map(({ tiers: t }, i) => (
              <li key={t.id} {...option(i)}>
                <span className="truncate font-medium">{t.nom}</span>
                <span className="ml-auto shrink-0 text-xs text-muted">
                  {types.length > 1 && (t.type === 'client' ? 'Client ' : 'Fournisseur ')}
                  <span className="font-mono">{t.compte}</span>
                </span>
              </li>
            ))}
            {creables.map((type, k) => (
              <li key={type} {...option(proposes.length + k)}>
                <UserPlus className="size-4 shrink-0 text-brand-700" />
                <span className="truncate font-semibold text-brand-700">
                  Créer le {NOM_TYPE[type]} « {nom} »
                </span>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  );
}
