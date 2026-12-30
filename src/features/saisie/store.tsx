import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePlanComptable } from '@/features/plan-comptable/store';
import {
  cleanTiers,
  newTiersId,
  sortTiers,
  suggestTiersCompte,
  type Tiers,
  type TiersDraft,
} from '@/features/tiers/model';
import { useCompany } from '@/lib/company';
import { errorMessage } from '@/lib/errors';
import { useCurrentUser } from '@/lib/session';
import {
  cleanEcriture,
  comptesUtilises,
  moisDe,
  moisDeExercice,
  newEcritureId,
  soldesParCompte,
  sortEcritures,
  type Ecriture,
  type EcritureDraft,
  type Solde,
} from './ecritures';
import { defaultJournaux, sortJournaux, type Journal } from './journaux';

/**
 * Journals, tiers and the entries of the selected exercice, for the current company.
 *
 * - Journals and tiers are small lists saved in the background (like the chart of accounts).
 * - Entries are saved one by one and wait for the server: a validated number must
 *   never be shown before it is really given.
 */
export type LoadStatus = 'loading' | 'ready' | 'error';
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface ComptaContextValue {
  status: LoadStatus;
  loadError: string | null;
  retry: () => void;
  saveStatus: SaveStatus;
  saveError: string | null;

  journaux: Journal[];
  saveJournal: (journal: Journal) => void;
  removeJournal: (code: string) => void;

  tiers: Tiers[];
  addTiers: (draft: TiersDraft) => Tiers;
  updateTiers: (id: string, draft: TiersDraft) => void;
  setTiersActif: (id: string, actif: boolean) => void;
  removeTiers: (id: string) => void;

  ecritures: Ecriture[];
  soldes: Map<string, Solde>;
  comptesUtilises: Set<string>;
  /** Saves a draft (new when `existing` is undefined); validates it too when `valider` is true. */
  saveEcriture: (draft: EcritureDraft, existing: Ecriture | undefined, valider: boolean) => Promise<Ecriture>;
  deleteEcriture: (ecriture: Ecriture) => Promise<void>;
  validerEcritures: (ecritures: Ecriture[]) => Promise<Ecriture[]>;
}

const ComptaContext = createContext<ComptaContextValue | null>(null);

const SAVE_DELAY_MS = 600;

