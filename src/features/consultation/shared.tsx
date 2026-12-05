import clsx from 'clsx';
import { Download, Printer } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { classLabel } from '@/features/plan-comptable/accounts';
import { usePlanComptable } from '@/features/plan-comptable/store';
import { useCompta } from '@/features/saisie/store';
import { formatDate } from '@/features/societes/model';
import { useCompany } from '@/lib/company';
import { formatMontant, type Millimes } from '@/lib/money';
import type { Periode } from './calculs';

/** Period and draft filter kept in the URL (?du=…&au=…&brouillards=0). */
export function usePeriode() {
  const { exercice } = useCompany();
  const [params, setParams] = useSearchParams();
  const inExercice = (d: string | null) => (d && d >= exercice.debut && d <= exercice.fin ? d : null);
  const du = inExercice(params.get('du')) ?? exercice.debut;
  const au0 = inExercice(params.get('au')) ?? exercice.fin;
  const periode: Periode = { du, au: au0 < du ? du : au0, brouillards: params.get('brouillards') !== '0' };

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };
  return { periode, params, set, exercice };
}

/** Codes of the opening-balance journals (type AN). */
export function useJournauxAN(): Set<string> {
  const { journaux } = useCompta();
  return useMemo(() => new Set(journaux.filter((j) => j.type === 'an').map((j) => j.code)), [journaux]);
}

/** Label of an account, a group, a class, or the name of the tiers owning it. */
export function useLibelles() {
  const { accounts } = usePlanComptable();
  const { tiers } = useCompta();
  return useMemo(() => {
    const map = new Map(accounts.map((a) => [a.numero, a.libelle]));
    for (const t of tiers) map.set(t.compte, t.nom);
    return (numero: string) => map.get(numero) ?? (numero.length === 1 ? classLabel(numero) : '');
  }, [accounts, tiers]);
}

export function PeriodeFilters({ children }: { children?: ReactNode }) {
  const { periode, set, exercice } = usePeriode();
  return (
    <div className="flex flex-wrap items-end gap-3 border-b border-line p-4 print:hidden">
      <label className="grid gap-1 text-xs font-semibold text-muted">
        Du
        <input
          type="date"
          className="input w-40"
          min={exercice.debut}
          max={exercice.fin}
          value={periode.du}
          onChange={(e) => set({ du: e.target.value === exercice.debut ? null : e.target.value })}
        />
      </label>
      <label className="grid gap-1 text-xs font-semibold text-muted">
        Au
        <input
          type="date"
          className="input w-40"
          min={exercice.debut}
          max={exercice.fin}
          value={periode.au}
          onChange={(e) => set({ au: e.target.value === exercice.fin ? null : e.target.value })}
        />
      </label>
      {children}
      <label className="flex h-10 cursor-pointer items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="size-4 accent-[var(--color-brand-600)]"
          checked={periode.brouillards}
          onChange={(e) => set({ brouillards: e.target.checked ? null : '0' })}
        />
        Inclure les brouillards
      </label>
    </div>
  );
}

/** « du 01/01/2026 au 31/12/2026 · brouillards compris » */
export function periodeLabel(p: Periode): string {
  return `du ${formatDate(p.du)} au ${formatDate(p.au)} · ${p.brouillards ? 'brouillards compris' : 'écritures validées uniquement'}`;
}

/** Export + print buttons for a page header. */
export function ExportActions({ onExport, disabled }: { onExport: () => void; disabled?: boolean }) {
  return (
    <>
      <button className="btn btn-secondary print:hidden" disabled={disabled} onClick={() => window.print()}>
        <Printer className="size-4" /> Imprimer
      </button>
      <button className="btn btn-secondary print:hidden" disabled={disabled} onClick={onExport}>
        <Download className="size-4" /> Exporter (Excel)
      </button>
    </>
  );
}

/** Title shown only on paper: company, report and period. */
export function PrintTitle({ title, periode }: { title: string; periode: Periode }) {
  const { company } = useCompany();
  return (
    <div className="mb-4 hidden print:block">
      <p className="text-lg font-bold">
        {company.raisonSociale} — {title}
      </p>
      <p className="text-sm">{periodeLabel(periode)}</p>
    </div>
  );
}

/** Amount cell; empty when zero. */
export function Montant({ value, className, strong }: { value: Millimes; className?: string; strong?: boolean }) {
  return (
    <td className={clsx('num whitespace-nowrap px-3 py-2 text-right', strong && 'font-bold', className)}>
      {value === 0 ? '' : formatMontant(value)}
    </td>
  );
}

/** Running balance: amount + D / C. */
export function SoldeCell({ value, className, strong }: { value: Millimes; className?: string; strong?: boolean }) {
  return (
    <td className={clsx('num whitespace-nowrap px-3 py-2 text-right', strong && 'font-bold', className)}>
      {value === 0 ? (
        <span className="text-faint">0,000</span>
      ) : (
        <>
          {formatMontant(Math.abs(value))}
          <span className={clsx('ml-1 text-[11px] font-bold', value > 0 ? 'text-brand-600' : 'text-gold-600')}>{value > 0 ? 'D' : 'C'}</span>
        </>
      )}
    </td>
  );
}

export const TH = 'border-b border-line bg-paper px-3 py-2.5 text-left text-[11.5px] font-bold uppercase tracking-[0.06em] text-muted';
