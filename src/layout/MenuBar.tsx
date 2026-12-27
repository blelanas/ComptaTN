import clsx from 'clsx';
import { ChevronDown, LogOut, Menu, Moon, Search, Settings, ShieldCheck, Sun, X } from 'lucide-react';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LogoMark, Wordmark } from '@/components/Logo';
import { useFermeture } from '@/components/useFermeture';
import { CompanySwitcher } from '@/features/societes/CompanySwitcher';
import { initials } from '@/features/societes/model';
import { useCompany } from '@/lib/company';
import { MENUS, type Commande, type MenuEntry } from '@/lib/navigation';
import { useCurrentUser } from '@/lib/session';
import { useTheme } from '@/lib/theme';

const ITEM =
  'flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-[15px] hover:bg-brand-50 focus-visible:bg-brand-50 focus-visible:outline-none';

function Entree({
  entry,
  onCommande,
  onDone,
  role,
}: {
  entry: MenuEntry;
  onCommande: (c: Commande) => void;
  onDone: () => void;
  /** Only inside a real dropdown menu. */
  role?: 'menuitem';
}) {
  const cls = clsx(ITEM, entry.soon ? 'text-muted' : 'font-medium text-ink');
  if (entry.to) {
    return (
      <Link role={role} to={entry.to} className={cls} onClick={onDone}>
        {entry.label}
        {entry.soon && <span className="text-[13px] text-faint">bientôt</span>}
      </Link>
    );
  }
  return (
    <button
      role={role}
      type="button"
      className={cls}
      onClick={() => {
        onDone();
        onCommande(entry.commande!);
      }}
    >
      {entry.label}
    </button>
  );
}

/** The dropdown menus (large screens). */
function Menus({ onCommande }: { onCommande: (c: Commande) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const ref = useFermeture(open !== null, () => setOpen(null));

  const focusItem = (which: 'first' | 'last' | 1 | -1) => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const i = which === 'first' ? 0 : which === 'last' || (which === -1 && at < 0) ? items.length - 1 : (at + which + items.length) % items.length;
    items[i]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (open === null) {
        const i = Number((document.activeElement as HTMLElement).dataset.menu ?? 0);
        setOpen(i);
        setTimeout(() => focusItem(e.key === 'ArrowDown' ? 'first' : 'last'), 0);
      } else focusItem(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const from = open ?? Number((document.activeElement as HTMLElement).dataset.menu ?? 0);
      const next = (from + (e.key === 'ArrowRight' ? 1 : -1) + MENUS.length) % MENUS.length;
      if (open !== null) setOpen(next);
      ref.current?.querySelector<HTMLElement>(`[data-menu="${next}"]`)?.focus();
    }
  };

  return (
    <div ref={ref} className="hidden lg:block">
      <nav className="flex items-center gap-0.5" aria-label="Menu principal" onKeyDown={onKeyDown}>
        {MENUS.map((m, i) => (
          <div key={m.label} className="relative">
            <button
              type="button"
              data-menu={i}
              aria-haspopup="menu"
              aria-expanded={open === i}
              className={clsx(
                'h-11 rounded-[10px] px-2.5 text-base font-semibold transition-colors xl:px-3.5',
                open === i ? 'bg-surface text-brand-700' : 'text-white hover:bg-white/10',
              )}
              onClick={() => setOpen(open === i ? null : i)}
              onMouseEnter={() => open !== null && setOpen(i)}
            >
              {m.label}
            </button>
            {open === i && (
              <div role="menu" aria-label={m.label} className="absolute left-0 top-[50px] z-50 w-[268px] rounded-[14px] border border-line bg-surface p-2 text-ink shadow-pop">
                {m.items.map((entry) => (
                  <Entree key={entry.label} role="menuitem" entry={entry} onCommande={onCommande} onDone={() => setOpen(null)} />
                ))}
              </div>
            )}
          </div>
        ))}
      </nav>
    </div>
  );
}

