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
  Upload,
  UserPlus,
  Wand2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, ConfirmDialog, PageHeader, useToast } from '@/components/ui';
import { useFermeture } from '@/components/useFermeture';
import { normalize } from '@/features/plan-comptable/accounts';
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
import { ChangementJournal, raisons } from './ChangementJournal';
import { LibelleTiers, typesDeTiers } from './LibelleTiers';
import { ListeFolios, NouvelleSaisie } from './ListeFolios';
import { JournalCode, JournalModal, type JournalModalState } from './JournauxPage';
import { JOURNAL_TYPES, type Journal, type JournalType } from './journaux';
import { MontantInput } from './MontantInput';
import { AccountPicker, ComptaGate, Field, useAccountLabel, type AccountPickerHandle, type GroupeComptes } from './shared';
import { dernierNumero, numerosDe, numerosLibres } from './stockage';
import { useCompta } from './store';

export default function SaisiePage() {
  return (
    <ComptaGate title="Saisie de journaux">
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
  const { exercice, company } = useCompany();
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
    importer: { run: () => navigate('/app/saisie/importer'), titre: 'Importer des journaux depuis Excel ou CSV' },
    ...(!journal && { ajouter: { run: () => setModal({ mode: 'create' }), titre: 'Ajouter un journal' } }),
    exporter: folio.length > 0 && {
      run: () => download(`${journalCode}-${moisCourant}-${company.code}.csv`, ecrituresToCsv(folio)),
      titre: 'Exporter les écritures du mois pour Excel',
    },
  });

  if (!journal) {
    return (
      <>
        <ChoixJournal actifs={actifs} ecritures={ecritures} mois={moisCourant} lesMois={mois} ouvert={exercice.statut !== 'cloture'} onModal={setModal} />
        <JournalModal state={modal} onClose={() => setModal(null)} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={journal.libelle}
        description="Ctrl + Entrée valide la pièce, Ctrl + S l’enregistre en brouillard."
        actions={
          <>
            <BoutonImporter />
            <Link to={`/app/saisie/ecritures?journal=${encodeURIComponent(journal.code)}`} className="btn btn-secondary">
              <Files className="size-4" /> Toutes les pièces
            </Link>
          </>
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

      {exercice.statut === 'cloture' ? (
        <div className="card mb-4 flex items-center gap-3 p-4 text-sm text-muted">
          <Lock className="size-4" /> L’exercice {exercice.annee} est clôturé : la saisie est fermée.
        </div>
      ) : (
        <EcritureForm
          key={`${journal.code}|${moisCourant}|${editing?.id ?? 'new'}`}
          journal={journal}
          mois={moisCourant}
          editing={editing}
          folio={folio}
          onDone={() => setParam({ id: null })}
          onOpen={(id) => setParam({ id })}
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

function BoutonImporter() {
  return (
    <Link to="/app/saisie/importer" className="btn btn-secondary">
      <Upload className="size-4" /> Importer un fichier
    </Link>
  );
}

/** First screen of the page: one card per journal, then the months already started. */
function ChoixJournal({
  actifs,
  ecritures,
  mois,
  lesMois,
  ouvert,
  onModal,
}: {
  actifs: Journal[];
  ecritures: Ecriture[];
  mois: string;
  /** Months of the exercice. */
  lesMois: string[];
  /** The exercice is not closed. */
  ouvert: boolean;
  onModal: (state: JournalModalState) => void;
}) {
  const [nouvelle, setNouvelle] = useState(false);
  const duMois = ecritures.filter((e) => moisDe(e.date) === mois);
  const activite = (code: string) => {
    const pieces = duMois.filter((e) => e.journal === code);
    const brouillards = pieces.filter((e) => e.statut === 'brouillard').length;
    if (pieces.length === 0) return 'Aucune pièce';
    return [`${pieces.length} pièce${pieces.length > 1 ? 's' : ''}`, brouillards > 0 && `${brouillards} en brouillard`].filter(Boolean).join(', ');
  };
  return (
    <>
      <PageHeader title="Saisie de journaux" description={`Choisissez un journal. ${moisLabel(mois)}.`}
        actions={
          <>
            <BoutonImporter />
            {ouvert && (
              <button type="button" className="btn btn-primary" onClick={() => setNouvelle(true)}>
                <Plus className="size-4" /> Nouvelle saisie
              </button>
            )}
          </>
        }
      />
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
        <li className="flex">
          <button
            type="button"
            className="flex min-h-[104px] flex-1 items-center justify-center gap-2.5 rounded-[18px] border border-dashed border-line-strong px-5 font-semibold text-brand-700 transition-colors hover:border-brand-400 hover:bg-brand-50"
            onClick={() => onModal({ mode: 'create' })}
          >
            <Plus className="size-5" /> Ajouter un journal
          </button>
        </li>
      </ul>
      <ListeFolios lien={lienJournal} />
      {nouvelle && <NouvelleSaisie actifs={actifs} lesMois={lesMois} moisInitial={mois} lien={lienJournal} onClose={() => setNouvelle(false)} />}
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
            <button role="menuitem" type="button" className={item} onClick={() => ouvrirModal({ mode: 'edit', journal })}>
              <Pencil className="size-[18px]" /> Modifier ce journal
            </button>
            <button role="menuitem" type="button" className={item} onClick={() => ouvrirModal({ mode: 'create' })}>
              <Plus className="size-[18px]" /> Ajouter un journal
            </button>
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

const brouillonDe = (e: Ecriture): EcritureDraft => ({
  journal: e.journal,
  date: e.date,
  ordre: e.ordre || undefined,
  piece: e.piece,
  libelle: e.libelle,
  lignes: e.lignes.map((l) => ({ ...l })),
});

/** What the user can change, to know whether something is not saved. */
const contenu = (d: EcritureDraft) => JSON.stringify([d.date, d.ordre, d.piece, d.libelle, d.lignes]);

const SANS_TYPE: Tiers['type'][] = [];

function EcritureForm({
  journal,
  mois,
  editing,
  folio,
  onDone,
  onOpen,
}: {
  journal: Journal;
  mois: string;
  editing: Ecriture | undefined;
  /** Entries of this journal and month. */
  folio: Ecriture[];
  onDone: () => void;
  onOpen: (id: string) => void;
}) {
  const compta = useCompta();
  const { accounts, status: planStatus } = usePlanComptable();
  const { exercice } = useCompany();
  const toast = useToast();
  const label = useAccountLabel();
  const validee = editing?.statut === 'validee';
  /** Draft of a journal closed since: readable, and editable once the journal is reopened. */
  const ferme = !validee && !journal.actif;
  const locked = validee || ferme;

  const [draft, setDraft] = useState<EcritureDraft>(() => (editing ? brouillonDe(editing) : newDraft(journal, mois)));
  /** null until a save is tried; then errors are shown live (true = validation rules). */
  const [checkMode, setCheckMode] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<'draft' | 'valider' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Changes after each new entry, to empty the quick-entry fields. */
  const [rapideKey, setRapideKey] = useState(0);
  /** An amount is typed in the quick entry: leaving would lose it. */
  const [rapide, setRapide] = useState(false);
  /** Customer or supplier chosen in the label, for the quick entry. */
  const [tiersChoisi, setTiersChoisi] = useState<Tiers | null>(null);
  const [nouveauTiers, setNouveauTiers] = useState<{ type: Tiers['type']; nom: string } | null>(null);
  const { proteger, changementJournal } = useShell();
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

  // N° de pièce: one sequence per journal and exercice. Nothing typed = the next one.
  const utilises = useMemo(() => numerosDe(compta.ecritures, journal.code), [compta.ecritures, journal.code]);
  const dernier = dernierNumero(utilises);
  const libres = useMemo(() => numerosLibres(utilises), [utilises]);
  const numeroPris = draft.ordre !== undefined && draft.ordre !== editing?.ordre && utilises.has(draft.ordre);

  const types = useMemo(() => (locked ? SANS_TYPE : typesDeTiers(journal.type)), [locked, journal.type]);
  /** The account goes on the line already meant for a tiers, else on the first free line. */
  const choisirTiers = (tiers: Tiers, libelle: string) => {
    setTiersChoisi(tiers);
    setDraft((d) => {
      const collectif = tiers.type === 'client' ? '411' : '401';
      let i = d.lignes.findIndex((l) => l.compte.startsWith(collectif));
      if (i < 0) i = d.lignes.findIndex((l) => !l.compte);
      const lignes = i < 0 ? [...d.lignes, { ...emptyLigne(), compte: tiers.compte }] : d.lignes.map((l, k) => (k === i ? { ...l, compte: tiers.compte } : l));
      return { ...d, libelle, lignes };
    });
  };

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

  const vider = (date?: string) => {
    const vierge = newDraft(journal, mois);
    setDraft(date ? { ...vierge, date } : vierge);
    setCheckMode(null);
    setTiersChoisi(null);
    setRapideKey((k) => k + 1);
  };

  /** Saves the form. The number shown is reserved with the entry: if someone took it first, the next one is given. */
  const enregistrer = async (valider: boolean) => {
    const prevu = draft.ordre ?? dernier + 1;
    const saved = await compta.saveEcriture({ ...draft, ordre: prevu }, editing, valider, draft.ordre !== undefined);
    if (saved.ordre !== prevu) toast(`Le n° ${prevu} vient d’être pris : cette pièce a reçu le n° ${saved.ordre}.`);
    return saved;
  };

  const save = async (valider: boolean) => {
    if (locked || busy || planStatus !== 'ready') return;
    const found = validateEcriture(draft, ctx, valider);
    setCheckMode(valider);
    if (hasErrors(found) || numeroPris) return;
    setBusy(valider ? 'valider' : 'draft');
    try {
      const saved = await enregistrer(valider);
      toast(`Pièce n° ${saved.ordre} ${saved.statut === 'validee' ? 'validée' : editing ? 'mise à jour' : 'enregistrée en brouillard'}`);
      if (editing) onDone();
      else {
        // Next entry: same journal and date, empty fields.
        vider(draft.date);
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
      toast(`Brouillard supprimé : le n° ${editing.ordre} est de nouveau libre`);
      onDone();
    } catch (e) {
      toast(errorMessage(e), 'danger');
    }
  };

  const vide = !draft.piece.trim() && !draft.libelle.trim() && draft.lignes.every(isEmptyLigne);
  const modifie =
    !locked &&
    (rapide || (editing ? contenu(draft) !== contenu(brouillonDe(editing)) : !vide));
  // The opening balance is validated on its own page.
  const enAttente = journal.type === 'an' || ferme ? [] : folio.filter((e) => e.statut === 'brouillard' && !(modifie && e.id === editing?.id));

  const validerEtChanger = async (continuer: () => void) => {
    setBusy('valider');
    try {
      if (modifie) {
        await enregistrer(true);
        // Saved: if the next step fails, a second click must not create it again.
        if (!editing) vider();
      }
      if (enAttente.length > 0) await compta.validerEcritures(enAttente);
      const n = enAttente.length + (modifie ? 1 : 0);
      if (n > 0) toast(`${n} écriture${n > 1 ? 's' : ''} validée${n > 1 ? 's' : ''}`);
      continuer();
    } catch (e) {
      toast(errorMessage(e), 'danger');
      setBusy(null);
    }
  };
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
    aValider: modifie || enAttente.length > 0,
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
          {editing ? `Pièce n° ${editing.ordre}` : 'Nouvelle pièce'}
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

      <div className="grid items-start gap-4 px-5 pt-4 sm:grid-cols-2 xl:grid-cols-[10.5rem_9rem_12rem_1fr]">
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
        <div>
          <Field label="N° de pièce" error={numeroPris ? `Le n° ${draft.ordre} est déjà utilisé.` : shown?.ordre}>
            <input
              className="input num font-semibold"
              inputMode="numeric"
              value={draft.ordre ?? (editing ? '' : dernier + 1)}
              disabled={locked}
              aria-invalid={numeroPris || undefined}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/\D/g, '').slice(0, 6));
                setDraft((d) => ({ ...d, ordre: n || undefined }));
              }}
            />
          </Field>
          {!locked && (
            <p className="mt-1 text-xs text-muted">
              {dernier > 0 ? `Dernier n° utilisé : ${dernier}` : 'Première pièce du journal'}
              {libres.length > 0 && (
                <span className="block">
                  {libres.length > 1 ? 'Numéros libres : ' : 'Numéro libre : '}
                  {libres.map((n, i) => (
                    <span key={n}>
                      {i > 0 && ', '}
                      <button
                        type="button"
                        className="num px-0.5 font-semibold text-brand-700 underline underline-offset-2"
                        title={`Donner le n° ${n} à cette pièce`}
                        onClick={() => setDraft((d) => ({ ...d, ordre: n }))}
                      >
                        {n}
                      </button>
                    </span>
                  ))}
                </span>
              )}
            </p>
          )}
        </div>
        <Field label="N° de facture / Référence" error={shown?.piece}>
          <input
            ref={pieceRef}
            className="input"
            value={draft.piece}
            disabled={locked}
            onChange={(e) => setDraft((d) => ({ ...d, piece: e.target.value }))}
            placeholder="Facultatif"
          />
        </Field>
        <Field label="Libellé" error={shown?.libelle}>
          <LibelleTiers
            value={draft.libelle}
            onChange={(libelle) => setDraft((d) => ({ ...d, libelle }))}
            tiers={compta.tiers}
            types={types}
            onTiers={choisirTiers}
            onCreer={(type, nom) => setNouveauTiers({ type, nom })}
            disabled={locked}
            placeholder={types.length > 1 ? 'Nom du client ou du fournisseur' : types[0] ? `Nom du ${types[0]}` : 'Libellé de l’écriture'}
          />
        </Field>
      </div>

      {!locked && saisieRapideDisponible(journal.type) && (
        <SaisieRapide
          onSaisie={setRapide}
          key={rapideKey}
          journal={journal}
          libelle={draft.libelle}
          tiersChoisi={tiersChoisi}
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
        message={`La pièce n° ${editing?.ordre ?? ''} sera supprimée définitivement et son numéro sera de nouveau libre.`}
        confirmLabel="Supprimer"
        danger
      />
      <TiersModal
        state={nouveauTiers && { mode: 'create', ...nouveauTiers }}
        onClose={() => setNouveauTiers(null)}
        onCreated={(cree) => choisirTiers(cree, nouveauTiers ? draft.libelle.replace(nouveauTiers.nom, cree.nom) : draft.libelle)}
      />
      {changementJournal && (
        <ChangementJournal
          journal={journal.libelle}
          mois={moisLabel(mois)}
          saisie={
            modifie
              ? {
                  titre: `${editing ? `N° ${editing.ordre}, modifiée` : 'Saisie en cours'} · ${draft.libelle.trim() || 'Sans libellé'}`,
                  modification: Boolean(editing),
                  importee: Boolean(editing?.importId),
                  raisons: [
                    ...(rapide ? ['La saisie rapide n’est pas terminée : cliquez sur « Remplir les lignes ».'] : []),
                    ...(numeroPris ? [`Le n° ${draft.ordre} est déjà utilisé.`] : []),
                    ...(rapide && vide ? [] : raisons(validateEcriture(draft, ctx, true))),
                  ],
                }
              : null
          }
          brouillards={enAttente}
          ctx={ctx}
          busy={busy !== null}
          onValider={() => void validerEtChanger(changementJournal.continuer)}
          onRester={changementJournal.rester}
          onAbandonner={() => {
            if (!editing) return vider();
            setDraft(brouillonDe(editing));
            setCheckMode(null);
            setRapideKey((k) => k + 1);
          }}
          onSupprimer={(e) => void compta.deleteEcriture(e).catch((err) => toast(errorMessage(err), 'danger'))}
          onCorriger={(e) => {
            changementJournal.rester();
            onOpen(e.id);
          }}
        />
      )}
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

const COMPTES_PRODUIT: GroupeComptes[] = [{ titre: 'Produits (classe 7)', prefixes: ['7'] }];
const COMPTES_CHARGE: GroupeComptes[] = [
  { titre: 'Charges (classe 6)', prefixes: ['6'] },
  { titre: 'Immobilisations (classe 2)', prefixes: ['2'] },
];

/**
 * Three fields → the lines. Achats / ventes: tiers + HT + taux de TVA (+ timbre).
 * Banque / caisse: tiers + montant, encaissement or décaissement.
 */
function SaisieRapide({
  journal,
  libelle,
  tiersChoisi,
  onFill,
  onSaisie,
}: {
  /** Chosen in the label of the entry. */
  tiersChoisi: Tiers | null;
  /** Tells whether an amount is typed here. */
  onSaisie: (enCours: boolean) => void;
  journal: Journal;
  libelle: string;
  onFill: (lignes: LigneEcriture[], libelle: string) => void;
}) {
  const { tiers } = useCompta();
  const isPayment = journal.type === 'banque' || journal.type === 'caisse';
  const [encaissement, setEncaissement] = useState(tiersChoisi?.type !== 'fournisseur');
  const kind: Tiers['type'] = isPayment ? (encaissement ? 'client' : 'fournisseur') : journal.type === 'ventes' ? 'client' : 'fournisseur';
  const [tiersId, setTiersId] = useState(tiersChoisi?.id ?? '');
  useEffect(() => {
    if (!tiersChoisi) return;
    setEncaissement(tiersChoisi.type === 'client');
    setTiersId(tiersChoisi.id);
  }, [tiersChoisi]);
  const [montant, setMontant] = useState<Millimes>(0);
  const [taux, setTaux] = useState<TauxTva>(19);
  const [timbre, setTimbre] = useState(journal.type === 'ventes');
  const [compteHT, setCompteHT] = useState(journal.type === 'ventes' ? COMPTES.ventes : COMPTES.achats);
  const [creating, setCreating] = useState(false);
  useEffect(() => onSaisie(montant > 0), [montant, onSaisie]);

  const choices = tiers.filter((t) => t.type === kind && t.actif);
  const chosen = choices.find((t) => t.id === tiersId);
  const compteTiers = chosen?.compte ?? (kind === 'client' ? COMPTES.clients : COMPTES.fournisseurs);
  /** The label was rewritten after choosing a name in it: the account did not follow. */
  const aVerifier = chosen && chosen.id === tiersChoisi?.id && libelle.trim() !== '' && !normalize(libelle).includes(normalize(chosen.nom)) ? chosen : null;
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

      {aVerifier && (
        <p role="status" className="mb-3 rounded-xl bg-warning-50 px-3 py-2 text-[13px] text-warning-600">
          Le libellé ne contient plus « {aVerifier.nom} ». Vérifiez le {kind} choisi : {aVerifier.compte}.
        </p>
      )}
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
              <AccountPicker value={compteHT} onChange={setCompteHT} groupes={journal.type === 'ventes' ? COMPTES_PRODUIT : COMPTES_CHARGE} ariaLabel={journal.type === 'ventes' ? 'Compte de produit' : 'Compte de charge'} />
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
        {ready.length > 0 && (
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
                <th className="border-b border-line bg-brand-100 px-4 py-2 pl-5">N° de pièce</th>
                <th className="border-b border-line bg-brand-100 px-4 py-2">Date</th>
                <th className="border-b border-line bg-brand-100 px-4 py-2">Référence</th>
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
                      <span className="num mr-2 font-semibold">{e.ordre}</span>
                      {e.statut === 'brouillard' && <Badge tone="warning">Brouillard</Badge>}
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
