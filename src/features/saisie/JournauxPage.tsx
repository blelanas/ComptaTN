import clsx from 'clsx';
import { BookOpen, LayoutList, Lock, Pencil, SquarePen, Trash2, Unlock } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, ConfirmDialog, Modal, PageHeader, useToast } from '@/components/ui';
import { usePlanComptable } from '@/features/plan-comptable/store';
import { usePageActions } from '@/layout/actions';
import { useCompany } from '@/lib/company';
import { csvMontant, download, toCsv } from '@/lib/csv';
import { formatMontant } from '@/lib/money';
import { totaux } from './ecritures';
import {
  JOURNAL_CODE_MAX,
  JOURNAL_TYPES,
  journalTypeLabel,
  normalizeJournalCode,
  validateJournal,
  type Journal,
  type JournalErrors,
  type JournalType,
} from './journaux';
import { AccountPicker, ComptaGate, ComptaSaveIndicator, Field, useAccountLabel } from './shared';
import { useCompta } from './store';

/** One colour per kind of journal, used on every screen. */
export const JOURNAL_TONE: Record<JournalType, string> = {
  achats: 'bg-rose-500/12 text-rose-700 ring-rose-500/25 dark:text-rose-300',
  ventes: 'bg-emerald-500/12 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300',
  banque: 'bg-sky-500/12 text-sky-700 ring-sky-500/25 dark:text-sky-300',
  caisse: 'bg-teal-500/12 text-teal-700 ring-teal-500/25 dark:text-teal-300',
  od: 'bg-violet-500/12 text-violet-700 ring-violet-500/25 dark:text-violet-300',
  an: 'bg-slate-500/12 text-slate-700 ring-slate-500/25 dark:text-slate-300',
};

export function JournalCode({ journal, className }: { journal: Pick<Journal, 'code' | 'type'>; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex min-w-11 items-center justify-center rounded-lg px-2 py-1 font-mono text-xs font-bold ring-1',
        JOURNAL_TONE[journal.type],
        className,
      )}
    >
      {journal.code}
    </span>
  );
}

export default function JournauxPage() {
  return (
    <ComptaGate title="Journaux">
      <JournauxView />
    </ComptaGate>
  );
}

export type JournalModalState = { mode: 'create' } | { mode: 'edit'; journal: Journal } | null;