export function ComptaProvider({ children }: { children: ReactNode }) {
  const { dataVersion, company, exercice, repo, lectureSeule } = useCompany();
  const { user } = useCurrentUser();
  const plan = usePlanComptable();

  const [status, setStatus] = useState<LoadStatus>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [journaux, setJournaux] = useState<Journal[]>([]);
  const [tiers, setTiers] = useState<Tiers[]>([]);
  const [ecritures, setEcritures] = useState<Ecriture[]>([]);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);

  // Background saves of journals and tiers, grouped like the chart of accounts.
  const journauxRef = useRef<Journal[]>([]);
  const tiersRef = useRef<Tiers[]>([]);
  const dirty = useRef<{ companyId: string; journaux: boolean; tiers: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const job = dirty.current;
    if (!job) return;
    dirty.current = null;
    const j = journauxRef.current;
    const t = tiersRef.current;
    chain.current = chain.current.then(async () => {
      try {
        if (job.journaux) await repo.saveJournaux(job.companyId, j);
        if (job.tiers) await repo.saveTiers(job.companyId, t);
        if (!dirty.current) {
          setSaveStatus('saved');
          setSaveError(null);
        }
      } catch (e) {
        dirty.current ??= job;
        setSaveStatus('error');
        setSaveError(errorMessage(e));
      }
    });
  }, [repo]);

  const schedule = useCallback(
    (what: 'journaux' | 'tiers') => {
      const job = dirty.current ?? { companyId: company.id, journaux: false, tiers: false };
      job[what] = true;
      dirty.current = job;
      setSaveStatus('saving');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [company.id, flush],
  );

  const mois = useMemo(() => moisDeExercice(exercice), [exercice]);
  const moisKey = mois.join(',');

  useEffect(() => {
    flush();
    let cancelled = false;
    setStatus('loading');
    setLoadError(null);
    Promise.all([repo.loadJournaux(company.id), repo.loadTiers(company.id), repo.loadEcritures(company.id, moisKey.split(','))])
      .then(([j, t, e]) => {
        if (cancelled) return;
        journauxRef.current = sortJournaux(j ?? defaultJournaux());
        tiersRef.current = sortTiers(t);
        setJournaux(journauxRef.current);
        setTiers(tiersRef.current);
        setEcritures(sortEcritures(e));
        setStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(errorMessage(err));
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [company.id, moisKey, repo, flush, reloadKey, dataVersion]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current || timer.current) {
        flush();
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      flush();
    };
  }, [flush]);

  const setJ = useCallback(
    (next: Journal[]) => {
      if (lectureSeule) return;
      journauxRef.current = sortJournaux(next);
      setJournaux(journauxRef.current);
      schedule('journaux');
    },
    [schedule, lectureSeule],
  );

  const setT = useCallback(
    (next: Tiers[]) => {
      if (lectureSeule) return;
      tiersRef.current = sortTiers(next);
      setTiers(tiersRef.current);
      schedule('tiers');
    },
    [schedule, lectureSeule],
  );

  const soldes = useMemo(() => soldesParCompte(ecritures), [ecritures]);
  const utilises = useMemo(() => comptesUtilises(ecritures), [ecritures]);

  const replaceLocal = useCallback((changed: Ecriture[], removedId?: string) => {
    setEcritures((prev) => {
      const byId = new Map(prev.map((e) => [e.id, e]));
      if (removedId) byId.delete(removedId);
      for (const e of changed) byId.set(e.id, e);
      return sortEcritures([...byId.values()]);
    });
  }, []);

  const value = useMemo<ComptaContextValue>(
    () => ({
      status,
      loadError,
      retry: () => {
        if (status === 'error') setReloadKey((k) => k + 1);
        else {
          dirty.current ??= { companyId: company.id, journaux: true, tiers: true };
          setSaveStatus('saving');
          flush();
        }
      },
      saveStatus,
      saveError,

      journaux,
      saveJournal: (journal) => {
        const exists = journauxRef.current.some((j) => j.code === journal.code);
        setJ(exists ? journauxRef.current.map((j) => (j.code === journal.code ? journal : j)) : [...journauxRef.current, journal]);
      },
      removeJournal: (code) => setJ(journauxRef.current.filter((j) => j.code !== code)),

      tiers,
      addTiers: (draft) => {
        const clean = cleanTiers(draft);
        const compte = suggestTiersCompte(clean.type, plan.accounts);
        const created: Tiers = { ...clean, id: newTiersId(), compte, actif: true };
        plan.add({ numero: compte, libelle: clean.nom });
        setT([...tiersRef.current, created]);
        return created;
      },
      updateTiers: (id, draft) => {
        const clean = cleanTiers(draft);
        const before = tiersRef.current.find((t) => t.id === id);
        if (!before) return;
        if (before.nom !== clean.nom) plan.update(before.compte, { libelle: clean.nom });
        setT(tiersRef.current.map((t) => (t.id === id ? { ...t, ...clean, type: t.type } : t)));
      },
      setTiersActif: (id, actif) => {
        const t = tiersRef.current.find((x) => x.id === id);
        if (!t) return;
        plan.update(t.compte, { actif });
        setT(tiersRef.current.map((x) => (x.id === id ? { ...x, actif } : x)));
      },
      removeTiers: (id) => {
        const t = tiersRef.current.find((x) => x.id === id);
        if (!t) return;
        if (!utilises.has(t.compte)) plan.remove(t.compte);
        setT(tiersRef.current.filter((x) => x.id !== id));
      },

      ecritures,
      soldes,
      comptesUtilises: utilises,
      saveEcriture: async (draft, existing, valider) => {
        const clean = cleanEcriture(draft);
        const now = new Date().toISOString();
        const ecriture: Ecriture = {
          ...clean,
          id: existing?.id ?? newEcritureId(),
          statut: 'brouillard',
          numero: '',
          creePar: existing?.creePar ?? user.nom,
          creeLe: existing?.creeLe ?? now,
          validePar: '',
          valideLe: '',
        };
        await repo.saveEcriture(company.id, ecriture, existing ? moisDe(existing.date) : undefined);
        replaceLocal([ecriture]);
        if (!valider) return ecriture;
        const [done] = await repo.validerEcritures(company.id, exercice.annee, [ecriture], user.nom);
        if (done) replaceLocal([done]);
        return done ?? ecriture;
      },
      deleteEcriture: async (ecriture) => {
        await repo.deleteEcriture(company.id, ecriture);
        replaceLocal([], ecriture.id);
      },
      validerEcritures: async (list) => {
        const done = await repo.validerEcritures(company.id, exercice.annee, list, user.nom);
        replaceLocal(done);
        return done;
      },
    }),
    [
      status,
      loadError,
      saveStatus,
      saveError,
      journaux,
      tiers,
      ecritures,
      soldes,
      utilises,
      company.id,
      exercice.annee,
      flush,
      setJ,
      setT,
      plan,
      repo,
      user.nom,
      replaceLocal,
    ],
  );

  return <ComptaContext.Provider value={value}>{children}</ComptaContext.Provider>;
}

export function useCompta() {
  const ctx = useContext(ComptaContext);
  if (!ctx) throw new Error('useCompta must be used inside <ComptaProvider>');
  return ctx;
}
