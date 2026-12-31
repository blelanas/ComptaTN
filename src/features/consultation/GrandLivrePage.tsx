import clsx from 'clsx';
import { ArrowRightLeft, BookOpen } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, PageHeader } from '@/components/ui';
import { moisDe } from '@/features/saisie/ecritures';
import { JournalCode } from '@/features/saisie/JournauxPage';
import { ComptaGate } from '@/features/saisie/shared';
import { useCompta } from '@/features/saisie/store';
import { formatDate } from '@/features/societes/model';
import { usePageActions } from '@/layout/actions';
import { download } from '@/lib/csv';
import { useCompany } from '@/lib/company';
import { dansIntervalle, grandLivre, grandLivreToCsv } from './calculs';
import { Reimputer } from './Reimputer';
import {
  Montant,
  PeriodeFilters,
  periodeLabel,
  PrintTitle,
  SoldeCell,
  TH,
  useJournauxAN,
  useLibelles,
  usePeriode,
} from './shared';

export default function GrandLivrePage() {
  return (
    <ComptaGate title="Grand livre">
      <GrandLivreView />
    </ComptaGate>
  );
}

/** Shortcuts for the most consulted account ranges. */
const RACCOURCIS = [
  { label: 'Tous', de: '', a: '' },
  { label: 'Clients', de: '411', a: '411' },
  { label: 'Fournisseurs', de: '401', a: '401' },
  { label: 'Trésorerie', de: '5', a: '5' },
  { label: 'Charges', de: '6', a: '6' },
  { label: 'Produits', de: '7', a: '7' },
];

