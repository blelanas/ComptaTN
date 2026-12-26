import { ArrowLeft, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePageActions } from '@/layout/actions';
import type { NavItem } from '@/lib/navigation';

export default function ComingSoonPage({ item }: { item: NavItem }) {
  usePageActions({ imprimer: false, importer: false });
  return (
    <div className="max-w-2xl">
      <div className="card p-8 md:p-10">
        <span className="tile-icon grid size-14 place-items-center rounded-2xl">
          <item.icon className="size-6" />
        </span>
        <h1 className="mt-5 text-[28px] font-medium tracking-tight">{item.label}</h1>
        <p className="mt-2 text-muted">{item.description}</p>

        {item.upcoming && (
          <>
            <p className="mt-8 flex items-center gap-2 text-[15px] font-semibold text-accent-600">
              <Sparkles className="size-3.5" /> En préparation
            </p>
            <ul className="mt-3 space-y-2.5">
              {item.upcoming.map((u) => (
                <li key={u} className="flex gap-3 text-sm text-ink-soft">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-500" />
                  {u}
                </li>
              ))}
            </ul>
          </>
        )}

        <Link to="/app" className="btn btn-secondary mt-8">
          <ArrowLeft className="size-4" /> Retour à l’accueil
        </Link>
      </div>
    </div>
  );
}
