import clsx from 'clsx';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  FilePlus2,
  Files,
  History,
  Landmark,
  LayoutGrid,
  Lock,
  Pencil,
  Plus,
  ReceiptText,
  Save,
  ShoppingBag,
  Sparkles,
  Trash2,
  UserPlus,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, ConfirmDialog, PageHeader, useToast } from '@/components/ui';
import { useFermeture } from '@/components/useFermeture';
import { usePlanComptable } from '@/features/plan-comptable/store';
import { formatDate, todayIso } from '@/features/societes/model';
import { TiersModal } from '@/features/tiers/TiersPage';
import type { Tiers } from '@/features/tiers/model';
import { usePageActions } from '@/layout/actions';
import { useShell } from '@/layout/shell';
import { useCompany } from '@/lib/company';
import { download } from '@/lib/csv';
import { errorMessage } from '@/lib/errors';
import { formatMontant, formatMontantOuVide, type Millimes } from '@/lib/money';
import {
  COMPTES,
  ecrituresToCsv,
  emptyLigne,
  finDeMois,
  genererLignes,
  hasErrors,
  isEmptyLigne,
  ligneDEquilibre,
  moisDe,
  moisDeExercice,
  moisLabel,
  saisieRapideDisponible,
  TAUX_TVA,
  totaux,
  validateEcriture,
  ventiler,
  type Ecriture,
  type EcritureDraft,
  type EcritureErrors,
  type LigneEcriture,
  type TauxTva,
} from './ecritures';
import { JournalCode, JournalModal, type JournalModalState } from './JournauxPage';
import { JOURNAL_TYPES, type Journal, type JournalType } from './journaux';
import { MontantInput } from './MontantInput';
import { AccountPicker, ComptaGate, Field, useAccountLabel, type AccountPickerHandle } from './shared';
import { useCompta } from './store';

export default function SaisiePage() {
  return (
    <ComptaGate title="Saisie des pièces">
      <SaisieView />
    </ComptaGate>
  );
}

/** Default month: the current one when it is in the exercice, else the first one. */
function defaultMois(mois: string[]): string {
  const now = moisDe(todayIso());
  return mois.includes(now) ? now : mois[0];
}

/** Default date of a new entry in a month: today if it is in that month, else its last day. */
function defaultDate(mois: string): string {
  const today = todayIso();
  return moisDe(today) === mois ? today : finDeMois(mois);
}