function GrandLivreView() {
  const { ecritures, journaux } = useCompta();
  const { company } = useCompany();
  const { periode, params, set, exercice } = usePeriode();
  const journauxAN = useJournauxAN();
  const libelle = useLibelles();
  const navigate = useNavigate();
  const de = (params.get('de') ?? '').replace(/\D/g, '');
  const a = (params.get('a') ?? '').replace(/\D/g, '');
  const journalByCode = useMemo(() => new Map(journaux.map((j) => [j.code, j])), [journaux]);

  const [reimputer, setReimputer] = useState<string | null>(null);

  const { du, au, brouillards } = periode;
  const comptes = useMemo(
    () => grandLivre(ecritures, { du, au, brouillards }, journauxAN, (c) => dansIntervalle(c, de, a)),
    [ecritures, du, au, brouillards, journauxAN, de, a],
  );
  const total = comptes.reduce((s, c) => ({ debit: s.debit + c.debit, credit: s.credit + c.credit }), { debit: 0, credit: 0 });
  const lignes = comptes.reduce((s, c) => s + c.lignes.length, 0);

  usePageActions({
    exporter: comptes.length > 0 && {
      run: () => download(`grand-livre-${company.code}-${exercice.annee}.csv`, grandLivreToCsv(comptes, libelle)),
      titre: 'Exporter le grand livre pour Excel',
    },
  });

  return (
    <>
      <PageHeader
        title="Grand livre"
        description={`Exercice ${exercice.annee} · ${periodeLabel(periode)}`}
      />
      <PrintTitle title="Grand livre" periode={periode} />

      <div className="card overflow-hidden print:border-0 print:shadow-none">
        <PeriodeFilters>
          <label className="grid gap-1 text-xs font-semibold text-muted">
            Du compte
            <input
              className="input w-32 font-mono"
              inputMode="numeric"
              placeholder="401"
              value={de}
              onChange={(e) => set({ de: e.target.value.replace(/\D/g, '').slice(0, 8) })}
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-muted">
            Au compte
            <input
              className="input w-32 font-mono"
              inputMode="numeric"
              placeholder="411"
              value={a}
              onChange={(e) => set({ a: e.target.value.replace(/\D/g, '').slice(0, 8) })}
            />
          </label>
        </PeriodeFilters>
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2.5 print:hidden">
          {RACCOURCIS.map((r) => (
            <button
              key={r.label}
              className={clsx(
                'rounded-full px-3 py-1 text-[13px] font-semibold transition-colors',
                de === r.de && a === r.a ? 'bg-brand-600 text-white dark:bg-brand-900' : 'bg-paper text-ink-soft hover:bg-brand-50',
              )}
              onClick={() => set({ de: r.de, a: r.a })}
            >
              {r.label}
            </button>
          ))}
          <span className="ml-auto text-[13px] text-muted">
            {comptes.length} compte{comptes.length > 1 ? 's' : ''} · {lignes} ligne{lignes > 1 ? 's' : ''}
          </span>
        </div>

        {comptes.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">
              <BookOpen className="size-7" />
            </span>
            <p className="font-semibold">Aucun mouvement pour ces comptes sur la période.</p>
            {ecritures.length === 0 && (
              <Link to="/app/saisie" className="btn btn-primary mt-1">
                Saisir une écriture
              </Link>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[900px] text-sm print:min-w-0 print:text-[11px]">
              <thead>
                <tr>
                  <th className={TH}>Date</th>
                  <th className={TH}>Journal</th>
                  <th className={TH}>N° de pièce</th>
                  <th className={TH}>Référence</th>
                  <th className={TH}>Libellé</th>
                  <th className={clsx(TH, 'text-right')}>Débit</th>
                  <th className={clsx(TH, 'text-right')}>Crédit</th>
                  <th className={clsx(TH, 'text-right')}>Solde</th>
                </tr>
              </thead>
              {comptes.map((c) => (
                <tbody key={c.compte} className="break-inside-avoid-page">
                  <tr className="bg-brand-50/60">
                    <td colSpan={5} className="border-b border-line px-3 py-2.5">
                      <Link
                        to={`/app/comptabilite/balance?niveau=compte&q=${c.compte}`}
                        className="font-mono text-[13px] font-bold text-brand-800 hover:underline"
                        title="Voir dans la balance"
                      >
                        {c.compte}
                      </Link>{' '}
                      <span className="font-semibold">{libelle(c.compte) || 'Compte inconnu'}</span>
                      {c.lignes.length > 0 && (
                        <button type="button" className="btn btn-ghost ml-2 h-7 px-2 text-[13px]" onClick={() => setReimputer(c.compte)}>
                          <ArrowRightLeft className="size-3.5" /> Réimputer
                        </button>
                      )}
                    </td>
                    <td colSpan={2} className="border-b border-line px-3 py-2.5 text-right text-xs text-muted">
                      Report à nouveau
                    </td>
                    <SoldeCell value={c.report} className="border-b border-line" />
                  </tr>
                  {c.lignes.map((l, i) => {
                    const j = journalByCode.get(l.journal);
                    return (
                      <tr
                        key={`${l.ecritureId}-${i}`}
                        className="cursor-pointer transition-colors hover:bg-brand-50/50"
                        onClick={() => navigate(`/app/saisie?journal=${l.journal}&mois=${moisDe(l.date)}&id=${l.ecritureId}`)}
                        title="Ouvrir l’écriture"
                      >
                        <td className="num border-b border-line/60 px-3 py-2">{formatDate(l.date)}</td>
                        <td className="border-b border-line/60 px-3 py-2">
                          {j ? <JournalCode journal={j} /> : <span className="font-mono text-xs">{l.journal}</span>}
                        </td>
                        <td className="border-b border-line/60 px-3 py-2">
                          <span className="num mr-1.5 font-semibold">{l.ordre || '—'}</span>
                          {l.brouillard && <Badge tone="warning">Brouillard</Badge>}
                        </td>
                        <td className="border-b border-line/60 px-3 py-2 text-muted">{l.piece || '—'}</td>
                        <td className="max-w-[22rem] truncate border-b border-line/60 px-3 py-2">{l.libelle}</td>
                        <Montant value={l.debit} className="border-b border-line/60" />
                        <Montant value={l.credit} className="border-b border-line/60" />
                        <SoldeCell value={l.solde} className="border-b border-line/60" />
                      </tr>
                    );
                  })}
                  <tr className="text-[13px]">
                    <td colSpan={5} className="border-b-2 border-line px-3 py-2 text-right font-semibold text-muted">
                      Total {c.compte}
                    </td>
                    <Montant value={c.debit} strong className="border-b-2 border-line" />
                    <Montant value={c.credit} strong className="border-b-2 border-line" />
                    <SoldeCell value={c.solde} strong className="border-b-2 border-line" />
                  </tr>
                </tbody>
              ))}
              <tfoot>
                <tr>
                  <td colSpan={5} className="px-3 py-3 text-right text-[13px] font-semibold text-muted">
                    Total des mouvements
                  </td>
                  <Montant value={total.debit} strong />
                  <Montant value={total.credit} strong />
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
      {comptes.length > 0 && (
        <p className="mt-3 text-xs text-muted print:hidden">
          Cliquez sur une ligne pour ouvrir l’écriture. Le report à nouveau reprend la balance d’ouverture et les mouvements antérieurs à la
          période.
        </p>
      )}
      {reimputer !== null && <Reimputer compte={reimputer} onClose={() => setReimputer(null)} />}
    </>
  );
}
