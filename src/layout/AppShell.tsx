import clsx from 'clsx';
import { ShieldCheck, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Outlet, useBlocker, useLocation, useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '@/components/ui';
import { VerifyEmailHint } from '@/features/societes/InvitationCard';
import { CommandPalette } from '@/layout/CommandPalette';
import { useCompany } from '@/lib/company';
import { pageOf, type Commande } from '@/lib/navigation';
import { useCurrentUser, useSession } from '@/lib/session';
import { annulerDemande, demanderAction, estModifie, resteAValider, runPageAction, useActionsVisibles, type ActionId } from './actions';
import { ActionsPanel, BOUTONS, type BoutonId, type EtatBouton } from './ActionsPanel';
import { Calculatrice, ChoixImport, PremiersPas, RaccourcisClavier } from './Dialogues';
import { MenuBar } from './MenuBar';
import { cleNote, NotesDrawer, useNotes } from './Notes';
import { ACCUEIL, useOnglets, type Onglet } from './onglets';
import { Rail } from './Rail';
import { ShellContext } from './shell';

/** The super admin is in a company that is not theirs: always visible, with the way out. */
function VisiteBanner() {
  const { company, enVisite } = useCompany();
  if (!enVisite) return null;
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-accent-50 px-4 py-2 text-sm text-accent-700">
      <ShieldCheck className="size-4 shrink-0" />
      <p className="min-w-0 flex-1 basis-60">
        Vous travaillez dans <strong>{company.raisonSociale}</strong> en tant qu’administrateur : vos modifications sont réelles.
      </p>
      <Link to="/admin" className="font-semibold underline underline-offset-2">
        Quitter la société
      </Link>
    </div>
  );
}

/** Unverified e-mail and local-mode notices, at the top of the page. */
function SessionBanner() {
  const { user, isDemo } = useCurrentUser();
  if (isDemo) {
    return (
      <p className="mb-4 rounded-xl bg-accent-50 px-4 py-2 text-sm text-accent-700">
        Mode local (développement) : Firebase n’est pas configuré, les données restent dans ce navigateur.
      </p>
    );
  }
  if (!user.emailVerified) {
    return (
      <div className="mb-4 rounded-xl bg-warning-50 px-4 py-2 text-sm text-warning-600">
        <VerifyEmailHint compact />
      </div>
    );
  }
  return null;
}

function Onglets({ onglets, onFermer }: { onglets: Onglet[]; onFermer: (path: string) => void }) {
  const { pathname } = useLocation();
  const ref = useRef<HTMLElement>(null);
  // Many tabs: slide the row (never the page) so the current one stays in sight.
  useEffect(() => {
    const nav = ref.current;
    const actif = nav?.querySelector<HTMLElement>('[data-actif]');
    if (nav && actif) nav.scrollLeft = actif.offsetLeft - nav.offsetLeft - (nav.clientWidth - actif.offsetWidth) / 2;
  }, [pathname, onglets]);
  const tab = (active: boolean) =>
    clsx(
      'flex h-11 shrink-0 items-center rounded-xl border text-[15px] font-semibold',
      active ? 'border-line bg-surface text-brand-800' : 'border-transparent text-muted hover:text-ink',
    );
  return (
    <nav ref={ref} aria-label="Pages ouvertes" className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none]">
      <Link to={ACCUEIL} data-actif={pathname === ACCUEIL || undefined} className={clsx(tab(pathname === ACCUEIL), 'px-4')} aria-current={pathname === ACCUEIL ? 'page' : undefined}>
        Accueil
      </Link>
      {onglets.map((o) => {
        const label = pageOf(o.path)?.label ?? o.path;
        const active = o.path === pathname;
        return (
          <span key={o.path} data-actif={active || undefined} className={tab(active)}>
            <Link to={o.path + o.search} className="flex h-full items-center pl-4 pr-1" aria-current={active ? 'page' : undefined}>
              {label}
            </Link>
            <button
              type="button"
              className="grid h-full w-9 place-items-center rounded-xl text-muted hover:text-ink"
              aria-label={`Fermer ${label}`}
              title={`Fermer ${label}`}
              onClick={() => onFermer(o.path)}
            >
              <X className="size-4" />
            </button>
          </span>
        );
      })}
    </nav>
  );
}

/** Typing in a field: Échap and Suppr belong to the field, not to the page. */
function enSaisie(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el?.closest) return false;
  const input = el.closest('input');
  if (input) return !['checkbox', 'radio', 'button', 'submit'].includes(input.type);
  return Boolean(el.closest('textarea, select, [contenteditable=true]'));
}

