import clsx from 'clsx';
import { Link, useLocation } from 'react-router-dom';
import { estActif, RACCOURCIS, type Commande } from '@/lib/navigation';

/** Left side of the reversed L; a strip to slide with the finger on small screens. */
export function Rail({ onCommande }: { onCommande: (c: Commande) => void }) {
  const { pathname, search } = useLocation();
  return (
    <nav
      aria-label="Raccourcis"
      className="frame-rail flex shrink-0 gap-0.5 overflow-x-auto p-2 [scrollbar-width:none] lg:sticky lg:top-[60px] lg:h-[calc(100dvh-60px)] lg:w-[104px] lg:flex-col lg:overflow-y-auto print:hidden"
    >
      {RACCOURCIS.map((r) => {
        const active = Boolean(r.to && estActif(r.to, pathname, search));
        const cls = clsx(
          'flex h-[60px] min-w-[76px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl text-sm font-semibold leading-none transition-colors lg:h-16 lg:min-h-[46px] lg:min-w-0 lg:shrink',
          active ? 'bg-accent-500 text-brand-950' : 'text-white hover:bg-white/10',
        );
        const content = (
          <>
            <r.icon className="size-[22px] shrink-0" strokeWidth={1.8} />
            {r.label}
          </>
        );
        return r.to ? (
          <Link key={r.label} to={r.to} className={cls} aria-current={active ? 'page' : undefined}>
            {content}
          </Link>
        ) : (
          <button key={r.label} type="button" className={cls} onClick={() => onCommande(r.commande!)}>
            {content}
          </button>
        );
      })}
    </nav>
  );
}