function SaisieView() {
  const { journaux, ecritures } = useCompta();
  const { exercice, company, lectureSeule } = useCompany();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const mois = useMemo(() => moisDeExercice(exercice), [exercice]);
  const actifs = journaux.filter((j) => j.actif);

  const moisCourant = mois.includes(params.get('mois') ?? '') ? params.get('mois')! : defaultMois(mois);
  const editId = params.get('id');
  const editing = editId ? ecritures.find((e) => e.id === editId) : undefined;
  // No journal chosen yet: the page starts with that choice. A closed journal still opens its own entries.
  const journalCode = params.get('journal') ?? editing?.journal;
  const journal = journaux.find((j) => j.code === journalCode && (j.actif || j.code === editing?.journal));
  const [modal, setModal] = useState<JournalModalState>(null);

  const { proteger } = useShell();
  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  // Opening an entry from the list: show its journal and month.
  useEffect(() => {
    if (editing && (editing.journal !== journalCode || moisDe(editing.date) !== moisCourant)) {
      setParam({ journal: editing.journal, mois: moisDe(editing.date) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id]);

  // Braces matter: recent browsers return a promise from scrollTo, which is not a clean-up.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [journalCode]);

  const folio = useMemo(
    () => ecritures.filter((e) => e.journal === journalCode && moisDe(e.date) === moisCourant),
    [ecritures, journalCode, moisCourant],
  );

  usePageActions({
    ouvrir: { run: () => navigate('/app/saisie/ecritures'), titre: 'Ouvrir la liste des écritures' },
    ...(!journal && { ajouter: { run: () => setModal({ mode: 'create' }), titre: 'Ajouter un journal' } }),
    exporter: folio.length > 0 && {
      run: () => download(`${journalCode}-${moisCourant}-${company.code}.csv`, ecrituresToCsv(folio)),
      titre: 'Exporter les écritures du mois pour Excel',
    },
  });

  if (!journal) {
    return (
      <>
        <ChoixJournal actifs={actifs} ecritures={ecritures} mois={moisCourant} onModal={setModal} />
        <JournalModal state={modal} onClose={() => setModal(null)} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={journal.libelle}
        description={lectureSeule ? 'Cliquez sur une pièce pour voir ses lignes.' : 'Ctrl + Entrée valide la pièce, Ctrl + S l’enregistre en brouillard.'}
        actions={
          <Link to={`/app/saisie/ecritures?journal=${encodeURIComponent(journal.code)}`} className="btn btn-secondary">
            <Files className="size-4" /> Toutes les pièces
          </Link>
        }
      />

      {/* Journal × month (folio) */}
      <div className="card mb-4 flex flex-wrap items-center gap-2 p-3 print:hidden">
        <JournalMenu journal={journal} actifs={actifs} mois={moisCourant} onModal={setModal} />
        <label className="ml-auto flex items-center gap-2 text-sm">
          <span className="font-semibold text-muted">Mois</span>
          <select
            className="input h-10 w-44 cursor-pointer font-semibold"
            value={moisCourant}
            onChange={(e) => {
              const choix = e.target.value;
              proteger(() => setParam({ mois: choix, id: null }));
            }}
          >
            {mois.map((m) => (
              <option key={m} value={m}>
                {moisLabel(m)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {lectureSeule && !editing ? null : exercice.statut === 'cloture' && !lectureSeule ? (
        <div className="card mb-4 flex items-center gap-3 p-4 text-sm text-muted">
          <Lock className="size-4" /> L’exercice {exercice.annee} est clôturé : la saisie est fermée.
        </div>
      ) : (
        <EcritureForm
          key={`${journal.code}|${moisCourant}|${editing?.id ?? 'new'}`}
          journal={journal}
          mois={moisCourant}
          editing={editing}
          onDone={() => setParam({ id: null })}
        />
      )}

      <Folio journal={journal} mois={moisCourant} ecritures={folio} selectedId={editing?.id} onOpen={(id) => id !== editId && proteger(() => setParam({ id }))} />
      <JournalModal state={modal} onClose={() => setModal(null)} />
    </>
  );
}

// ───────────────────────────── Choice of the journal ─────────────────────────────

const JOURNAL_ICONE: Record<JournalType, LucideIcon> = {
  achats: ShoppingBag,
  ventes: ReceiptText,
  banque: Landmark,
  caisse: Banknote,
  od: ArrowLeftRight,
  an: History,
};

/** Entry page of a journal, on the month being worked on. */
const lienJournal = (code: string, mois: string) => `/app/saisie?journal=${encodeURIComponent(code)}&mois=${mois}`;

/** First screen of the page: one card per journal, nothing else. */
function ChoixJournal({
  actifs,
  ecritures,
  mois,
  onModal,
}: {
  actifs: Journal[];
  ecritures: Ecriture[];
  mois: string;
  onModal: (state: JournalModalState) => void;
}) {
  const { lectureSeule } = useCompany();
  const duMois = ecritures.filter((e) => moisDe(e.date) === mois);
  const activite = (code: string) => {
    const pieces = duMois.filter((e) => e.journal === code);
    const brouillards = pieces.filter((e) => e.statut === 'brouillard').length;
    if (pieces.length === 0) return 'Aucune pièce';
    return [`${pieces.length} pièce${pieces.length > 1 ? 's' : ''}`, brouillards > 0 && `${brouillards} en brouillard`].filter(Boolean).join(', ');
  };
  return (
    <>
      <PageHeader title={lectureSeule ? 'Que voulez-vous consulter ?' : 'Que voulez-vous saisir ?'} description={`Choisissez un journal. ${moisLabel(mois)}.`} />
      <ul className="grid gap-3.5 sm:grid-cols-2 2xl:grid-cols-3">
        {actifs.map((j) => {
          const Icone = JOURNAL_ICONE[j.type];
          return (
            <li
              key={j.code}
              className="relative flex flex-col rounded-[18px] border border-line bg-surface transition-colors focus-within:border-brand-400 hover:border-brand-400"
            >
              <Link to={lienJournal(j.code, mois)} className="flex flex-1 items-center gap-4 rounded-t-[18px] py-4 pl-5 pr-14">
                <span className="tile-icon grid size-14 shrink-0 place-items-center rounded-[17px]">
                  <Icone className="size-[26px]" strokeWidth={1.8} />
                </span>
                <span className="min-w-0">
                  <strong className="block font-title text-lg font-medium leading-snug [overflow-wrap:anywhere]">{j.libelle}</strong>
                  <span className="block text-[15px] text-muted">{JOURNAL_TYPES.find((t) => t.id === j.type)?.hint}</span>
                </span>
              </Link>
              <button
                type="button"
                hidden={lectureSeule}
                className="absolute right-2 top-2 grid size-10 place-items-center rounded-lg text-muted hover:bg-brand-50 hover:text-brand-700"
                aria-label={`Modifier le journal ${j.libelle}`}
                title="Modifier ce journal"
                onClick={() => onModal({ mode: 'edit', journal: j })}
              >
                <Pencil className="size-4" />
              </button>
              <div className="flex min-h-11 flex-wrap items-center gap-x-3 border-t border-line px-5 text-[13px] text-muted">
                <JournalCode journal={j} /> {activite(j.code)}
                <Link
                  to={`/app/saisie/ecritures?journal=${encodeURIComponent(j.code)}`}
                  className="ml-auto py-3 font-semibold text-brand-700 hover:underline"
                  aria-label={`Voir les pièces du journal ${j.libelle}`}
                >
                  Voir les pièces
                </Link>
              </div>
            </li>
          );
        })}
        <li className={lectureSeule ? 'hidden' : 'flex'}>
          <button
            type="button"
            className="flex min-h-[104px] flex-1 items-center justify-center gap-2.5 rounded-[18px] border border-dashed border-line-strong px-5 font-semibold text-brand-700 transition-colors hover:border-brand-400 hover:bg-brand-50"
            onClick={() => onModal({ mode: 'create' })}
          >
            <Plus className="size-5" /> Ajouter un journal
          </button>
        </li>
      </ul>
    </>
  );
}

/** On the entry page: the current journal, and a way to the others. */
function JournalMenu({
  journal,
  actifs,
  mois,
  onModal,
}: {
  journal: Journal;
  actifs: Journal[];
  mois: string;
  onModal: (state: JournalModalState) => void;
}) {
  const { lectureSeule } = useCompany();
  const [open, setOpen] = useState(false);
  const ref = useFermeture(open, () => setOpen(false));
  const item = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 text-left text-[15px] font-medium hover:bg-brand-50';
  const ouvrirModal = (state: JournalModalState) => {
    setOpen(false);
    onModal(state);
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="flex h-11 items-center gap-2.5 rounded-xl border border-line-strong pl-2 pr-3 text-[15px] font-semibold hover:bg-brand-50"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <JournalCode journal={journal} /> Changer de journal
        <ChevronDown className={clsx('size-4 text-muted transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="menu" aria-label="Changer de journal" className="absolute left-0 top-[50px] z-30 w-72 max-w-[calc(100vw-3rem)] rounded-[14px] border border-line bg-surface p-2 shadow-pop">
          {actifs
            .filter((j) => j.code !== journal.code)
            .map((j) => (
              <Link key={j.code} role="menuitem" to={lienJournal(j.code, mois)} className={item} onClick={() => setOpen(false)}>
                <JournalCode journal={j} /> <span className="truncate">{j.libelle}</span>
              </Link>
            ))}
          <div className="mt-1 border-t border-line pt-1 text-brand-700">
            <Link role="menuitem" to={`/app/saisie?mois=${mois}`} className={item} onClick={() => setOpen(false)}>
              <LayoutGrid className="size-[18px]" /> Tous les journaux
            </Link>
            {!lectureSeule && (
              <>
                <button role="menuitem" type="button" className={item} onClick={() => ouvrirModal({ mode: 'edit', journal })}>
                  <Pencil className="size-[18px]" /> Modifier ce journal
                </button>
                <button role="menuitem" type="button" className={item} onClick={() => ouvrirModal({ mode: 'create' })}>
                  <Plus className="size-[18px]" /> Ajouter un journal
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ───────────────────────────── Entry form ─────────────────────────────

function newDraft(journal: Journal, mois: string): EcritureDraft {
  return { journal: journal.code, date: defaultDate(mois), piece: '', libelle: '', lignes: [emptyLigne(), emptyLigne()] };
}

function EcritureForm({
  journal,
  mois,
  editing,
  onDone,
}: {
  journal: Journal;
  mois: string;
  editing: Ecriture | undefined;
  onDone: () => void;
}) {
  const compta = useCompta();
  const { accounts, status: planStatus } = usePlanComptable();
  const { exercice, lectureSeule } = useCompany();
  const toast = useToast();
  const label = useAccountLabel();
  const validee = editing?.statut === 'validee';
  /** Draft of a journal closed since: readable, and editable once the journal is reopened. */
  const ferme = !validee && !journal.actif && !lectureSeule;
  const locked = validee || ferme || lectureSeule;

  const [draft, setDraft] = useState<EcritureDraft>(() =>
    editing
      ? { journal: editing.journal, date: editing.date, piece: editing.piece, libelle: editing.libelle, lignes: editing.lignes.map((l) => ({ ...l })) }
      : newDraft(journal, mois),
  );
  /** null until a save is tried; then errors are shown live (true = validation rules). */
  const [checkMode, setCheckMode] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<'draft' | 'valider' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Changes after each new entry, to empty the quick-entry fields. */
  const [rapideKey, setRapideKey] = useState(0);
  /** An amount is typed in the quick entry: leaving would lose it. */
  const [rapide, setRapide] = useState(false);
  const { proteger } = useShell();
  const pieceRef = useRef<HTMLInputElement>(null);
  const pickers = useRef<(AccountPickerHandle | null)[]>([]);
  const amounts = useRef<(HTMLInputElement | null)[]>([]);
  const [focusLine, setFocusLine] = useState<number | null>(null);

  useEffect(() => {
    if (!locked) pieceRef.current?.focus();
  }, [locked]);

  useEffect(() => {
    if (focusLine === null) return;
    pickers.current[focusLine]?.focus();
    setFocusLine(null);
  }, [focusLine]);

  const t = totaux(draft.lignes.filter((l) => !isEmptyLigne(l)));
  const ctx = { accounts, journaux: compta.journaux, exercice };
  const shown: EcritureErrors | null = checkMode === null ? null : validateEcriture(draft, ctx, checkMode);

  const setLigne = (i: number, patch: Partial<LigneEcriture>) =>
    setDraft((d) => ({ ...d, lignes: d.lignes.map((l, k) => (k === i ? { ...l, ...patch } : l)) }));

  const addLigne = (balance = true) => {
    setDraft((d) => {
      const filled = d.lignes.filter((l) => !isEmptyLigne(l));
      const fresh = { ...emptyLigne(), ...(balance ? ligneDEquilibre(filled) : {}) };
      // Reuse a trailing empty line instead of piling them up.
      const last = d.lignes[d.lignes.length - 1];
      const lignes = last && isEmptyLigne(last) ? [...d.lignes.slice(0, -1), fresh] : [...d.lignes, fresh];
      setFocusLine(lignes.length - 1);
      return { ...d, lignes };
    });
  };

  const removeLigne = (i: number) =>
    setDraft((d) => ({ ...d, lignes: d.lignes.length > 1 ? d.lignes.filter((_, k) => k !== i) : [emptyLigne()] }));

  const save = async (valider: boolean) => {
    if (locked || busy || planStatus !== 'ready') return;
    const found = validateEcriture(draft, ctx, valider);
    setCheckMode(valider);
    if (hasErrors(found)) return;
    setBusy(valider ? 'valider' : 'draft');
    try {
      const saved = await compta.saveEcriture(draft, editing, valider);
      toast(
        saved.statut === 'validee'
          ? `Écriture validée · n° ${saved.numero}`
          : editing
            ? 'Brouillard mis à jour'
            : 'Écriture enregistrée en brouillard',
      );
      if (editing) onDone();
      else {
        // Next entry: same journal and date, empty fields.
        setDraft({ ...newDraft(journal, mois), date: draft.date });
        setCheckMode(null);
        setRapideKey((k) => k + 1);
        setTimeout(() => pieceRef.current?.focus(), 0);
      }
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!editing) return;
    try {
      await compta.deleteEcriture(editing);
      toast('Brouillard supprimé');
      onDone();
    } catch (e) {
      toast(errorMessage(e), 'danger');
    }
  };

  const vide = !draft.piece.trim() && !draft.libelle.trim() && draft.lignes.every(isEmptyLigne);
  const modifie =
    !locked &&
    (rapide || (editing
      ? JSON.stringify([draft.date, draft.piece, draft.libelle, draft.lignes]) !==
        JSON.stringify([editing.date, editing.piece, editing.libelle, editing.lignes.map((l) => ({ ...l }))])
      : !vide));
  usePageActions({
    ajouter: editing
      ? { run: onDone, titre: 'Saisir une nouvelle pièce', inactif: modifie }
      : { run: () => (vide ? pieceRef.current?.focus() : addLigne(true)), titre: vide ? 'Saisir une nouvelle pièce' : 'Ajouter une ligne' },
    supprimer: editing && {
      run: () => setConfirmDelete(true),
      inactif: locked,
      titre: validee ? 'Une écriture validée ne se supprime pas' : ferme ? 'Ce journal est fermé' : 'Supprimer ce brouillard',
    },
    modifie,
  });

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void save(true);
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      void save(false);
    }
  };

  const amountKeyDown = (i: number) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (i === draft.lignes.length - 1) {
        if (totaux(draft.lignes).ecart !== 0) addLigne(true);
        return;
      }
      // An empty next line gets the amount that balances the entry.
      const next = draft.lignes[i + 1];
      if (next.debit === 0 && next.credit === 0) {
        setLigne(i + 1, ligneDEquilibre(draft.lignes.filter((_, k) => k !== i + 1)));
      }
      pickers.current[i + 1]?.focus();
    }
  };

  return (
    <section className={clsx('card mb-4 overflow-hidden', !editing && 'print:hidden')} onKeyDown={onKeyDown} aria-label="Écriture">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
        <JournalCode journal={journal} />
        <h2 className="font-bold">
          {editing ? (validee ? `Écriture ${editing.numero}` : locked ? 'Brouillard' : 'Modifier le brouillard') : 'Nouvelle écriture'}
        </h2>
        {editing && (
          <Badge tone={validee ? 'success' : 'warning'}>{validee ? 'Validée' : 'Brouillard'}</Badge>
        )}
        {editing && (
          <button className="btn btn-ghost ml-auto h-8 px-2.5 text-[13px]" onClick={() => proteger(onDone)}>
            <X className="size-3.5" /> Fermer
          </button>
        )}
      </div>

      {ferme && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-warning-50 px-5 py-3 text-sm" role="status">
          <Lock className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 basis-60">Le journal {journal.libelle} est fermé. Rouvrez-le pour modifier cette pièce.</span>
          <button
            type="button"
            className="btn btn-secondary h-9"
            onClick={() => {
              compta.saveJournal({ ...journal, actif: true });
              toast(`Journal ${journal.code} rouvert`);
            }}
          >
            Rouvrir le journal
          </button>
        </div>
      )}
      {validee && editing && (
        <div className="flex items-center gap-2 bg-success-50 px-5 py-2.5 text-[13px] text-success-600">
          <Lock className="size-3.5" /> Validée par {editing.validePar || '—'}
          {editing.valideLe ? ` le ${formatDate(editing.valideLe.slice(0, 10))}` : ''} : elle ne peut plus être modifiée.
        </div>
      )}

      <div className="grid gap-4 px-5 pt-4 sm:grid-cols-[11rem_10rem_1fr]">
        <Field label="Date" error={shown?.date}>
          <input
            type="date"
            className="input"
            value={draft.date}
            min={exercice.debut}
            max={exercice.fin}
            disabled={locked}
            onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))}
          />
        </Field>
        <Field label="N° de pièce" error={shown?.piece}>
          <input
            ref={pieceRef}
            className="input"
            value={draft.piece}
            disabled={locked}
            onChange={(e) => setDraft((d) => ({ ...d, piece: e.target.value }))}
            placeholder={journal.type === 'achats' ? 'FA-2031' : journal.type === 'ventes' ? 'FV-0012' : 'Réf.'}
          />
        </Field>
        <Field label="Libellé" error={shown?.libelle}>
          <input
            className="input"
            value={draft.libelle}
            disabled={locked}
            onChange={(e) => setDraft((d) => ({ ...d, libelle: e.target.value }))}
            placeholder={journal.type === 'achats' || journal.type === 'ventes' ? 'Facture Sahel Équipements' : 'Libellé de l’écriture'}
          />
        </Field>
      </div>

      {!locked && saisieRapideDisponible(journal.type) && (
        <SaisieRapide
          onSaisie={setRapide}
          key={rapideKey}
          journal={journal}
          libelle={draft.libelle}
          onFill={(lignes, libelle) => {
            setDraft((d) => ({ ...d, libelle: d.libelle || libelle, lignes: [...lignes, emptyLigne()] }));
            setCheckMode(null);
          }}
        />
      )}

      {/* Lines */}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-left text-[13px] font-semibold text-brand-800">
              <th className="w-[13.5rem] border-y border-line bg-brand-100 px-3 py-2 pl-5">Compte</th>
              <th className="border-y border-line bg-brand-100 px-3 py-2">Libellé de la ligne</th>
              <th className="w-40 border-y border-line bg-brand-100 px-3 py-2 text-right">Débit</th>
              <th className="w-40 border-y border-line bg-brand-100 px-3 py-2 text-right">Crédit</th>
              <th className="w-12 border-y border-line bg-brand-100 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {draft.lignes.map((l, i) => {
              const err = shown?.lignes[i];
              return (
                <tr key={i} className="align-top">
                  <td className="border-b border-line/70 px-3 py-2 pl-5">
                    <AccountPicker
                      ref={(el) => {
                        pickers.current[i] = el;
                      }}
                      value={l.compte}
                      onChange={(compte) => setLigne(i, { compte })}
                      onPicked={() => amounts.current[i]?.focus()}
                      invalid={Boolean(err?.compte)}
                      placeholder="Compte"
                      ariaLabel={`Compte, ligne ${i + 1}`}
                      className={clsx('h-9', locked && 'pointer-events-none opacity-80')}
                    />
                    <p className={clsx('mt-1 truncate text-[11.5px]', err?.compte ? 'text-danger-600' : 'text-muted')}>
                      {err?.compte ?? (label(l.compte) || ' ')}
                    </p>
                  </td>
                  <td className="border-b border-line/70 px-3 py-2">
                    <input
                      className="input h-9"
                      value={l.libelle}
                      disabled={locked}
                      placeholder={draft.libelle || 'Libellé'}
                      aria-label={`Libellé, ligne ${i + 1}`}
                      onChange={(e) => setLigne(i, { libelle: e.target.value })}
                    />
                  </td>
                  <td className="border-b border-line/70 px-3 py-2">
                    <MontantInput
                      ref={(el) => {
                        amounts.current[i] = el;
                      }}
                      value={l.debit}
                      disabled={locked}
                      invalid={Boolean(err?.montant)}
                      ariaLabel={`Débit, ligne ${i + 1}`}
                      className="h-9"
                      onChange={(debit) => setLigne(i, { debit, credit: debit ? 0 : l.credit })}
                      onKeyDown={amountKeyDown(i)}
                    />
                  </td>
                  <td className="border-b border-line/70 px-3 py-2">
                    <MontantInput
                      value={l.credit}
                      disabled={locked}
                      invalid={Boolean(err?.montant)}
                      ariaLabel={`Crédit, ligne ${i + 1}`}
                      className="h-9"
                      onChange={(credit) => setLigne(i, { credit, debit: credit ? 0 : l.debit })}
                      onKeyDown={amountKeyDown(i)}
                    />
                    {err?.montant && <p className="mt-1 text-right text-[11.5px] text-danger-600">{err.montant}</p>}
                  </td>
                  <td className="border-b border-line/70 px-2 py-2 text-center">
                    {!locked && (
                      <button
                        className="btn btn-ghost h-9 w-9 px-0 text-faint hover:text-danger-600"
                        onClick={() => removeLigne(i)}
                        aria-label={`Supprimer la ligne ${i + 1}`}
                        tabIndex={-1}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="px-3 py-3 pl-5" colSpan={2}>
                {!locked && (
                  <button className="btn btn-ghost h-8 px-2.5 text-[13px]" onClick={() => addLigne(true)}>
                    <Plus className="size-3.5" /> Ajouter une ligne
                  </button>
                )}
              </td>
              <td className="num px-3 py-3 text-right font-bold">{formatMontant(t.debit)}</td>
              <td className="num px-3 py-3 text-right font-bold">{formatMontant(t.credit)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-ink/[0.02] px-5 py-3">
        <Equilibre ecart={t.ecart} total={t.debit} />
        {shown?.global && (
          <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-danger-600">
            <CircleAlert className="size-4" /> {shown.global}
          </span>
        )}
        {shown?.journal && <span className="text-[13px] font-medium text-danger-600">{shown.journal}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          {editing && !locked && (
            <button className="btn btn-ghost text-danger-600" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="size-4" /> Supprimer
            </button>
          )}
          {!locked && (
            <>
              <button className="btn btn-secondary" disabled={busy !== null} onClick={() => void save(false)} title="Ctrl + S">
                <Save className="size-4" /> {busy === 'draft' ? 'Enregistrement…' : 'Brouillard'}
              </button>
              <button className="btn btn-primary" disabled={busy !== null} onClick={() => void save(true)} title="Ctrl + Entrée">
                <CheckCircle2 className="size-4" /> {busy === 'valider' ? 'Validation…' : 'Valider'}
              </button>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
        title="Supprimer ce brouillard ?"
        message="L’écriture n’a pas encore de numéro : elle sera supprimée définitivement."
        confirmLabel="Supprimer"
        danger
      />
    </section>
  );
}

function Equilibre({ ecart, total }: { ecart: Millimes; total: Millimes }) {
  if (total === 0 && ecart === 0) return <span className="text-[13px] text-muted">Saisissez au moins deux lignes.</span>;
  if (ecart === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-success-50 px-3 py-1 text-[13px] font-semibold text-success-600">
        <CheckCircle2 className="size-4" /> Équilibrée
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-50 px-3 py-1 text-[13px] font-semibold text-danger-600">
      <CircleAlert className="size-4" /> Écart {formatMontant(Math.abs(ecart))} ({ecart > 0 ? 'manque au crédit' : 'manque au débit'})
    </span>
  );
}

// ───────────────────────────── Quick entry ─────────────────────────────

/**
 * Three fields → the lines. Achats / ventes: tiers + HT + taux de TVA (+ timbre).
 * Banque / caisse: tiers + montant, encaissement or décaissement.
 */
function SaisieRapide({
  journal,
  libelle,
  onFill,
  onSaisie,
}: {
  /** Tells whether an amount is typed here. */
  onSaisie: (enCours: boolean) => void;
  journal: Journal;
  libelle: string;
  onFill: (lignes: LigneEcriture[], libelle: string) => void;
}) {
  const { tiers } = useCompta();
  const isPayment = journal.type === 'banque' || journal.type === 'caisse';
  const [encaissement, setEncaissement] = useState(true);
  const kind: Tiers['type'] = isPayment ? (encaissement ? 'client' : 'fournisseur') : journal.type === 'ventes' ? 'client' : 'fournisseur';
  const [tiersId, setTiersId] = useState('');
  const [montant, setMontant] = useState<Millimes>(0);
  const [taux, setTaux] = useState<TauxTva>(19);
  const [timbre, setTimbre] = useState(journal.type === 'ventes');
  const [compteHT, setCompteHT] = useState(journal.type === 'ventes' ? COMPTES.ventes : COMPTES.achats);
  const [creating, setCreating] = useState(false);
  useEffect(() => onSaisie(montant > 0), [montant, onSaisie]);

  const choices = tiers.filter((t) => t.type === kind && t.actif);
  const chosen = choices.find((t) => t.id === tiersId);
  const compteTiers = chosen?.compte ?? (kind === 'client' ? COMPTES.clients : COMPTES.fournisseurs);
  const v = ventiler(montant, taux, timbre);

  const fill = () => {
    if (montant <= 0) return;
    const lib = libelle.trim() || [isPayment ? (encaissement ? 'Encaissement' : 'Règlement') : 'Facture', chosen?.nom].filter(Boolean).join(' ');
    onFill(
      genererLignes({
        journalType: journal.type,
        compteTiers,
        compteHT,
        montant,
        taux,
        timbre,
        contrepartie: journal.contrepartie,
        encaissement,
        libelle: lib,
      }),
      lib,
    );
  };

  return (
    <div className="mx-5 mt-4 rounded-2xl border border-dashed print:hidden border-brand-200 dark:border-line-strong bg-gradient-to-br from-brand-50/70 to-accent-50/50 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="grid size-7 place-items-center rounded-lg bg-accent-500 text-brand-950">
          <Sparkles className="size-4" />
        </span>
        <p className="text-sm font-bold">Saisie rapide</p>
        <p className="text-xs text-muted">
          {isPayment ? 'Tiers + montant : les deux lignes sont créées.' : 'Tapez le montant hors taxe, choisissez la TVA : le total TTC est calculé.'}
        </p>
        {isPayment && (
          <div className="ml-auto flex rounded-lg bg-surface p-0.5 text-[13px] shadow-card">
            <button
              type="button"
              className={clsx('flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold', encaissement ? 'bg-success-50 text-success-600' : 'text-muted')}
              onClick={() => {
                setEncaissement(true);
                setTiersId('');
              }}
            >
              <ArrowDownLeft className="size-3.5" /> Encaissement
            </button>
            <button
              type="button"
              className={clsx('flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold', !encaissement ? 'bg-danger-50 text-danger-600' : 'text-muted')}
              onClick={() => {
                setEncaissement(false);
                setTiersId('');
              }}
            >
              <ArrowUpRight className="size-3.5" /> Décaissement
            </button>
          </div>
        )}
      </div>

      <div className={clsx('grid items-end gap-3', isPayment ? 'md:grid-cols-[1fr_11rem_auto]' : 'sm:grid-cols-2 2xl:grid-cols-[1fr_10rem_auto_12rem_auto]')}>
        <Field label={kind === 'client' ? 'Client' : 'Fournisseur'}>
          <div className="flex gap-1.5">
            <select className="input cursor-pointer" value={tiersId} onChange={(e) => setTiersId(e.target.value)}>
              <option value="">{kind === 'client' ? `Client divers (${COMPTES.clients})` : `Fournisseur divers (${COMPTES.fournisseurs})`}</option>
              {choices.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nom} · {t.compte}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary h-10 w-10 shrink-0 px-0"
              title={`Nouveau ${kind}`}
              aria-label={`Nouveau ${kind}`}
              onClick={() => setCreating(true)}
            >
              <UserPlus className="size-4" />
            </button>
          </div>
        </Field>
        <Field label={isPayment ? 'Montant' : 'Montant HT'}>
          <MontantInput
            value={montant}
            onChange={setMontant}
            ariaLabel={isPayment ? 'Montant' : 'Montant HT'}
            placeholder="0,000"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.ctrlKey) {
                e.preventDefault();
                fill();
              }
            }}
          />
        </Field>
        {!isPayment && (
          <>
            <fieldset>
              <legend className="label">TVA</legend>
              <div className="flex h-10 items-center gap-1 rounded-lg border border-line-strong bg-surface p-1">
                {TAUX_TVA.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setTaux(r)}
                    className={clsx(
                      'num h-full flex-1 whitespace-nowrap rounded-md px-2.5 text-[13px] font-semibold transition-colors',
                      taux === r ? 'bg-brand-600 text-white dark:bg-brand-900' : 'text-ink-soft hover:bg-paper',
                    )}
                    aria-pressed={taux === r}
                  >
                    {r} %
                  </button>
                ))}
              </div>
            </fieldset>
            <Field label={journal.type === 'ventes' ? 'Compte de produit' : 'Compte de charge'}>
              <AccountPicker value={compteHT} onChange={setCompteHT} prefixes={journal.type === 'ventes' ? ['7'] : ['6', '2']} ariaLabel="Compte HT" />
            </Field>
          </>
        )}
        <button type="button" className="btn btn-accent h-10" disabled={montant <= 0} onClick={fill}>
          <Wand2 className="size-4" /> Remplir les lignes
        </button>
      </div>

      {!isPayment && (
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-4 accent-[var(--color-brand-600)]" checked={timbre} onChange={(e) => setTimbre(e.target.checked)} />
            Droit de timbre (1,000 TND)
          </label>
          {montant > 0 && (
            <span className="num text-muted">
              HT <strong className="text-ink">{formatMontant(v.ht)}</strong> · TVA {taux} %{' '}
              <strong className="text-ink">{formatMontant(v.tva)}</strong>
              {v.timbre > 0 && (
                <>
                  {' '}
                  · Timbre <strong className="text-ink">{formatMontant(v.timbre)}</strong>
                </>
              )}{' '}
              · Total TTC <strong className="text-ink">{formatMontant(v.ttc)}</strong>
            </span>
          )}
        </div>
      )}
      {isPayment && !journal.contrepartie && (
        <p className="mt-2 text-xs text-warning-600">
          Ce journal n’a pas de compte de banque ou de caisse : complétez-le dans Journaux.
        </p>
      )}

      <TiersModal
        state={creating ? { mode: 'create', type: kind } : null}
        onClose={() => setCreating(false)}
        onCreated={(t) => setTiersId(t.id)}
      />
    </div>
  );
}

// ───────────────────────────── Folio (journal × month) ─────────────────────────────

function Folio({
  journal,
  mois,
  ecritures,
  selectedId,
  onOpen,
}: {
  journal: Journal;
  mois: string;
  ecritures: Ecriture[];
  selectedId: string | undefined;
  onOpen: (id: string) => void;
}) {
  const { validerEcritures } = useCompta();
  const { lectureSeule } = useCompany();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const drafts = ecritures.filter((e) => e.statut === 'brouillard');
  const total = ecritures.reduce(
    (acc, e) => {
      const t = totaux(e.lignes);
      return { debit: acc.debit + t.debit, credit: acc.credit + t.credit };
    },
    { debit: 0, credit: 0 },
  );
  const ready = drafts.filter((e) => totaux(e.lignes).ecart === 0 && e.lignes.length >= 2 && e.libelle);

  const validateAll = async () => {
    setBusy(true);
    try {
      const done = await validerEcritures(ready);
      toast(`${done.length} écriture${done.length > 1 ? 's' : ''} validée${done.length > 1 ? 's' : ''}`);
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card overflow-hidden" aria-label="Écritures du mois">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
        <h2 className="font-bold">
          {journal.libelle} · {moisLabel(mois)}
        </h2>
        <span className="text-[13px] text-muted">
          {ecritures.length} écriture{ecritures.length > 1 ? 's' : ''}
          {drafts.length > 0 && ` · ${drafts.length} brouillard${drafts.length > 1 ? 's' : ''}`}
        </span>
        {ready.length > 0 && !lectureSeule && (
          <button className="btn btn-secondary ml-auto h-8 px-3 text-[13px]" disabled={busy} onClick={() => void validateAll()}>
            <CheckCircle2 className="size-3.5" /> Valider les brouillards équilibrés ({ready.length})
          </button>
        )}
      </div>
      {ecritures.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-muted">
          <FilePlus2 className="size-7 text-faint" />
          Aucune écriture dans ce journal pour {moisLabel(mois).toLowerCase()}.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-[13px] font-semibold text-brand-800">
                <th className="border-b border-line bg-brand-100 px-4 py-2 pl-5">N°</th>
                <th className="border-b border-line bg-brand-100 px-4 py-2">Date</th>
                <th className="border-b border-line bg-brand-100 px-4 py-2">Pièce</th>
                <th className="border-b border-line bg-brand-100 px-4 py-2">Libellé</th>
                <th className="border-b border-line bg-brand-100 px-4 py-2 text-right">Débit</th>
                <th className="border-b border-line bg-brand-100 px-4 py-2 text-right">Crédit</th>
              </tr>
            </thead>
            <tbody>
              {ecritures.map((e) => {
                const t = totaux(e.lignes);
                return (
                  <tr
                    key={e.id}
                    onClick={() => onOpen(e.id)}
                    className={clsx(
                      'cursor-pointer transition-colors',
                      e.id === selectedId ? 'bg-brand-50 shadow-[inset_3px_0_0_var(--color-accent-500)]' : 'hover:bg-brand-50/60',
                    )}
                  >
                    <td className="border-b border-line/70 px-4 py-2.5 pl-5">
                      {e.statut === 'validee' ? (
                        <span className="font-mono text-[12.5px] font-semibold">{e.numero}</span>
                      ) : (
                        <Badge tone="warning">Brouillard</Badge>
                      )}
                    </td>
                    <td className="num border-b border-line/70 px-4 py-2.5">{formatDate(e.date)}</td>
                    <td className="border-b border-line/70 px-4 py-2.5 text-muted">{e.piece || '—'}</td>
                    <td className="max-w-[22rem] truncate border-b border-line/70 px-4 py-2.5 font-medium">
                      {e.libelle || <span className="text-faint">Sans libellé</span>}
                      {t.ecart !== 0 && <span className="ml-2 text-xs font-semibold text-danger-600">déséquilibrée</span>}
                    </td>
                    <td className="num border-b border-line/70 px-4 py-2.5 text-right">{formatMontantOuVide(t.debit)}</td>
                    <td className="num border-b border-line/70 px-4 py-2.5 text-right">{formatMontantOuVide(t.credit)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <td colSpan={4} className="px-4 py-3 pl-5 text-right text-[13px] text-muted">
                  Total du mois
                </td>
                <td className="num px-4 py-3 text-right">{formatMontant(total.debit)}</td>
                <td className="num px-4 py-3 text-right">{formatMontant(total.credit)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