/** The same menus behind one button (phone and tablet). */
function MenuCompact({ onCommande }: { onCommande: (c: Commande) => void }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<string | null>(null);
  const ref = useFermeture(open, () => setOpen(false));
  return (
    <div ref={ref} className="lg:hidden">
      <button
        type="button"
        className="flex h-11 items-center gap-2 rounded-[10px] px-2.5 text-base font-semibold text-white hover:bg-white/10"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />} Menu
      </button>
      {open && (
        <nav
          data-menu-ouvert
          aria-label="Menu principal"
          className="absolute inset-x-2 top-[56px] z-50 max-h-[calc(100dvh-72px)] overflow-y-auto rounded-[14px] border border-line bg-surface p-2 text-ink shadow-pop"
        >
          {MENUS.map((m) => (
            <div key={m.label} className="border-b border-line last:border-0">
              <button
                type="button"
                className="flex min-h-12 w-full items-center justify-between px-3 text-left font-title font-semibold text-ink"
                aria-expanded={group === m.label}
                onClick={() => setGroup(group === m.label ? null : m.label)}
              >
                {m.label}
                <ChevronDown className={clsx('size-4 text-muted transition-transform', group === m.label && 'rotate-180')} />
              </button>
              {group === m.label && (
                <div className="pb-2">
                  {m.items.map((entry) => (
                    <Entree key={entry.label} entry={entry} onCommande={onCommande} onDone={() => setOpen(false)} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>
      )}
    </div>
  );
}

/** Avatar: who is signed in, light / dark, settings, administration, sign out. */
function Compte({ onCommande }: { onCommande: (c: Commande) => void }) {
  const { user, isDemo } = useCurrentUser();
  const { company, isSuperAdmin } = useCompany();
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useFermeture(open, () => setOpen(false));
  const role = isDemo ? 'Mode local' : company.members[user.uid]?.role === 'proprietaire' ? 'Propriétaire' : 'Membre';
  const row = (icon: ReactNode, label: string) => (
    <span className="flex items-center gap-3">
      <span className="text-brand-600 [&>svg]:size-[18px]">{icon}</span> {label}
    </span>
  );
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="grid size-11 place-items-center rounded-full bg-accent-500 font-title text-sm font-semibold text-brand-950 hover:brightness-95"
        aria-label="Mon compte"
        aria-haspopup="menu"
        aria-expanded={open}
        title={user.nom}
        onClick={() => setOpen((o) => !o)}
      >
        {initials(user.nom)}
      </button>
      {open && (
        <div role="menu" aria-label="Mon compte" className="absolute right-0 top-[50px] z-50 w-[272px] rounded-[14px] border border-line bg-surface p-2 text-ink shadow-pop">
          <div className="mb-1 border-b border-line px-3 pb-3 pt-2">
            <p className="truncate font-semibold">{user.nom}</p>
            <p className="truncate text-[13px] text-muted">{user.email}</p>
            <p className="text-[13px] text-muted">{role}</p>
          </div>
          <button role="menuitem" type="button" className={ITEM} onClick={toggle}>
            {row(theme === 'dark' ? <Sun /> : <Moon />, theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre')}
          </button>
          <Link role="menuitem" to="/app/parametres" className={ITEM} onClick={() => setOpen(false)}>
            {row(<Settings />, 'Paramètres')}
          </Link>
          {isSuperAdmin && (
            <Link role="menuitem" to="/admin" className={ITEM}>
              {row(<ShieldCheck />, 'Administration')}
            </Link>
          )}
          <button role="menuitem" type="button" className={ITEM} onClick={() => onCommande('quitter')}>
            {row(<LogOut />, 'Fermer la session')}
          </button>
        </div>
      )}
    </div>
  );
}

/** Top of the reversed L. */
export function MenuBar({
  onCommande,
  societes,
}: {
  onCommande: (c: Commande) => void;
  societes: { open: boolean; setOpen: (open: boolean) => void; creating: boolean; setCreating: (open: boolean) => void };
}) {
  return (
    <header className="sticky top-0 z-40 flex h-[60px] items-center gap-1.5 bg-brand-950 pl-3 pr-3 text-white sm:gap-3 lg:pl-4 lg:pr-5 print:hidden">
      <Link to="/app" aria-label="Raqib, accueil" className="flex shrink-0 items-center gap-2.5 lg:w-[122px]">
        <LogoMark tone="light" className="h-7 w-[33px]" />
        <Wordmark inverted className="hidden text-[22px] sm:block" />
      </Link>
      <Menus onCommande={onCommande} />
      <MenuCompact onCommande={onCommande} />
      <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2">
        <CompanySwitcher {...societes} />
        <button
          type="button"
          className="grid size-11 shrink-0 place-items-center rounded-[10px] hover:bg-white/10"
          aria-label="Rechercher"
          title="Rechercher (Ctrl K)"
          onClick={() => onCommande('rechercher')}
        >
          <Search className="size-5" />
        </button>
        <Compte onCommande={onCommande} />
      </div>
    </header>
  );
}
