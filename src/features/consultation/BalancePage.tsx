import clsx from 'clsx';
import { ArrowRightLeft, CheckCircle2, Download, Library, Printer, Scale, Search, TriangleAlert, Truck, Users } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader } from '@/components/ui';
import { normalize } from '@/features/plan-comptable/accounts';
import { ComptaGate } from '@/features/saisie/shared';
import { useCompta } from '@/features/saisie/store';
import { usePageActions } from '@/layout/actions';
import { download } from '@/lib/csv';
import { useCompany } from '@/lib/company';
import { formatMontant } from '@/lib/money';
import { classeur } from '@/lib/xlsx';
import { balance, balanceEquilibree, balanceFeuille, dansIntervalle, mouvementsParCompte, type LigneBalance, type NiveauBalance } from './calculs';
import { Reimputer } from './Reimputer';
import { Montant, PeriodeFilters, periodeLabel, PrintTitle, useJournauxAN, useLibelles, usePeriode } from './shared';

/** This page keeps the headings it had before the redesign of December 2026. */
const TH = 'border-b border-line bg-paper px-3 py-2.5 text-left text-[11.5px] font-bold uppercase tracking-[0.06em] text-muted';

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
  const { company } = useCompany();
  const { periode, params, set, exercice } = usePeriode();
  const journauxAN = useJournauxAN();
  const libelle = useLibelles();
  const navigate = useNavigate();

  const type = (TYPES.find((t) => t.id === params.get('type'))?.id ?? 'generale') as TypeBalance;
  const prefix = TYPES.find((t) => t.id === type)?.prefix;
  const niveau = type === 'generale' ? (NIVEAUX.find((n) => n.id === params.get('niveau'))?.id ?? 'compte') : 'compte';
  const sixColonnes = params.get('colonnes') !== '4';
  const query = params.get('q') ?? '';
  const de = (params.get('de') ?? '').replace(/\D/g, '');
  const a = (params.get('a') ?? '').replace(/\D/g, '');
  const sansSoldes = params.get('soldes') === '0';
  /** Account to move lines from; '' = to be chosen in the dialog. */
  const [reimputer, setReimputer] = useState<string | null>(null);

  const { du, au, brouillards } = periode;
  const mouvements = useMemo(
    () => mouvementsParCompte(ecritures, { du, au, brouillards }, journauxAN),
    [ecritures, du, au, brouillards, journauxAN],
  );
  const complete = useMemo(
    () => balance(mouvements, niveau, libelle, prefix ? (c) => c.startsWith(prefix) && c.length === 8 : undefined),
    [mouvements, niveau, libelle, prefix],
  );
  const filtree = Boolean(de || a || sansSoldes);
  const result = useMemo(
    () => (filtree ? balance(mouvements, niveau, libelle, (c) => (!prefix || (c.startsWith(prefix) && c.length === 8)) && dansIntervalle(c, de, a), sansSoldes) : complete),
    [filtree, complete, mouvements, niveau, libelle, prefix, de, a, sansSoldes],
  );

  const q = normalize(query.trim());
  const lignes = q ? result.lignes.filter((l) => l.compte.startsWith(q) || normalize(l.libelle).includes(q)) : result.lignes;
  const equilibree = balanceEquilibree(complete.total);
  const showClasses = type === 'generale' && niveau !== '1' && !q;
  const cols = sixColonnes ? 8 : 6;
  /** One line per account: lines can be moved from here. */
  const detail = niveau === 'compte';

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
      <td className={clsx('border-b border-line/60 px-3 py-2', kind === 'compte' ? 'font-mono text-[13px] font-semibold' : 'whitespace-nowrap text-[12.5px] uppercase tracking-wide text-muted')}>
        {kind === 'compte' ? l.compte : kind === 'classe' ? `Total classe ${l.compte}` : filtree ? 'Total affiché' : 'Total général'}
      </td>
      <td className={clsx('max-w-[20rem] border-b border-line/60 px-3 print:max-w-none print:whitespace-normal', kind === 'compte' && detail ? 'py-0.5' : 'truncate py-2')}>
        {kind === 'compte' && detail ? (
          <span className="flex items-center gap-1">
            <span className="min-w-0 flex-1 truncate print:whitespace-normal">{l.libelle}</span>
            <button
              type="button"
              className="-mr-2 grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-brand-100 hover:text-brand-800 print:hidden"
              title="Réimputer des lignes de ce compte"
              aria-label={`Réimputer des lignes du compte ${l.compte}`}
              onClick={(e) => {
                e.stopPropagation();
                setReimputer(l.compte);
              }}
            >
              <ArrowRightLeft className="size-4" />
            </button>
          </span>
        ) : (
          kind !== 'total' && l.libelle
        )}
      </td>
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

  const exporter = () =>
    download(
      `balance-${type}-${company.code}-${exercice.annee}.xlsx`,
      classeur([balanceFeuille(result, sixColonnes, { nom: title, societe: company.raisonSociale, periode: `Exercice ${exercice.annee} · ${periodeLabel(periode)}`, classes: type === 'generale' && niveau !== '1' })]) as BlobPart,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  const rien = result.lignes.length === 0;
  usePageActions({
    ouvrir: { run: () => navigate('/app/comptabilite/grand-livre'), titre: 'Ouvrir le grand livre de tous les comptes' },
    exporter: !rien && { run: exporter, titre: 'Exporter la balance pour Excel' },
  });

  return (
    <>
      <PageHeader
        title="Balance"
        description={`Exercice ${exercice.annee} · ${periodeLabel(periode)}`}
        actions={
          <>
            <button className="btn btn-secondary" disabled={ecritures.length === 0} onClick={() => setReimputer('')}>
              <ArrowRightLeft className="size-4" /> Réimputer
            </button>
            <button className="btn btn-secondary" disabled={rien} onClick={() => window.print()}>
              <Printer className="size-4" /> Imprimer
            </button>
            <button className="btn btn-secondary" disabled={rien} onClick={exporter}>
              <Download className="size-4" /> Exporter (Excel)
            </button>
          </>
        }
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
          {(
            [
              ['de', 'Du compte', de, '4'],
              ['a', 'Au compte', a, '5'],
            ] as const
          ).map(([cle, label, valeur, exemple]) => (
            <label key={cle} className="grid gap-1 text-xs font-semibold text-muted">
              {label}
              <input
                className="input w-28 font-mono"
                inputMode="numeric"
                placeholder={exemple}
                value={valeur}
                onChange={(e) => set({ [cle]: e.target.value.replace(/\D/g, '').slice(0, 8) || null })}
              />
            </label>
          ))}
          <label className="flex h-10 cursor-pointer items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-[var(--color-brand-600)]" checked={sansSoldes} onChange={(e) => set({ soldes: e.target.checked ? '0' : null })} />
            Masquer les comptes soldés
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
                <TriangleAlert className="size-3.5" /> Écart de {formatMontant(Math.abs(complete.total.soldeDebit - complete.total.soldeCredit))} : une écriture est déséquilibrée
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
            <p className="font-semibold">{query || filtree ? 'Aucun compte ne correspond à la recherche.' : 'Aucun mouvement sur la période.'}</p>
            {ecritures.length === 0 && (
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
      {reimputer !== null && <Reimputer compte={reimputer} onClose={() => setReimputer(null)} />}
    </>
  );
}
