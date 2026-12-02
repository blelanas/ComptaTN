import clsx from 'clsx';
import { Check, Cloud, CloudOff } from 'lucide-react';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { MOUVEMENT_LENGTH, normalize } from '@/features/plan-comptable/accounts';
import { usePlanComptable } from '@/features/plan-comptable/store';
import { useCompta } from './store';

/** Loading skeleton / error screen shared by the accounting pages. */
export function ComptaGate({ title, children }: { title: string; children: ReactNode }) {
  const plan = usePlanComptable();
  const compta = useCompta();
  if (plan.status === 'loading' || compta.status === 'loading') {
    return (
      <div className="rounded-2xl border border-line bg-surface p-6" aria-busy="true">
        <p className="mb-5 text-xl font-extrabold">{title}</p>
        <div className="space-y-3">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="h-5 animate-pulse rounded bg-ink/[0.06]" style={{ width: `${92 - (i % 4) * 12}%` }} />
          ))}
        </div>
      </div>
    );
  }
  if (plan.status === 'error' || compta.status === 'error') {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-surface p-10 text-center">
        <CloudOff className="size-8 text-danger-600" />
        <p className="font-semibold">Impossible de charger les données</p>
        <p className="text-sm text-muted">{plan.loadError ?? compta.loadError}</p>
        <button
          className="btn btn-primary mt-2"
          onClick={() => {
            if (plan.status === 'error') plan.retry();
            if (compta.status === 'error') compta.retry();
          }}
        >
          Réessayer
        </button>
      </div>
    );
  }
  return <>{children}</>;
}

/** Background-save status of journals and tiers. */
export function ComptaSaveIndicator() {
  const { saveStatus, saveError, retry } = useCompta();
  if (saveStatus === 'saving') {
    return (
      <span className="inline-flex items-center gap-1">
        <Cloud className="size-3.5 animate-pulse" /> Enregistrement…
      </span>
    );
  }
  if (saveStatus === 'saved') {
    return (
      <span className="inline-flex items-center gap-1 text-success-600">
        <Check className="size-3.5" /> Enregistré
      </span>
    );
  }
  if (saveStatus === 'error') {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-danger-600" title={saveError ?? undefined}>
        <CloudOff className="size-3.5" /> Non enregistré.{' '}
        <button className="underline underline-offset-2" onClick={retry}>
          Réessayer
        </button>
      </span>
    );
  }
  return null;
}

/** Label + control + error message. */
export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={clsx('block', className)}>
      <span className="label">
        {label}
        {hint && <span className="ml-1 font-normal text-faint">{hint}</span>}
      </span>
      {children}
      {error && <span className="mt-1 block text-xs font-medium text-danger-600">{error}</span>}
    </label>
  );
}

// ───────────────────────────── Account picker ─────────────────────────────

interface Option {
  numero: string;
  libelle: string;
  /** Tiers name when the account belongs to a customer or supplier. */
  tiers?: string;
}

export interface AccountPickerHandle {
  focus: () => void;
}

/**
 * Text field for an 8-digit account. Typing a number prefix, a label or a
 * customer / supplier name lists matching open accounts; ↑ ↓ Entrée choose.
 */
export const AccountPicker = forwardRef<
  AccountPickerHandle,
  {
    value: string;
    onChange: (numero: string) => void;
    /** Called after a choice with Entrée / click (to move to the next field). */
    onPicked?: (numero: string) => void;
    invalid?: boolean;
    placeholder?: string;
    className?: string;
    /** Only accounts starting with one of these prefixes (e.g. ['53', '54']). */
    prefixes?: string[];
    ariaLabel?: string;
  }
