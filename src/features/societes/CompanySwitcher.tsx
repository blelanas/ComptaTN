import clsx from 'clsx';
import { Building2, Check, ChevronDown, Plus, Settings } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Modal, useToast } from '@/components/ui';
import { useFermeture } from '@/components/useFermeture';
import { useShell } from '@/layout/shell';
import { useCompany } from '@/lib/company';
import { InvitationCard } from './InvitationCard';
import { formatDate, sortExercices } from './model';
import { NewCompanyForm } from './NewCompanyForm';

/**
 * Menu-bar button: current company and exercice. Opens the list of companies,
 * the exercices, « Nouvelle société » and the pending invitations. Controlled by
 * the shell, because the Fichier menu opens it too.
 */
export function CompanySwitcher({
  open,
  setOpen,
  creating,
  setCreating,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  creating: boolean;
  setCreating: (open: boolean) => void;
}) {
  const { companies, company, switchCompany, invitations, exercice, setExercice } = useCompany();
  const ref = useFermeture(open, () => setOpen(false));
  const { proteger } = useShell();
  const navigate = useNavigate();
  const toast = useToast();

  return (
    <div className="min-w-0 sm:relative" ref={ref}>
      <button
        type="button"
        className="relative flex h-12 min-w-0 max-w-full items-center gap-2.5 rounded-xl bg-white/10 pl-1.5 pr-2.5 text-left text-white transition-colors hover:bg-white/15"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Société ${company.raisonSociale}, exercice ${exercice.annee}. Changer de société ou d’exercice`}
        title={`${company.raisonSociale}, exercice du ${formatDate(exercice.debut)} au ${formatDate(exercice.fin)}`}
      >
        <span className="hidden size-9 shrink-0 place-items-center rounded-lg bg-accent-500 text-brand-950 sm:grid lg:hidden xl:grid">
          <Building2 className="size-5" />
        </span>
        <span className="flex min-w-0 flex-col pl-1 leading-tight sm:pl-0 lg:pl-1 xl:pl-0">
          <span className="truncate text-[15px] font-semibold sm:max-w-[13rem] lg:max-w-[7rem] xl:max-w-[9rem] 2xl:max-w-[13rem]">
            {company.raisonSociale}
          </span>
          <span className="num truncate text-[13px] text-white/70">Exercice {exercice.annee}</span>
        </span>
        <ChevronDown className={clsx('size-4 shrink-0 text-accent-500 transition-transform', open && 'rotate-180')} />
        {invitations.length > 0 && (
          <span className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-accent-500 text-[11px] font-bold text-brand-950">
            {invitations.length}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Société et exercice"
          className="absolute inset-x-2 top-[56px] z-50 max-h-[calc(100dvh-72px)] overflow-y-auto rounded-[14px] border border-line bg-surface p-2 text-ink shadow-pop sm:left-auto sm:right-0 sm:top-[54px] sm:w-80"
        >
          <p className="px-2 pb-1 pt-1.5 text-[13px] font-semibold text-muted">Vos sociétés</p>
          <ul className="max-h-72 overflow-y-auto">
            {companies.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  role="menuitem"
                  className={clsx(
                    'flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-brand-50',
                    c.id === company.id && 'bg-brand-50',
                  )}
                  onClick={() => {
                    setOpen(false);
                    if (c.id === company.id) return;
                    proteger(() => {
                      switchCompany(c.id);
                      navigate('/app');
                      toast(`Société : ${c.raisonSociale}`);
                    });
                  }}
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-950 text-xs font-bold text-accent-500">
                    {c.code}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{c.raisonSociale}</span>
                    <span className="block truncate text-[13px] text-muted">
                      {c.matriculeFiscal ? `MF ${c.matriculeFiscal}` : 'Matricule fiscal à compléter'}
                    </span>
                  </span>
                  {c.id === company.id && <Check className="size-4 text-brand-600" />}
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-1 border-t border-line px-2 pb-2 pt-2.5">
            <p className="text-[13px] font-semibold text-muted">Exercice</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {sortExercices(company.exercices).map((ex) => (
                <button
                  key={ex.annee}
                  type="button"
                  role="menuitemradio"
                  aria-checked={ex.annee === exercice.annee}
                  title={`Du ${formatDate(ex.debut)} au ${formatDate(ex.fin)}${ex.statut === 'cloture' ? ' (clôturé)' : ''}`}
                  className={clsx(
                    'num h-10 rounded-lg border px-3 text-[15px] font-semibold',
                    ex.annee === exercice.annee
                      ? 'border-brand-600 bg-brand-600 text-white dark:border-brand-900 dark:bg-brand-900'
                      : 'border-line-strong hover:bg-brand-50',
                  )}
                  onClick={() => {
                    setOpen(false);
                    if (ex.annee !== exercice.annee) proteger(() => setExercice(ex.annee));
                  }}
                >
                  {ex.annee}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-line pt-1">
            <button
              type="button"
              role="menuitem"
              className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-[15px] font-semibold text-brand-700 hover:bg-brand-50"
              onClick={() => {
                setOpen(false);
                proteger(() => setCreating(true));
              }}
            >
              <Plus className="size-[18px]" /> Nouvelle société
            </button>
            <Link
              role="menuitem"
              to="/app/parametres"
              onClick={() => setOpen(false)}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-[15px] font-medium text-ink-soft hover:bg-brand-50"
            >
              <Settings className="size-[18px]" /> Paramètres de la société
            </Link>
          </div>
          {invitations.length > 0 && (
            <div className="mt-1 space-y-2 border-t border-line px-1 pb-1 pt-2">
              <p className="px-1 text-[13px] font-semibold text-muted">Invitations</p>
              {invitations.map((inv) => (
                <InvitationCard key={inv.id} invitation={inv} />
              ))}
            </div>
          )}
        </div>
      )}

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Nouvelle société"
        description="Le plan comptable SCE et le premier exercice sont créés automatiquement."
        size="lg"
      >
        <NewCompanyForm
          autoFocus
          onCancel={() => setCreating(false)}
          onCreated={(c) => {
            setCreating(false);
            navigate('/app');
            toast(`${c.raisonSociale} est prête.`);
          }}
        />
      </Modal>
    </div>
  );
}
