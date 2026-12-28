import clsx from 'clsx';
import { ArrowLeft, ChevronRight, LayoutList } from 'lucide-react';
import { Fragment, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader } from '@/components/ui';
import { moisDeExercice, moisLabel } from '@/features/saisie/ecritures';
import { JournalCode } from '@/features/saisie/JournauxPage';
import { ComptaGate } from '@/features/saisie/shared';
import { useCompta } from '@/features/saisie/store';
import { usePageActions } from '@/layout/actions';
import { csvMontant, download, toCsv } from '@/lib/csv';
import { useCompany } from '@/lib/company';
import { centralisateur, type TotalJournal } from './calculs';
import { Montant, TH, usePeriode } from './shared';

export default function CentralisateurPage() {
  return (
    <ComptaGate title="Journal centralisateur">
      <CentralisateurView />
    </ComptaGate>
  );
}

function CentralisateurView() {
  const { ecritures, journaux } = useCompta();
  const { company } = useCompany();
  const { periode, set, exercice } = usePeriode();
  const navigate = useNavigate();
  const brouillards = periode.brouillards;
  const data = useMemo(() => centralisateur(ecritures, brouillards), [ecritures, brouillards]);
  const mois = useMemo(() => moisDeExercice(exercice).filter((m) => data.parMois.has(m)), [exercice, data]);
  const order = useMemo(() => new Map(journaux.map((j, i) => [j.code, i])), [journaux]);
  const journalByCode = useMemo(() => new Map(journaux.map((j) => [j.code, j])), [journaux]);
  const sortCodes = (codes: string[]) => [...codes].sort((a, b) => (order.get(a) ?? 99) - (order.get(b) ?? 99) || a.localeCompare(b));

  const open = (journal: string, m?: string) => {
    const p = new URLSearchParams({ journal });
    if (m) p.set('mois', m);
    if (!brouillards) p.set('statut', 'validee');
    navigate(`/app/saisie/ecritures?${p}`);
  };

  const exportCsv = () => {
    const rows = [['Mois', 'Journal', 'Libellé', 'Écritures', 'Débit', 'Crédit']];
    for (const m of mois) {
      const row = data.cellules.get(m)!;
      for (const code of sortCodes([...row.keys()])) {
        const t = row.get(code)!;
        rows.push([moisLabel(m), code, journalByCode.get(code)?.libelle ?? '', String(t.ecritures), csvMontant(t.debit), csvMontant(t.credit)]);
      }
      const t = data.parMois.get(m)!;
      rows.push([moisLabel(m), 'Total du mois', '', String(t.ecritures), csvMontant(t.debit), csvMontant(t.credit)]);
    }
    rows.push(['Total exercice', '', '', String(data.total.ecritures), csvMontant(data.total.debit), csvMontant(data.total.credit)]);
    download(`centralisateur-${company.code}-${exercice.annee}.csv`, toCsv(rows));
  };

  const cells = (t: TotalJournal, strong = false, cls = 'border-b border-line/60') => (
    <>
      <td className={clsx('num px-3 py-2 text-right text-muted', cls, strong && 'font-bold text-ink')}>{t.ecritures}</td>
      <Montant value={t.debit} strong={strong} className={cls} />
      <Montant value={t.credit} strong={strong} className={cls} />
    </>
  );

  usePageActions({
    ouvrir: { run: () => navigate('/app/comptabilite/journaux'), titre: 'Ouvrir les journaux' },
    exporter: mois.length > 0 && { run: exportCsv, titre: 'Exporter le journal centralisateur pour Excel' },
  });

  return (
    <>
      <PageHeader
        title="Journal centralisateur"
        description={`Exercice ${exercice.annee} · totaux de chaque journal, mois par mois · ${brouillards ? 'brouillards compris' : 'écritures validées uniquement'}`}
        actions={
            <Link to="/app/comptabilite/journaux" className="btn btn-ghost print:hidden">
              <ArrowLeft className="size-4" /> Journaux
            </Link>
        }
      />
      <div className="print-header mb-4 hidden print:block">
        <p className="text-lg font-bold">
          {company.raisonSociale} — Journal centralisateur {exercice.annee}
        </p>
      </div>

      <div className="card overflow-hidden print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4 print:hidden">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-[var(--color-brand-600)]"
              checked={brouillards}
              onChange={(e) => set({ brouillards: e.target.checked ? null : '0' })}
            />
            Inclure les brouillards
          </label>
          <span className="ml-auto text-[13px] text-muted">Cliquez sur une ligne pour voir le journal auxiliaire (le détail des écritures).</span>
        </div>

        {mois.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">
              <LayoutList className="size-7" />
            </span>
            <p className="font-semibold">Aucune écriture sur l’exercice.</p>
          </div>
        ) : (
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[640px] text-sm print:min-w-0 print:text-[11px]">
              <thead>
                <tr>
                  <th className={TH}>Mois</th>
                  <th className={TH}>Journal</th>
                  <th className={clsx(TH, 'text-right')}>Écritures</th>
                  <th className={clsx(TH, 'text-right')}>Débit</th>
                  <th className={clsx(TH, 'text-right')}>Crédit</th>
                </tr>
              </thead>
              <tbody>
                {mois.map((m) => {
                  const row = data.cellules.get(m)!;
                  const codes = sortCodes([...row.keys()]);
                  return (
                    <Fragment key={m}>
                      {codes.map((code, i) => {
                        const j = journalByCode.get(code);
                        return (
                          <tr
                            key={code}
                            className="group cursor-pointer transition-colors hover:bg-brand-50/50"
                            onClick={() => open(code, m)}
                            title="Voir les écritures"
                          >
                            <td className="border-b border-line/60 px-3 py-2 font-semibold">{i === 0 ? moisLabel(m) : ''}</td>
                            <td className="border-b border-line/60 px-3 py-2">
                              <span className="flex items-center gap-2">
                                {j ? <JournalCode journal={j} /> : <span className="font-mono text-xs">{code}</span>}
                                <span className="text-ink-soft">{j?.libelle}</span>
                                <ChevronRight className="size-3.5 text-faint opacity-0 transition-opacity group-hover:opacity-100 print:hidden" />
                              </span>
                            </td>
                            {cells(row.get(code)!)}
                          </tr>
                        );
                      })}
                      <tr className="bg-paper text-[13px]">
                        <td colSpan={2} className="border-b-2 border-line px-3 py-2 text-right font-semibold text-muted">
                          Total {moisLabel(m).toLowerCase()}
                        </td>
                        {cells(data.parMois.get(m)!, true, 'border-b-2 border-line')}
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                {sortCodes([...data.parJournal.keys()]).map((code) => {
                  const j = journalByCode.get(code);
                  return (
                    <tr key={code} className="cursor-pointer hover:bg-brand-50/50" onClick={() => open(code)}>
                      <td className="border-b border-line/60 px-3 py-2 text-[12.5px] text-muted">Exercice</td>
                      <td className="border-b border-line/60 px-3 py-2">
                        <span className="flex items-center gap-2">
                          {j ? <JournalCode journal={j} /> : <span className="font-mono text-xs">{code}</span>}
                          <span className="text-ink-soft">{j?.libelle}</span>
                        </span>
                      </td>
                      {cells(data.parJournal.get(code)!, true)}
                    </tr>
                  );
                })}
                <tr>
                  <td colSpan={2} className="px-3 py-3 text-right text-[13px] font-semibold text-muted">
                    Total de l’exercice
                  </td>
                  {cells(data.total, true, '')}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