function JournauxView() {
  const { journaux, ecritures, saveJournal, removeJournal } = useCompta();
  const { exercice, company, lectureSeule } = useCompany();
  const navigate = useNavigate();
  const [choisi, setChoisi] = useState<string | null>(null);
  const label = useAccountLabel();
  const toast = useToast();
  const [modal, setModal] = useState<JournalModalState>(null);
  const [toDelete, setToDelete] = useState<Journal | null>(null);

  const stats = useMemo(() => {
    const out = new Map<string, { count: number; brouillards: number; debit: number }>();
    for (const e of ecritures) {
      const s = out.get(e.journal) ?? { count: 0, brouillards: 0, debit: 0 };
      s.count++;
      if (e.statut === 'brouillard') s.brouillards++;
      s.debit += totaux(e.lignes).debit;
      out.set(e.journal, s);
    }
    return out;
  }, [ecritures]);

  const journal = journaux.find((j) => j.code === choisi);
  usePageActions({
    ouvrir: journal && {
      run: () => navigate(`/app/saisie/ecritures?journal=${journal.code}`),
      titre: `Ouvrir les écritures du journal ${journal.code}`,
    },
    ajouter: { run: () => setModal({ mode: 'create' }), titre: 'Ajouter un journal' },
    supprimer: journal && {
      run: () => setToDelete(journal),
      inactif: Boolean(stats.get(journal.code)?.count),
      titre: stats.get(journal.code)?.count ? `Le journal ${journal.code} contient des écritures` : `Supprimer le journal ${journal.code}`,
    },
    exporter: {
      run: () =>
        download(
          `journaux-${company.code}-${exercice.annee}.csv`,
          toCsv([
            ['Code', 'Libellé', 'Type', 'Compte', 'Écritures', 'Total débit'],
            ...journaux.map((j) => [
              j.code,
              j.libelle,
              journalTypeLabel(j.type),
              j.contrepartie,
              String(stats.get(j.code)?.count ?? 0),
              csvMontant(stats.get(j.code)?.debit ?? 0),
            ]),
          ]),
        ),
      titre: 'Exporter la liste des journaux pour Excel',
    },
  });

  return (
    <>
      <PageHeader
        title="Journaux"
        description={`Chaque écriture est passée dans un journal. Exercice ${exercice.annee}.`}
        actions={
          <Link to="/app/comptabilite/centralisateur" className="btn btn-secondary">
            <LayoutList className="size-4" /> Journal centralisateur
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
        {journaux.map((j) => {
          const s = stats.get(j.code);
          return (
            <article
              key={j.code}
              onClick={() => setChoisi((c) => (c === j.code ? null : j.code))}
              className={clsx(
                'card flex cursor-pointer flex-col p-5 transition-colors',
                choisi === j.code ? 'border-brand-600 ring-2 ring-brand-600/25' : 'hover:border-brand-300',
                !j.actif && 'opacity-60',
              )}
            >
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  aria-pressed={choisi === j.code}
                  aria-label={`Sélectionner le journal ${j.code}`}
                  className="rounded-lg"
                  onClick={(e) => {
                    e.stopPropagation();
                    setChoisi((c) => (c === j.code ? null : j.code));
                  }}
                >
                  <JournalCode journal={j} className="text-sm" />
                </button>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-bold">{j.libelle}</h2>
                  <p className="text-xs text-muted">{journalTypeLabel(j.type)}</p>
                </div>
                {!j.actif && <Badge>Fermé</Badge>}
              </div>

              {j.contrepartie && (
                <p className="mt-3 truncate text-xs text-muted">
                  Compte : <span className="font-mono font-semibold text-ink-soft">{j.contrepartie}</span>{' '}
                  {label(j.contrepartie)}
                </p>
              )}

              <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-paper p-3 text-center">
                <div>
                  <dt className="text-[11px] text-muted">Écritures</dt>
                  <dd className="num font-bold">{s?.count ?? 0}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted">Brouillards</dt>
                  <dd className={clsx('num font-bold', s?.brouillards ? 'text-warning-600' : '')}>{s?.brouillards ?? 0}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted">Total débit</dt>
                  <dd className="num truncate text-sm font-bold" title={`${formatMontant(s?.debit ?? 0)} TND`}>
                    {formatMontant(s?.debit ?? 0)}
                  </dd>
                </div>
              </dl>

              <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-4 print:hidden" onClick={(e) => e.stopPropagation()}>
                {j.actif && !lectureSeule && (
                  <Link to={`/app/saisie?journal=${j.code}`} className="btn btn-secondary h-8 px-2.5 text-[13px]">
                    <SquarePen className="size-3.5" /> Saisir
                  </Link>
                )}
                <Link to={`/app/saisie/ecritures?journal=${j.code}`} className="btn btn-ghost h-8 px-2.5 text-[13px]">
                  <BookOpen className="size-3.5" /> Écritures
                </Link>
                <span className={clsx('ml-auto gap-1', lectureSeule ? 'hidden' : 'flex')}>
                  <button
                    className="btn btn-ghost h-8 w-8 px-0"
                    title="Modifier"
                    aria-label={`Modifier le journal ${j.code}`}
                    onClick={() => setModal({ mode: 'edit', journal: j })}
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    className="btn btn-ghost h-8 w-8 px-0"
                    title={j.actif ? 'Fermer (plus de saisie)' : 'Rouvrir'}
                    aria-label={j.actif ? `Fermer le journal ${j.code}` : `Rouvrir le journal ${j.code}`}
                    onClick={() => {
                      saveJournal({ ...j, actif: !j.actif });
                      toast(j.actif ? `Journal ${j.code} fermé` : `Journal ${j.code} rouvert`);
                    }}
                  >
                    {j.actif ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
                  </button>
                  <button
                    className="btn btn-ghost h-8 w-8 px-0 text-danger-600"
                    title={s?.count ? 'Ce journal contient des écritures' : 'Supprimer'}
                    aria-label={`Supprimer le journal ${j.code}`}
                    disabled={Boolean(s?.count)}
                    onClick={() => setToDelete(j)}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </span>
              </div>
            </article>
          );
        })}
      </div>

      <p className="mt-4 text-right text-[12.5px] text-muted">
        <ComptaSaveIndicator />
      </p>

      <JournalModal state={modal} onClose={() => setModal(null)} />
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => {
          if (!toDelete) return;
          removeJournal(toDelete.code);
          toast(`Journal ${toDelete.code} supprimé`);
        }}
        title="Supprimer ce journal ?"
        message={
          <>
            Le journal <strong>{toDelete?.code}</strong> n’a aucune écriture sur cet exercice. Vérifiez qu’il n’en a pas
            sur les autres exercices avant de le supprimer ; sinon, fermez-le plutôt.
          </>
        }
        confirmLabel="Supprimer"
        danger
      />
    </>
  );
}

/** Add or edit a journal (also used by the entry page). */
export function JournalModal({ state, onClose }: { state: JournalModalState; onClose: () => void }) {
  const { journaux, saveJournal } = useCompta();
  const { accounts } = usePlanComptable();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [libelle, setLibelle] = useState('');
  const [type, setType] = useState<JournalType>('od');
  const [contrepartie, setContrepartie] = useState('');
  const [errors, setErrors] = useState<JournalErrors>({});
  const editing = state?.mode === 'edit' ? state.journal : null;

  useEffect(() => {
    if (!state) return;
    const j = state.mode === 'edit' ? state.journal : null;
    setCode(j?.code ?? '');
    setLibelle(j?.libelle ?? '');
    setType(j?.type ?? 'banque');
    setContrepartie(j?.contrepartie ?? (state.mode === 'create' ? '53200000' : ''));
    setErrors({});
  }, [state]);

  const needsAccount = type === 'banque' || type === 'caisse';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const draft = { code: editing?.code ?? normalizeJournalCode(code), libelle, contrepartie: needsAccount ? contrepartie : '' };
    const found = validateJournal(draft, journaux, accounts, editing?.code ?? null);
    if (needsAccount && !draft.contrepartie) found.contrepartie = 'Choisissez le compte de banque ou de caisse.';
    setErrors(found);
    if (Object.keys(found).length) return;
    saveJournal({
      code: draft.code,
      libelle: libelle.trim(),
      type,
      contrepartie: draft.contrepartie,
      actif: editing?.actif ?? true,
    });
    toast(editing ? `Journal ${draft.code} modifié` : `Journal ${draft.code} créé`);
    onClose();
  };

  return (
    <Modal
      open={state !== null}
      onClose={onClose}
      title={editing ? `Journal ${editing.code}` : 'Nouveau journal'}
      description="Par exemple un journal BQ2 pour un deuxième compte bancaire."
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Annuler
          </button>
          <button className="btn btn-primary" form="journal-form" type="submit">
            {editing ? 'Enregistrer' : 'Créer le journal'}
          </button>
        </>
      }
    >
      <form id="journal-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <Field label="Code" error={errors.code}>
          <input
            className="input font-mono uppercase"
            value={editing?.code ?? code}
            disabled={Boolean(editing)}
            maxLength={JOURNAL_CODE_MAX + 2}
            onChange={(e) => setCode(e.target.value)}
            placeholder="BQ2"
            autoFocus={!editing}
          />
        </Field>
        <Field label="Libellé" error={errors.libelle}>
          <input className="input" value={libelle} onChange={(e) => setLibelle(e.target.value)} placeholder="Banque BIAT" />
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="label">Type</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {JOURNAL_TYPES.map((t) => (
              <label
                key={t.id}
                className={clsx(
                  'flex cursor-pointer flex-col rounded-xl border px-3 py-2 text-sm transition-colors',
                  type === t.id ? 'border-brand-500 bg-brand-50' : 'border-line-strong hover:bg-paper',
                  editing && 'cursor-not-allowed opacity-70',
                )}
              >
                <input
                  type="radio"
                  className="sr-only"
                  name="journal-type"
                  checked={type === t.id}
                  disabled={Boolean(editing)}
                  onChange={() => setType(t.id)}
                />
                <span className="font-semibold">{t.label}</span>
                <span className="text-xs text-muted">{t.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {needsAccount && (
          <Field
            className="sm:col-span-2"
            label={type === 'banque' ? 'Compte bancaire' : 'Compte de caisse'}
            hint="(utilisé par la saisie rapide)"
            error={errors.contrepartie}
          >
            <AccountPicker
              value={contrepartie}
              onChange={setContrepartie}
              prefixes={type === 'banque' ? ['53'] : ['54']}
              invalid={Boolean(errors.contrepartie)}
              ariaLabel="Compte de contrepartie"
            />
          </Field>
        )}
      </form>
    </Modal>
  );
}
