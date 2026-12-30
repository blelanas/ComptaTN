import clsx from 'clsx';
import { CheckCircle2, Scale, Search, TriangleAlert, Truck, Users, Library } from 'lucide-react';
import { Fragment, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader } from '@/components/ui';
import { normalize } from '@/features/plan-comptable/accounts';
import { ComptaGate } from '@/features/saisie/shared';
import { useCompta } from '@/features/saisie/store';
import { usePageActions } from '@/layout/actions';
import { download } from '@/lib/csv';
import { useCompany } from '@/lib/company';
import { formatMontant } from '@/lib/money';
import { balance, balanceEquilibree, balanceToCsv, mouvementsParCompte, type LigneBalance, type NiveauBalance } from './calculs';
import { Montant, PeriodeFilters, periodeLabel, PrintTitle, TH, useJournauxAN, useLibelles, usePeriode } from './shared';

export default function BalancePage() {
  return (
    <ComptaGate title="Balance">
      <BalanceView />
    </ComptaGate>
  );
}

type TypeBalance = 'generale' | 'clients' | 'fournisseurs';

const TYPES: { id: TypeBalance; label: string; icon: typeof Users; prefix?: string }[] = [
  { id: 'generale', label: 'Balance générale', icon: Library },
  { id: 'clients', label: 'Clients', icon: Users, prefix: '411' },
  { id: 'fournisseurs', label: 'Fournisseurs', icon: Truck, prefix: '401' },
];

const NIVEAUX: { id: NiveauBalance; label: string }[] = [
  { id: 'compte', label: 'Comptes (8 chiffres)' },
  { id: '3', label: 'Sous-classes (3 chiffres)' },
  { id: '2', label: 'Rubriques (2 chiffres)' },
  { id: '1', label: 'Classes' },
];

