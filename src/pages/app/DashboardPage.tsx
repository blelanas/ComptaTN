import clsx from 'clsx';
import { BookOpen, Landmark, ListTree, ReceiptText, Scale, ShoppingBag, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/ui';
import { moisDe, soldeDesComptes, totaux } from '@/features/saisie/ecritures';
import type { JournalType } from '@/features/saisie/journaux';
import { useCompta } from '@/features/saisie/store';
import { formatDate } from '@/features/societes/model';
import { usePageActions } from '@/layout/actions';
import { useEtapes } from '@/layout/etapes';
import { PageAside, useShell } from '@/layout/shell';
import { useCompany } from '@/lib/company';
import { formatMontant } from '@/lib/money';

export default function DashboardPage() {
  const { company, exercice, lectureSeule } = useCompany();
  const { executer } = useShell();
  const compta = useCompta();
  usePageActions({ ouvrir: { run: () => executer('societes'), titre: 'Ouvrir une société' } });

  /** Entry page, on the first open journal of that kind. */
  const saisie = (type: JournalType) => {
    const j = compta.journaux.find((x) => x.type === type && x.actif);
    return j ? `/app/saisie?journal=${encodeURIComponent(j.code)}` : '/app/saisie';
  };

  return (
    <>
      <PageHeader
        title="Que voulez-vous faire ?"
        description={`${company.raisonSociale}, exercice du ${formatDate(exercice.debut)} au ${formatDate(exercice.fin)}`}
      />
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
        <Tuile to={saisie('achats')} icon={ShoppingBag} titre={lectureSeule ? 'Voir les achats' : 'Saisir un achat'} texte="Facture fournisseur, hors taxe" />
        <Tuile to={saisie('ventes')} icon={ReceiptText} titre={lectureSeule ? 'Voir les ventes' : 'Saisir une vente'} texte="Facture client, hors taxe" />
        <Tuile to={saisie('banque')} icon={Landmark} titre={lectureSeule ? 'Voir les règlements' : 'Saisir un règlement'} texte="Banque ou caisse" />
        <Tuile to="/app/comptabilite/balance" icon={Scale} titre="Voir la balance" texte="Soldes de tous les comptes" />
        <Tuile to="/app/comptabilite/plan-comptable" icon={ListTree} titre="Chercher un compte" texte="Plan comptable SCE" />
        <Tuile to="/app/comptabilite/grand-livre" icon={BookOpen} titre="Consulter un compte" texte="Grand livre détaillé" />
      </div>
      <div className="mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Resultat />
        <DernieresPieces />
      </div>
      {!lectureSeule && <ATerminer />}
    </>
  );
}

function Tuile({ to, icon: Icon, titre, texte }: { to: string; icon: LucideIcon; titre: string; texte: string }) {
  return (
    <Link
      to={to}
      className="flex min-h-[104px] items-center gap-[18px] rounded-[18px] border border-line bg-surface px-5 py-4 transition-colors hover:border-brand-400"
    >
      <span className="tile-icon grid size-14 shrink-0 place-items-center rounded-[17px]">
        <Icon className="size-[26px]" strokeWidth={1.8} />
      </span>
      <span>
        <strong className="block font-title text-lg font-medium leading-snug">{titre}</strong>
        <span className="text-[15px] text-muted">{texte}</span>
      </span>
    </Link>
  );
}

/** Result, and the four balances people look at first. */
function Resultat() {
  const { soldes, ecritures, status } = useCompta();
  const vide = status !== 'ready' || ecritures.length === 0;
  const s = (...prefixes: string[]) => soldeDesComptes(soldes, prefixes);
  const produits = -s('7');
  const charges = s('6');
  const tva = -s('4365', '4366', '4367', '4368');
  const max = Math.max(produits, charges, 1);
  const montant = (v: number) => (vide ? '—' : formatMontant(v));

  return (
    <section className="panel-deep rounded-[18px] px-6 pb-3.5 pt-5 text-white">
      <h2 className="text-[19px] font-medium">Résultat provisoire</h2>
      <p className="mt-1 truncate font-title text-[34px] font-medium leading-tight tracking-tight text-accent-500 sm:text-[42px]">
        <span className="num">{montant(produits - charges)}</span> <span className="text-lg tracking-normal">TND</span>
      </p>
      <p className="text-sm text-white/75">{vide ? 'Il s’affichera dès la première pièce.' : 'Brouillards compris.'}</p>

      <div className="mt-4 space-y-3">
        {(
          [
            ['Produits', produits, 'bg-accent-500'],
            ['Charges', charges, 'bg-white/60'],
          ] as const
        ).map(([label, value, color]) => (
          <div key={label}>
            <div className="flex justify-between gap-3">
              <span>{label}</span>
              <span className="num font-semibold">{montant(value)}</span>
            </div>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/15">
              <div className={clsx('h-full rounded-full', color)} style={{ width: `${vide ? 0 : Math.max(0, (value / max) * 100)}%` }} />
            </div>
          </div>
        ))}
      </div>

      <dl className="mt-3 divide-y divide-white/20 text-[17px]">
        {(
          [
            ['Banque et caisse', s('53', '54')],
            ['À recevoir des clients', s('41')],
            ['À payer aux fournisseurs', -s('40')],
            tva < 0 ? ['Crédit de TVA', -tva] : ['TVA à payer', tva],
          ] as [string, number][]
        ).map(([label, value]) => (
          <div key={label} className="flex min-h-11 items-center justify-between gap-3">
            <dt>{label}</dt>
            <dd className="num font-semibold">{montant(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function DernieresPieces() {
  const { lectureSeule } = useCompany();
  const { ecritures, status, retry } = useCompta();
  const pret = status === 'ready';
  const last = (pret ? [...ecritures] : []).sort((a, b) => b.date.localeCompare(a.date) || (b.creeLe ?? '').localeCompare(a.creeLe ?? '')).slice(0, 6);
  return (
    <section className="rounded-[18px] border border-line bg-surface px-[22px] pb-3 pt-5">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="text-[19px] font-medium">Dernières pièces</h2>
        {last.length > 0 && (
          <Link to="/app/saisie/ecritures" className="font-semibold text-brand-600 underline underline-offset-2 hover:text-brand-700">
            Tout voir
          </Link>
        )}
      </div>
      {!pret ? (
        <div className="py-8 text-center">
          <p className="text-muted">{status === 'error' ? 'Les pièces n’ont pas pu être chargées.' : 'Chargement…'}</p>
          {status === 'error' && (
            <button type="button" className="btn btn-secondary mt-4" onClick={retry}>
              Réessayer
            </button>
          )}
        </div>
      ) : last.length === 0 ? (
        <div className="py-8 text-center">
          <p className="text-muted">Aucune pièce pour cet exercice.</p>
          {!lectureSeule && (
            <Link to="/app/saisie" className="btn btn-accent mt-4">
              Saisir la première pièce
            </Link>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {last.map((e) => (
            <li key={e.id}>
              <Link
                to={`/app/saisie?journal=${encodeURIComponent(e.journal)}&mois=${moisDe(e.date)}&id=${e.id}`}
                className="group flex min-h-[57px] items-center gap-4"
              >
                <span className="num w-11 shrink-0 text-muted">{formatDate(e.date).slice(0, 5)}</span>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate group-hover:text-brand-600">{e.libelle || 'Sans libellé'}</span>
                  <span className="text-sm text-muted">{e.numero || `${e.journal}, brouillard`}</span>
                </span>
                <span className="num font-semibold">{formatMontant(totaux(e.lignes).debit)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The next unfinished first step, one at a time. */
function ATerminer() {
  const { status } = useCompta();
  const etape = useEtapes().find((e) => !e.fait);
  if (!etape || status !== 'ready') return null;
  const carte = (
    <div className="rounded-2xl bg-accent-50 p-4">
      <p className="font-title font-medium text-brand-800">À terminer</p>
      <p className="mt-1.5 font-semibold">{etape.titre}</p>
      <p className="mt-0.5 text-[15px] text-ink-soft">{etape.texte}</p>
      <Link to={etape.to} className="mt-2 inline-flex min-h-9 items-center font-semibold text-brand-600 underline underline-offset-2">
        {etape.cta}
      </Link>
    </div>
  );
  // Under the buttons on a wide screen, at the end of the page on a small one.
  return (
    <>
      <PageAside>
        <div className="hidden xl:block">{carte}</div>
      </PageAside>
      <div className="mt-5 xl:hidden">{carte}</div>
    </>
  );
}