/** The entry page shows one journal at a time (?journal=ACH): changing it leaves the entry. */
const journalDe = (search: string) => new URLSearchParams(search).get('journal');

type Dialogue = 'recherche' | 'calculatrice' | 'raccourcis' | 'premiers-pas' | 'import' | 'notes';

const DEFAUTS: Record<ActionId, string> = {
  ouvrir: 'Ouvrir une page ou un compte',
  ajouter: 'Saisir une nouvelle pièce',
  supprimer: 'Sélectionnez d’abord ce que vous voulez supprimer',
  imprimer: 'Imprimer cette page',
  importer: 'Importer un fichier',
  exporter: 'Rien à exporter sur cette page',
};

/** The frame: menu bar + shortcuts (reversed L), open pages, and the same action buttons everywhere. */
export default function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { signOut } = useSession();
  const { company, exercice } = useCompany();
  const visibles = useActionsVisibles();
  const notes = useNotes();
  const { onglets, fermer } = useOnglets();
  const [dialogue, setDialogue] = useState<Dialogue | null>(null);
  const [societes, setSocietes] = useState(false);
  const [creating, setCreating] = useState(false);
  /** What to do once the user accepts to lose what is not saved. */
  const [perte, setPerte] = useState<(() => void) | null>(null);
  const autorise = useRef(false);
  /** The dialog closes after a confirmation too: that must not undo the navigation. */
  const confirme = useRef(false);
  const aValiderIci = useRef(false);
  // Links, menus and the browser's Back button all go through here.
  const blocker = useBlocker(({ currentLocation: ici, nextLocation: la }) => {
    if (autorise.current) return false;
    if (ici.pathname !== la.pathname) return estModifie();
    if (journalDe(ici.search) === journalDe(la.search)) return false;
    // The opening balance has nothing to validate here: leaving it only warns about what is not saved.
    aValiderIci.current = resteAValider();
    return aValiderIci.current || estModifie();
  });
  const [aside, setAside] = useState<HTMLElement | null>(null);

  const page = pageOf(pathname);
  const closeDialogue = useCallback(() => setDialogue(null), []);

  const proteger = useCallback((run: () => void) => {
    if (estModifie()) setPerte(() => run);
    else run();
  }, []);

  const executer = useCallback(
    (commande: Commande) => {
      if (commande === 'societes') setSocietes(true);
      else if (commande === 'nouvelle-societe') proteger(() => setCreating(true));
      else if (commande === 'rechercher') setDialogue('recherche');
      else if (commande === 'importer') setDialogue('import');
      else if (commande === 'quitter') proteger(() => void signOut().then(() => navigate('/')));
      else setDialogue(commande);
    },
    [navigate, proteger, signOut],
  );
  // Another journal: the entry page asks to validate first (its own dialog replaces the one below).
  const autreJournal = blocker.state === 'blocked' && blocker.location.pathname === pathname && aValiderIci.current;
  const changementJournal = useMemo(
    () => (autreJournal ? { continuer: () => blocker.proceed?.(), rester: () => blocker.reset?.() } : null),
    [autreJournal, blocker],
  );
  const shell = useMemo(() => ({ executer, proteger, changementJournal, aside }), [executer, proteger, changementJournal, aside]);

  const demanderFermeture = (path: string) => {
    if (path === pathname) proteger(() => fermer(path));
    else fermer(path);
  };

  const lancer = (id: BoutonId) => {
    if (!etats[id].actif) return;
    if (id === 'fermer') return demanderFermeture(pathname);
    if (id === 'notes') return setDialogue('notes');
    if (runPageAction(id)) return;
    if (id === 'ouvrir') setDialogue('recherche');
    else if (id === 'ajouter') {
      navigate('/app/saisie');
    } else if (id === 'imprimer') window.print();
    else if (id === 'importer') setDialogue('import');
  };

  const etats = Object.fromEntries(
    BOUTONS.map(({ id }): [BoutonId, EtatBouton] => {
      if (id === 'fermer') return [id, { actif: pathname !== ACCUEIL, titre: 'Fermer cette page' }];
      if (id === 'notes') return [id, { actif: true, titre: 'Notes de cette page', point: Boolean(notes.notes[cleNote(pathname)]) }];
      const own = visibles[id];
      const defaut = id !== 'supprimer' && id !== 'exporter';
      return [id, { actif: own === undefined ? defaut : own !== false && !own.inactif, titre: (own && own.titre) || DEFAUTS[id] }];
    }),
  ) as Record<BoutonId, EtatBouton>;

  // Keyboard: read the latest handlers, listen once.
  const lancerRef = useRef(lancer);
  lancerRef.current = lancer;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDialogue((d) => (d === 'recherche' ? null : d === null ? 'recherche' : d));
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      const b = BOUTONS.find((x) => x.key && x.key === e.key);
      if (!b) return;
      // A dialog, a menu or a list is open: the key is for it.
      if (document.querySelector('[role=dialog], [role=menu], [role=listbox], [data-menu-ouvert]')) return;
      if ((b.id === 'fermer' || b.id === 'supprimer') && enSaisie(e.target)) return;
      e.preventDefault();
      lancerRef.current(b.id);
    };
    // Capture: runs before the dialogs close themselves on the same key press.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Braces matter: recent browsers return a promise from scrollTo, which is not a clean-up.
  useEffect(() => {
    window.scrollTo(0, 0);
    autorise.current = false;
    annulerDemande(pathname);
  }, [pathname]);

  // Closing or reloading the browser tab: the browser asks with its own message.
  useEffect(() => {
    if (!visibles.modifie) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [visibles.modifie]);

  const bloque = blocker.state === 'blocked' && !autreJournal;

  return (
    <ShellContext.Provider value={shell}>
      <div className="min-h-screen bg-brand-950 print:bg-white">
        <MenuBar onCommande={executer} societes={{ open: societes, setOpen: setSocietes, creating, setCreating }} />
        <div className="flex flex-col lg:flex-row">
          <Rail onCommande={executer} />
          <main className="min-h-[calc(100dvh-60px)] min-w-0 flex-1 rounded-t-[20px] bg-paper px-3 pb-10 pt-4 sm:px-5 lg:rounded-none lg:rounded-tl-[28px] lg:pl-7 lg:pr-6 lg:pt-5 print:m-0 print:bg-white print:p-0">
            <div aria-hidden className="pointer-events-none sticky top-[60px] z-20 hidden h-0 lg:block print:hidden">
              <div className="frame-corner absolute -left-7 -top-5 size-7" />
            </div>
            <div className="print:hidden">
              <Onglets onglets={onglets} onFermer={demanderFermeture} />
              <VisiteBanner />
              <SessionBanner />
            </div>
            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:gap-5">
              <div className="order-last min-w-0 flex-1 xl:order-first">
                <p className="print-company mb-3 hidden text-sm font-semibold print:block">
                  {company.raisonSociale}, exercice {exercice.annee}
                </p>
                <Outlet />
              </div>
              <aside className="flex min-w-0 shrink-0 flex-col gap-3.5 xl:sticky xl:top-20 xl:max-h-[calc(100dvh-96px)] xl:w-[216px] xl:overflow-y-auto xl:[scrollbar-width:none] print:hidden">
                <ActionsPanel etats={etats} onRun={lancer} />
                <div ref={setAside} className="flex shrink-0 flex-col gap-3.5 empty:hidden" />
              </aside>
            </div>
          </main>
        </div>
      </div>

      <CommandPalette open={dialogue === 'recherche'} onClose={closeDialogue} />
      <Calculatrice open={dialogue === 'calculatrice'} onClose={closeDialogue} />
      <RaccourcisClavier open={dialogue === 'raccourcis'} onClose={closeDialogue} />
      <PremiersPas open={dialogue === 'premiers-pas'} onClose={closeDialogue} />
      <ChoixImport
        open={dialogue === 'import'}
        onClose={closeDialogue}
        onChoix={(path, direct) => {
          closeDialogue();
          if (path === pathname) runPageAction('importer');
          else {
            if (direct) demanderAction(path, 'importer');
            navigate(path);
          }
        }}
      />
      <NotesDrawer
        open={dialogue === 'notes'}
        onClose={closeDialogue}
        page={page?.label ?? 'Accueil'}
        cle={cleNote(pathname)}
        notes={notes}
      />
      <ConfirmDialog
        open={perte !== null || bloque}
        onClose={() => {
          setPerte(null);
          if (confirme.current) confirme.current = false;
          else if (bloque) {
            blocker.reset();
            annulerDemande(pathname);
          }
        }}
        onConfirm={() => {
          confirme.current = true;
          if (bloque) blocker.proceed();
          else if (perte) {
            autorise.current = true;
            perte();
            // The page may stay the same (another journal, another company).
            setTimeout(() => (autorise.current = false), 0);
          }
        }}
        title="Quitter sans enregistrer ?"
        message="Ce que vous avez saisi sur cette page n’est pas enregistré et sera perdu."
        confirmLabel="Quitter sans enregistrer"
        danger
      />
    </ShellContext.Provider>
  );
}