function BalanceView() {
  const { ecritures } = useCompta();
  const { company, lectureSeule } = useCompany();
  const { periode, params, set, exercice } = usePeriode();
  const journauxAN = useJournauxAN();
  const libelle = useLibelles();
  const navigate = useNavigate();

  const type = (TYPES.find((t) => t.id === params.get('type'))?.id ?? 'generale') as TypeBalance;
  const prefix = TYPES.find((t) => t.id === type)?.prefix;
  const niveau = type === 'generale' ? (NIVEAUX.find((n) => n.id === params.get('niveau'))?.id ?? 'compte') : 'compte';
  const sixColonnes = params.get('colonnes') !== '4';
  const query = params.get('q') ?? '';

  const { du, au, brouillards } = periode;
  const mouvements = useMemo(
    () => mouvementsParCompte(ecritures, { du, au, brouillards }, journauxAN),
    [ecritures, du, au, brouillards, journauxAN],
  );
  const result = useMemo(
    () => balance(mouvements, niveau, libelle, prefix ? (c) => c.startsWith(prefix) && c.length === 8 : undefined),
    [mouvements, niveau, libelle, prefix],
  );

  const q = normalize(query.trim());
  const lignes = q ? result.lignes.filter((l) => l.compte.startsWith(q) || normalize(l.libelle).includes(q)) : result.lignes;
  const equilibree = balanceEquilibree(result.total);
  const showClasses = type === 'generale' && niveau !== '1' && !q;
  const cols = sixColonnes ? 8 : 6;

  const openGrandLivre = (compte: string) => {
    const p = new URLSearchParams({ de: compte, a: compte });
    if (periode.du !== exercice.debut) p.set('du', periode.du);
    if (periode.au !== exercice.fin) p.set('au', periode.au);
    if (!periode.brouillards) p.set('brouillards', '0');
    navigate(`/app/comptabilite/grand-livre?${p}`);
  };

  const row = (l: LigneBalance, kind: 'compte' | 'classe' | 'total') => (
    <tr
      key={`${kind}-${l.compte}`}
      className={clsx(
        kind === 'compte' && 'cursor-pointer transition-colors hover:bg-brand-50/50',
        kind === 'classe' && 'bg-paper font-semibold',
        kind === 'total' && 'font-bold',
      )}
      onClick={kind === 'compte' ? () => openGrandLivre(l.compte) : undefined}
      title={kind === 'compte' ? 'Voir le grand livre' : undefined}
    >
      <td className={clsx('border-b border-line/60 px-3 py-2', kind === 'compte' ? 'font-mono text-[13px] font-semibold' : 'text-[13px] text-muted')}>
        {kind === 'compte' ? l.compte : kind === 'classe' ? `Total classe ${l.compte}` : 'Total général'}
      </td>
      <td className="max-w-[22rem] truncate border-b border-line/60 px-3 py-2">{kind === 'total' ? '' : l.libelle}</td>
      {sixColonnes && (
        <>
          <Montant value={l.ouvDebit} className="border-b border-line/60" strong={kind !== 'compte'} />
          <Montant value={l.ouvCredit} className="border-b border-line/60" strong={kind !== 'compte'} />
        </>
      )}
      <Montant value={l.debit} className="border-b border-line/60" strong={kind !== 'compte'} />
      <Montant value={l.credit} className="border-b border-line/60" strong={kind !== 'compte'} />
      <Montant value={l.soldeDebit} className="border-b border-line/60 text-brand-800" strong />
      <Montant value={l.soldeCredit} className="border-b border-line/60 text-accent-700" strong />
    </tr>
  );

  const title = type === 'generale' ? 'Balance générale' : `Balance ${type === 'clients' ? 'clients' : 'fournisseurs'}`;

  usePageActions({
    ouvrir: { run: () => navigate('/app/comptabilite/grand-livre'), titre: 'Ouvrir le grand livre de tous les comptes' },
    exporter: result.lignes.length > 0 && {
      run: () => download(`balance-${type}-${company.code}-${exercice.annee}.csv`, balanceToCsv(result, sixColonnes)),
      titre: 'Exporter la balance pour Excel',
    },
  });

  return (
    <>
      <PageHeader
        title="Balance"
        description={`Exercice ${exercice.annee} · ${periodeLabel(periode)}`}
      />
      <PrintTitle title={title} periode={periode} />

      <div className="mb-4 flex flex-wrap gap-2 print:hidden" role="tablist">
        {TYPES.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={type === t.id}
            className={clsx(
              'inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors',
              type === t.id ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line bg-surface text-ink-soft hover:border-line-strong',
            )}
            onClick={() => set({ type: t.id === 'generale' ? null : t.id, q: null })}
          >
            <t.icon className="size-4" /> {t.label}
          </button>
        ))}
      </div>

      <div className="card overflow-hidden print:border-0 print:shadow-none">
        <PeriodeFilters>
          {type === 'generale' && (
            <label className="grid gap-1 text-xs font-semibold text-muted">
              Niveau
              <select
                className="input w-56 cursor-pointer"
                value={niveau}
                onChange={(e) => set({ niveau: e.target.value === 'compte' ? null : e.target.value })}
              >
                {NIVEAUX.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="grid gap-1 text-xs font-semibold text-muted">
            Colonnes
            <select className="input w-44 cursor-pointer" value={sixColonnes ? '6' : '4'} onChange={(e) => set({ colonnes: e.target.value === '4' ? '4' : null })}>
              <option value="6">6 (avec à-nouveaux)</option>
              <option value="4">4 (mouvements, soldes)</option>
            </select>
          </label>
        </PeriodeFilters>

        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5 print:hidden">
          <label className="relative min-w-56 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input
              className="input h-9 pl-9"
              placeholder={type === 'generale' ? 'Compte ou libellé…' : 'Nom ou compte…'}
              value={query}
              onChange={(e) => set({ q: e.target.value })}
              aria-label="Rechercher dans la balance"
            />
          </label>
          {result.lignes.length > 0 &&
            (equilibree ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-success-50 px-3 py-1 text-[13px] font-semibold text-success-600">
                <CheckCircle2 className="size-3.5" /> {type === 'generale' ? 'Balance équilibrée' : `${result.lignes.length} compte${result.lignes.length > 1 ? 's' : ''}`}
              </span>
            ) : type === 'generale' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-50 px-3 py-1 text-[13px] font-semibold text-danger-600">
                <TriangleAlert className="size-3.5" /> Écart de {formatMontant(Math.abs(result.total.soldeDebit - result.total.soldeCredit))} : une écriture est déséquilibrée
              </span>
            ) : (
              <span className="text-[13px] text-muted">
                {result.lignes.length} compte{result.lignes.length > 1 ? 's' : ''}
              </span>
            ))}
        </div>

        {lignes.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">
              <Scale className="size-7" />
            </span>
            <p className="font-semibold">{query ? 'Aucun compte ne correspond à la recherche.' : 'Aucun mouvement sur la période.'}</p>
            {ecritures.length === 0 && !lectureSeule && (
              <Link to="/app/saisie" className="btn btn-primary mt-1">
                Saisir une écriture
              </Link>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[860px] text-sm print:min-w-0 print:text-[11px]">
              <thead>
                <tr>
                  <th rowSpan={2} className={clsx(TH, 'w-32 align-bottom')}>
                    Compte
                  </th>
                  <th rowSpan={2} className={clsx(TH, 'align-bottom')}>
                    {type === 'generale' ? 'Libellé' : type === 'clients' ? 'Client' : 'Fournisseur'}
                  </th>
                  {sixColonnes && (
                    <th colSpan={2} className={clsx(TH, 'border-l text-center')}>
                      À nouveau
                    </th>
                  )}
                  <th colSpan={2} className={clsx(TH, 'border-l text-center')}>
                    Mouvements
                  </th>
                  <th colSpan={2} className={clsx(TH, 'border-l text-center')}>
                    Soldes
                  </th>
                </tr>
                <tr>
                  {(sixColonnes ? ['Débit', 'Crédit', 'Débit', 'Crédit'] : ['Débit', 'Crédit']).map((h, i) => (
                    <th key={i} className={clsx(TH, 'text-right', i % 2 === 0 && 'border-l')}>
                      {h}
                    </th>
                  ))}
                  <th className={clsx(TH, 'border-l text-right')}>Débiteur</th>
                  <th className={clsx(TH, 'text-right')}>Créditeur</th>
                </tr>
              </thead>
              <tbody>
                {showClasses
                  ? result.classes.map((c) => (
                      <Fragment key={c.compte}>
                        {lignes.filter((l) => l.compte[0] === c.compte).map((l) => row(l, 'compte'))}
                        {row(c, 'classe')}
                      </Fragment>
                    ))
                  : lignes.map((l) => row(l, 'compte'))}
              </tbody>
              {!q && <tfoot>{row(result.total, 'total')}</tfoot>}
            </table>
          </div>
        )}
      </div>
      {lignes.length > 0 && (
        <p className="mt-3 text-xs text-muted print:hidden">
          Cliquez sur un compte pour ouvrir son grand livre. {cols === 8 ? 'Les à-nouveaux reprennent la balance d’ouverture et les mouvements antérieurs à la période.' : ''}
        </p>
      )}
    </>
  );
}