>(function AccountPicker({ value, onChange, onPicked, invalid, placeholder, className, prefixes, ariaLabel }, ref) {
  const { accounts } = usePlanComptable();
  const { tiers } = useCompta();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Latest value, read by the delayed blur (its closure would be stale).
  const valueRef = useRef(value);
  valueRef.current = value;

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }), []);
  useEffect(() => setText(value), [value]);

  const options = useMemo<Option[]>(() => {
    const tiersByCompte = new Map(tiers.map((t) => [t.compte, t.nom]));
    return accounts
      .filter((a) => a.actif && a.numero.length === MOUVEMENT_LENGTH)
      .filter((a) => !prefixes || prefixes.some((p) => a.numero.startsWith(p)))
      .map((a) => ({ numero: a.numero, libelle: a.libelle, tiers: tiersByCompte.get(a.numero) }));
  }, [accounts, tiers, prefixes]);

  const matches = useMemo(() => {
    const q = normalize(text.trim());
    if (!q) return options.slice(0, 50);
    const digits = /^\d+$/.test(q);
    return options
      .filter((o) =>
        digits ? o.numero.startsWith(q) : normalize(`${o.libelle} ${o.tiers ?? ''}`).includes(q) || o.numero.startsWith(q),
      )
      .slice(0, 50);
  }, [options, text]);

  const libelle = options.find((o) => o.numero === value);

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => setRect(inputRef.current?.getBoundingClientRect() ?? null);
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  const pick = (o: Option) => {
    valueRef.current = o.numero;
    setText(o.numero);
    onChange(o.numero);
    setOpen(false);
    onPicked?.(o.numero);
  };

  const commitTyped = () => {
    const t = (inputRef.current?.value ?? text).trim();
    const current = valueRef.current;
    if (t === current) return;
    // A full number typed by hand is kept as is (validation tells if it is unknown).
    if (/^\d+$/.test(t) || t === '') onChange(t);
    else if (matches[0]) onChange(matches[0].numero);
    else setText(current);
  };

  return (
    <>
      <input
        ref={inputRef}
        value={text}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        title={libelle ? `${libelle.numero} · ${libelle.tiers ?? libelle.libelle}` : undefined}
        placeholder={placeholder}
        autoComplete="off"
        className={clsx('input font-mono', invalid && 'border-danger-600 focus:border-danger-600', className)}
        onFocus={(e) => {
          e.currentTarget.select();
          setOpen(true);
          setActive(0);
        }}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => {
          // Let a click on an option land first.
          setTimeout(() => {
            setOpen(false);
            commitTyped();
          }, 120);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, matches.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && open && matches[active]) {
            e.preventDefault();
            pick(matches[active]);
          } else if (e.key === 'Escape' && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {open &&
        rect &&
        createPortal(
          <ul
            role="listbox"
            className="fixed z-[70] max-h-72 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-pop"
            style={{ top: rect.bottom + 4, left: rect.left, width: Math.max(rect.width, 340) }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {matches.length === 0 && <li className="px-3 py-2 text-sm text-muted">Aucun compte de mouvement trouvé.</li>}
            {matches.map((o, i) => (
              <li
                key={o.numero}
                role="option"
                aria-selected={i === active}
                className={clsx(
                  'flex cursor-pointer items-baseline gap-3 rounded-lg px-3 py-1.5 text-sm',
                  i === active ? 'bg-brand-50 text-brand-800' : 'hover:bg-paper',
                )}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o)}
              >
                <span className="font-mono text-[13px] font-semibold">{o.numero}</span>
                <span className="truncate">{o.tiers ?? o.libelle}</span>
                {o.tiers && <span className="ml-auto shrink-0 text-[11px] text-faint">Tiers</span>}
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  );
});

/** Libellé of an account (or of its tiers), for display next to a number. */
export function useAccountLabel() {
  const { accounts } = usePlanComptable();
  const { tiers } = useCompta();
  return useMemo(() => {
    const map = new Map(accounts.map((a) => [a.numero, a.libelle]));
    for (const t of tiers) map.set(t.compte, t.nom);
    return (numero: string) => map.get(numero) ?? '';
  }, [accounts, tiers]);
}
