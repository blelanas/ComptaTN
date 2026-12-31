import clsx from 'clsx';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, PageHeader, useToast } from '@/components/ui';
import { TH, useLibelles } from '@/features/consultation/shared';
import { usePlanComptable } from '@/features/plan-comptable/store';
import { moisDeExercice, newEcritureId, sortEcritures, totaux, type Ecriture } from '@/features/saisie/ecritures';
import { JOURNAL_TYPES, type Journal, type JournalType } from '@/features/saisie/journaux';
import { AccountPicker, ComptaGate } from '@/features/saisie/shared';
import { avecNumeros } from '@/features/saisie/stockage';
import { useCompta } from '@/features/saisie/store';
import { exerciceDe, formatDate, type Exercice } from '@/features/societes/model';
import { usePageActions } from '@/layout/actions';
import { useCompany } from '@/lib/company';
import { errorMessage } from '@/lib/errors';
import { formatMontant } from '@/lib/money';
import { useCurrentUser } from '@/lib/session';
import { CHAMPS_JOURNAL, colonnesManquantes, trouverDisposition, trouverEntetes, type ChampJournal, type Colonnes, type Disposition } from './colonnes';
import { Chiffre, ChoisirColonnes, ChoisirFichier, Etapes, Message, Pied, pluriel, type Fichier } from './commun';
import { tiersDesComptes, useEnregistrerImport, A_RECHARGER } from './enregistrer';
import { HistoriqueImports } from './HistoriqueImports';
import { aCreerPour, choixInitial, CREER, lirePieces, resoudre, type Choix, type PieceImport } from './journaux';
import { telechargerModele } from './modeles';

export default function ImportJournauxPage() {
  return (
    <ComptaGate title="Importer des journaux">
      <ImportJournaux />
    </ComptaGate>
  );
}

const DISPOSITIONS: { id: Disposition; titre: string; texte: string }[] = [
  { id: 'compte', titre: 'Une ligne par compte', texte: 'Journal comptable : compte, débit, crédit.' },
  { id: 'facture', titre: 'Une ligne par facture', texte: 'Achats ou ventes : HT, TVA, TTC.' },
  { id: 'tresorerie', titre: 'Une ligne par règlement', texte: 'Banque ou caisse : entrée, sortie.' },
];

type Vue = PieceImport['statut'];
const VUES: { id: Vue; label: string }[] = [
  { id: 'valide', label: 'Valides' },
  { id: 'doublon', label: 'Doublons possibles' },
  { id: 'erreur', label: 'Erreurs' },
];
const PAR_PAGE = 100;

function ImportJournaux() {
  const { company, exercice, setExercice } = useCompany();
  const { user, repo } = useCurrentUser();
  const { journaux, tiers } = useCompta();
  const plan = usePlanComptable();
  const navigate = useNavigate();
  const toast = useToast();
  const enregistrer = useEnregistrerImport();

  const [etape, setEtape] = useState(0);
  const [fichier, setFichier] = useState<Fichier | null>(null);
  const [feuille, setFeuille] = useState(0);
  const [disposition, setDisposition] = useState<Disposition>('compte');
  const [entete, setEntete] = useState(-1);
  const [colonnes, setColonnes] = useState<Colonnes<ChampJournal>>({});
  const [choix, setChoix] = useState<Choix>(choixInitial);
  const [nouveaux, setNouveaux] = useState<Exercice[]>([]);
  /** Boxes the user changed, by first line of the piece; the others follow the default: valid pieces ticked, possible duplicates not. */
  const [coches, setCoches] = useState<Map<number, boolean>>(new Map());
  const [vue, setVue] = useState<Vue>('valide');
  const [existantes, setExistantes] = useState<{ cle: string; ecritures: Ecriture[] } | null>(null);
  const [erreurChargement, setErreurChargement] = useState<string | null>(null);
  const [essai, setEssai] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fait, setFait] = useState<{ nombre: number; debit: number; annees: number[]; du: string } | null>(null);
  const importId = useRef('');

  const lignes = useMemo(() => fichier?.feuilles[feuille]?.lignes ?? [], [fichier, feuille]);
  const champs = CHAMPS_JOURNAL[disposition];
  const manquantes = colonnesManquantes(disposition, colonnes);
  if (colonnes.journal === undefined && !choix.journalParDefaut) manquantes.push('Journal (choisissez-le ci-dessus)');

  const lues = useMemo(() => (etape === 2 ? lirePieces(lignes, entete + 1, disposition, colonnes) : null), [etape, lignes, entete, disposition, colonnes]);

  /** The file has a journal column, but some rows leave it empty. */
  const sansJournal = useMemo(
    () => etape === 1 && colonnes.journal !== undefined && lirePieces(lignes, entete + 1, disposition, colonnes).some((p) => !p.journal),
    [etape, lignes, entete, disposition, colonnes],
  );

  // Entries already in Raqib, for the exercices of the file: duplicates and piece numbers.
  const concernes = useMemo(() => {
    const dates = [...new Set((lues ?? []).flatMap((p) => (p.date ? [p.date] : [])))];
    return company.exercices.filter((x) => dates.some((d) => exerciceDe(d, [x])));
  }, [lues, company.exercices]);
  const cleConcernes = concernes.map((x) => `${x.debut}:${x.fin}`).join(',');
  useEffect(() => {
    if (etape !== 2) return;
    let cancelled = false;
    setErreurChargement(null);
    setExistantes(null);
    Promise.all(
      concernes.map(async (x) => avecNumeros((await repo.loadEcritures(company.id, moisDeExercice(x))).filter((e) => e.date >= x.debut && e.date <= x.fin))),
    )
      .then((lists) => !cancelled && setExistantes({ cle: cleConcernes, ecritures: sortEcritures(lists.flat()) }))
      .catch((e) => !cancelled && setErreurChargement(errorMessage(e)));
    return () => {
      cancelled = true;
    };
    // `concernes` changes with `cleConcernes`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [etape, cleConcernes, repo, company.id, essai]);

  const pret = existantes?.cle === cleConcernes ? existantes.ecritures : null;
  const r = useMemo(
    () => (lues && pret ? resoudre(lues, { journaux, accounts: plan.accounts, tiers, exercices: [...company.exercices, ...nouveaux], existantes: pret }, choix) : null),
    [lues, pret, journaux, plan.accounts, tiers, company.exercices, nouveaux, choix],
  );
  const cochee = (p: PieceImport) => p.statut !== 'erreur' && (coches.get(p.rangs[0]) ?? p.statut === 'valide');
  const choisies = r?.pieces.filter(cochee) ?? [];
  const totalDebit = choisies.reduce((s, p) => s + totaux(p.draft.lignes).debit, 0);

  const lireColonnes = (rows: typeof lignes, d?: Disposition) => {
    const trouve = d ? { disposition: d, entetes: trouverEntetes(rows, CHAMPS_JOURNAL[d]) } : trouverDisposition(rows);
    setDisposition(trouve.disposition);
    setEntete(trouve.entetes.ligne);
    setColonnes(trouve.entetes.colonnes);
  };
  /** Journals that can hold the whole file. */
  const accepte = (d: Disposition, j: Journal) => j.actif && (d === 'compte' || (d === 'facture' ? ['achats', 'ventes'] : ['banque', 'caisse']).includes(j.type));
  const changerDisposition = (d: Disposition) => {
    lireColonnes(lignes, d);
    setChoix((c) => (journaux.some((j) => j.code === c.journalParDefaut && accepte(d, j)) ? c : { ...c, journalParDefaut: '' }));
  };
  const ouvrirFichier = (f: Fichier) => {
    const reconnue = f.feuilles.findIndex((x) => {
      const t = trouverDisposition(x.lignes);
      return colonnesManquantes(t.disposition, t.entetes.colonnes).length === 0;
    });
    setFichier(f);
    setFeuille(Math.max(0, reconnue));
    lireColonnes(f.feuilles[Math.max(0, reconnue)].lignes);
    setChoix(choixInitial());
    setNouveaux([]);
    setCoches(new Map());
    setVue('valide');
    importId.current = newEcritureId();
    setEtape(1);
  };

  const importer = async () => {
    if (!r || !fichier || choisies.length === 0) return;
    setBusy(true);
    try {
      const le = new Date().toISOString();
      const besoins = aCreerPour(r, choisies);
      const dates = choisies.map((p) => p.draft.date).sort();
      const annees = [...new Set(choisies.map((p) => p.annee!))].sort();
      const aJour = await enregistrer(
        { exercices: nouveaux.filter((x) => annees.includes(x.annee)), journaux: besoins.journaux, comptes: besoins.comptes, tiers: [...besoins.tiers, ...tiersDesComptes(besoins.comptes)] },
        {
          ecritures: choisies.map((p) => ({
            ...p.draft,
            id: `${importId.current}-${p.cle}`,
            ordre: p.draft.ordre ?? 0,
            statut: 'brouillard',
            numero: '',
            creePar: user.nom,
            creeLe: le,
            validePar: '',
            valideLe: '',
          })),
          record: {
            id: importId.current,
            type: 'journaux',
            fichier: fichier.nom.slice(0, 120),
            le,
            par: user.nom,
            nombre: choisies.length,
            debit: totalDebit,
            du: dates[0],
            au: dates[dates.length - 1],
            exercices: annees,
            statut: 'actif',
          },
        },
      );
      if (!aJour) toast(`L’import est enregistré, ${A_RECHARGER}`, 'danger');
      setFait({ nombre: choisies.length, debit: totalDebit, annees, du: dates[0] });
      setEtape(3);
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  usePageActions({ ajouter: false, imprimer: false, exporter: false, importer: false, modifie: etape === 1 || etape === 2 });

  const aller = (path: string) => {
    if (fait && !fait.annees.includes(exercice.annee)) setExercice(fait.annees[fait.annees.length - 1]);
    navigate(path);
  };
  const recommencer = () => {
    setFichier(null);
    setFait(null);
    setEtape(0);
  };

  return (
    <>
      <PageHeader title="Importer des journaux" description="Achats, ventes, banque, caisse et opérations diverses, depuis un fichier Excel ou CSV." />
      <Etapes courante={etape} />

      <section className="card p-4 sm:p-6">
        {etape === 0 && (
          <div className="space-y-5">
            <ChoisirFichier onFichier={ouvrirFichier} />
            <div>
              <p className="mb-2 text-sm font-semibold">Modèles Excel à remplir</p>
              <div className="flex flex-wrap gap-2">
                {DISPOSITIONS.map((d) => (
                  <button key={d.id} type="button" className="btn btn-secondary" title={d.texte} onClick={() => telechargerModele(d.id)}>
                    <Download className="size-4" /> {d.titre}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-sm text-muted">
                Un fichier peut couvrir un jour, un mois ou plusieurs années : chaque pièce rejoint son mois et son exercice. Pour les soldes de fin d’année, utilisez{' '}
                <Link to="/app/comptabilite/importer-balance" className="font-semibold text-brand-700 hover:underline">
                  Importer la balance précédente
                </Link>
                .
              </p>
            </div>
          </div>
        )}

        {etape === 1 && fichier && (
          <>
            <h2 className="mb-1 text-lg font-bold">Vérifiez les colonnes</h2>
            <p className="mb-4 text-sm text-muted">Fichier « {fichier.nom} ». Raqib a reconnu ces colonnes, changez celles qui ne vont pas.</p>
            <fieldset className="mb-4 grid gap-2 sm:grid-cols-3">
              <legend className="label">Votre fichier contient</legend>
              {DISPOSITIONS.map((d) => (
                <label
                  key={d.id}
                  className={clsx('flex cursor-pointer gap-3 rounded-xl border p-3', disposition === d.id ? 'border-brand-500 bg-brand-50' : 'border-line hover:border-line-strong')}
                >
                  <input type="radio" name="disposition" className="mt-1 size-4 accent-[var(--color-brand-600)]" checked={disposition === d.id} onChange={() => changerDisposition(d.id)} />
                  <span>
                    <span className="block text-sm font-semibold">{d.titre}</span>
                    <span className="block text-[13px] text-muted">{d.texte}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="mb-4 flex flex-wrap gap-4">
              {(colonnes.journal === undefined || sansJournal) && (
                <label className="block">
                  <span className="label">
                    {sansJournal ? (
                      'Journal des lignes qui n’en ont pas'
                    ) : (
                      <>
                        Journal de tout le fichier<span className="text-danger-600"> *</span>
                      </>
                    )}
                  </span>
                  <select className="input w-60" value={choix.journalParDefaut} onChange={(e) => setChoix({ ...choix, journalParDefaut: e.target.value })}>
                    <option value="">Choisir…</option>
                    {journaux
                      .filter((j) => accepte(disposition, j))
                      .map((j) => (
                        <option key={j.code} value={j.code}>
                          {j.code} · {j.libelle}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {disposition === 'facture' && (
                <>
                  <CompteParDefaut label="Compte d’achat habituel" value={choix.compteAchats} prefixes={ACHATS} onChange={(compteAchats) => setChoix({ ...choix, compteAchats })} />
                  <CompteParDefaut label="Compte de vente habituel" value={choix.compteVentes} prefixes={VENTES} onChange={(compteVentes) => setChoix({ ...choix, compteVentes })} />
                </>
              )}
              {disposition === 'tresorerie' && (
                <CompteParDefaut label="Compte si la ligne n’a ni tiers ni compte" value={choix.compteTresorerie} onChange={(compteTresorerie) => setChoix({ ...choix, compteTresorerie })} />
              )}
            </div>
            <ChoisirColonnes
              fichier={fichier}
              feuille={feuille}
              onFeuille={(i) => {
                setFeuille(i);
                lireColonnes(fichier.feuilles[i].lignes);
              }}
              lignes={lignes}
              entete={entete}
              onEntete={setEntete}
              champs={champs}
              colonnes={colonnes}
              onColonnes={setColonnes}
              manquantes={manquantes}
            />
            <Pied>
              <button className="btn btn-secondary btn-lg" onClick={recommencer}>
                Changer de fichier
              </button>
              <button className="btn btn-primary btn-lg" disabled={manquantes.length > 0} onClick={() => setEtape(2)}>
                Vérifier les pièces
              </button>
            </Pied>
          </>
        )}

        {etape === 2 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold">Vérifiez avant d’importer</h2>
              <p className="text-sm text-muted">Rien n’est encore enregistré. Les pièces cochées arriveront en brouillard.</p>
            </div>
            {erreurChargement && (
              <Message
                ton="erreur"
                action={
                  <button className="btn btn-secondary" onClick={() => setEssai((n) => n + 1)}>
                    Réessayer
                  </button>
                }
              >
                Impossible de comparer avec les écritures existantes. {erreurChargement}
              </Message>
            )}
            {!r && !erreurChargement && <p aria-busy="true">Comparaison avec vos écritures…</p>}
            {r && r.pieces.length === 0 && <Message ton="erreur">Aucune pièce trouvée dans ce fichier. Vérifiez la feuille et les colonnes choisies.</Message>}
            {r && r.pieces.length > 0 && (
              <>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Chiffre label="Pièces cochées">{choisies.length.toLocaleString('fr-FR')}</Chiffre>
                  <Chiffre label="Total débit coché">{formatMontant(totalDebit)}</Chiffre>
                  <Chiffre label="Doublons possibles">{r.pieces.filter((p) => p.statut === 'doublon').length}</Chiffre>
                  <Chiffre label="Erreurs" ton={r.pieces.some((p) => p.statut === 'erreur') ? 'erreur' : 'succes'}>
                    {r.pieces.filter((p) => p.statut === 'erreur').length}
                  </Chiffre>
                </div>
                <ACompleter r={r} choix={choix} setChoix={setChoix} onExercices={(list) => setNouveaux((n) => [...n, ...list])} nouveaux={nouveaux} onRetirer={(debut) => setNouveaux((n) => n.filter((x) => x.debut !== debut))} />
                <ListePieces pieces={r.pieces} vue={vue} setVue={setVue} cochee={cochee} setCoches={setCoches} creations={r.aCreer.comptes} fiches={r.aCreer.tiers} />
              </>
            )}
            <Pied>
              <button className="btn btn-secondary btn-lg" disabled={busy} onClick={() => setEtape(1)}>
                Retour aux colonnes
              </button>
              <button className="btn btn-primary btn-lg" disabled={busy || choisies.length === 0} onClick={() => void importer()}>
                {busy ? 'Import en cours…' : `Importer ${pluriel(choisies.length, 'pièce')}`}
              </button>
            </Pied>
          </div>
        )}

        {etape === 3 && fait && (
          <div className="space-y-5">
            <Message ton="succes">
              {pluriel(fait.nombre, 'pièce importée', 'pièces importées')} en brouillard, pour un total de {formatMontant(fait.debit)} TND ({fait.annees.length > 1 ? 'exercices' : 'exercice'} {fait.annees.join(', ')}).
            </Message>
            <p className="text-sm text-ink-soft">Contrôlez-les puis validez-les. Tant qu’aucune n’est validée, vous pouvez annuler tout l’import dans l’historique ci-dessous.</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary btn-lg" onClick={() => aller('/app/saisie/ecritures')}>
                Voir les écritures
              </button>
              <button className="btn btn-secondary btn-lg" onClick={() => aller('/app/comptabilite/balance')}>
                Voir la balance
              </button>
              <button className="btn btn-secondary btn-lg" onClick={recommencer}>
                Importer un autre fichier
              </button>
            </div>
          </div>
        )}
      </section>

      {(etape === 0 || etape === 3) && <HistoriqueImports />}
    </>
  );
}

const ACHATS = ['6', '2'];
const VENTES = ['7'];
const TRESORERIE = { banque: ['53'], caisse: ['54'] };

function CompteParDefaut({ label, value, onChange, prefixes }: { label: string; value: string; onChange: (v: string) => void; prefixes?: string[] }) {
  const libelle = useLibelles();
  return (
    <div>
      <span className="label">{label}</span>
      <AccountPicker value={value} onChange={onChange} prefixes={prefixes} ariaLabel={label} className="w-60" placeholder="Facultatif" />
      <p className="mt-1 max-w-60 truncate text-xs text-muted">{libelle(value)}</p>
    </div>
  );
}

// ───────────────────────────── What is missing in Raqib ─────────────────────────────

function Bloc({ titre, action, children }: { titre: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-line">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper/60 px-4 py-2.5">
        <h3 className="font-bold">{titre}</h3>
        {action}
      </div>
      <ul className="max-h-80 divide-y divide-line/60 overflow-y-auto">{children}</ul>
    </div>
  );
}

const RANG = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 text-sm';

function ACompleter({
  r,
  choix,
  setChoix,
  nouveaux,
  onExercices,
  onRetirer,
}: {
  r: ReturnType<typeof resoudre>;
  choix: Choix;
  setChoix: (c: Choix) => void;
  nouveaux: Exercice[];
  onExercices: (list: Exercice[]) => void;
  onRetirer: (debut: string) => void;
}) {
  const { accounts } = usePlanComptable();
  const { journaux, tiers } = useCompta();
  const poser = (groupe: 'journaux' | 'tresoreries' | 'comptes' | 'tiers', cle: string, valeur: string) => {
    const next = { ...choix[groupe] };
    if (valeur) next[cle] = valeur;
    else delete next[cle];
    setChoix({ ...choix, [groupe]: next });
  };
  const toutCreer = (groupe: 'comptes' | 'tiers', cles: string[]) => setChoix({ ...choix, [groupe]: { ...Object.fromEntries(cles.map((c) => [c, CREER])), ...choix[groupe] } });
  const comptesLibres = r.comptes.filter((c) => c.numero && !choix.comptes[c.compte]);
  const tiersLibres = r.tiers.filter((t) => !choix.tiers[t.cle]);
  const manquants = r.exercices;

  return (
    <>
      {(manquants.length > 0 || nouveaux.length > 0) && (
        <Bloc
          titre="Exercices à créer"
          action={
            manquants.length > 1 && (
              <button className="btn btn-secondary" onClick={() => onExercices(manquants.map((m) => m.exercice))}>
                Tout créer
              </button>
            )
          }
        >
          {manquants.map(({ exercice: x, pieces }) => (
            <li key={x.debut} className={RANG}>
              <span>
                <strong>Exercice {x.annee}</strong> du {formatDate(x.debut)} au {formatDate(x.fin)} <span className="text-muted">· {pluriel(pieces, 'pièce')}</span>
              </span>
              <button className="btn btn-secondary" onClick={() => onExercices([x])}>
                Créer l’exercice {x.annee}
              </button>
            </li>
          ))}
          {nouveaux.map((x) => (
            <li key={x.debut} className={RANG}>
              <span>
                <strong>Exercice {x.annee}</strong> du {formatDate(x.debut)} au {formatDate(x.fin)}
              </span>
              <span className="flex items-center gap-2">
                <Badge tone="success">Sera créé</Badge>
                <button className="btn btn-ghost" onClick={() => onRetirer(x.debut)}>
                  Changer
                </button>
              </span>
            </li>
          ))}
        </Bloc>
      )}

      {r.journaux.length > 0 && (
        <Bloc titre="Journaux inconnus">
          {r.journaux.map((j) => (
            <li key={j.nom} className={RANG}>
              <span>
                <strong className="font-mono">{j.nom}</strong> <span className="text-muted">· {pluriel(j.pieces, 'pièce')}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
              <select className="input w-72" aria-label={`Journal à utiliser pour ${j.nom}`} value={choix.journaux[j.nom] ?? ''} onChange={(e) => poser('journaux', j.nom, e.target.value)}>
                <option value="">Choisir…</option>
                <optgroup label="Utiliser un journal existant">
                  {journaux
                    .filter((x) => x.actif)
                    .map((x) => (
                      <option key={x.code} value={x.code}>
                        {x.code} · {x.libelle}
                      </option>
                    ))}
                </optgroup>
                <optgroup label={`Créer le journal ${j.code}`}>
                  {JOURNAL_TYPES.filter((t) => t.id !== 'an').map((t) => (
                    <option key={t.id} value={`${CREER}${t.id satisfies JournalType}`}>
                      Créer {j.code} ({t.label})
                    </option>
                  ))}
                </optgroup>
              </select>
              {(['banque', 'caisse'] as const)
                .filter((t) => choix.journaux[j.nom] === `${CREER}${t}`)
                .map((t) => (
                  <AccountPicker
                    key={t}
                    value={choix.tresoreries[j.nom] ?? ''}
                    prefixes={TRESORERIE[t]}
                    ariaLabel={`Compte de ${t} du journal ${j.code}`}
                    placeholder={`Compte de ${t}`}
                    className="w-48"
                    onChange={(n) => poser('tresoreries', j.nom, n)}
                  />
                ))}
              </span>
            </li>
          ))}
        </Bloc>
      )}

      {r.comptes.length > 0 && (
        <Bloc
          titre={pluriel(r.comptes.length, 'compte inconnu', 'comptes inconnus')}
          action={
            comptesLibres.length > 0 && (
              <button className="btn btn-secondary" onClick={() => toutCreer('comptes', comptesLibres.map((c) => c.compte))}>
                Tout créer
              </button>
            )
          }
        >
          {r.comptes.map((c) => (
            <li key={c.compte} className={RANG}>
              <span className="min-w-0">
                <strong className="font-mono">{c.compte}</strong> {c.libelle} <span className="text-muted">· {pluriel(c.pieces, 'pièce')}</span>
                {!c.numero && <span className="block text-xs text-warning-600">Fermé ou numéro non valable (8 chiffres) : choisissez un compte existant.</span>}
              </span>
              {choix.comptes[c.compte] === CREER ? (
                <span className="flex items-center gap-2">
                  <Badge tone="success">Sera créé : {c.numero}</Badge>
                  <button className="btn btn-ghost" onClick={() => poser('comptes', c.compte, '')}>
                    Changer
                  </button>
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  {c.numero && (
                    <button className="btn btn-secondary" onClick={() => poser('comptes', c.compte, CREER)}>
                      Créer
                    </button>
                  )}
                  <AccountPicker
                    value={choix.comptes[c.compte] ?? ''}
                    ariaLabel={`Compte existant à utiliser pour ${c.compte}`}
                    placeholder="Ou un compte existant"
                    className="w-48"
                    onChange={(n) => poser('comptes', c.compte, accounts.some((a) => a.numero === n && a.actif && n.length === 8) ? n : '')}
                  />
                </span>
              )}
            </li>
          ))}
        </Bloc>
      )}

      {r.tiers.length > 0 && (
        <Bloc
          titre={pluriel(r.tiers.length, 'fournisseur ou client inconnu', 'fournisseurs ou clients inconnus')}
          action={
            tiersLibres.length > 0 && (
              <button className="btn btn-secondary" onClick={() => toutCreer('tiers', tiersLibres.map((t) => t.cle))}>
                Tout créer
              </button>
            )
          }
        >
          {r.tiers.map((t) => (
            <li key={t.cle} className={RANG}>
              <span className="min-w-0">
                <strong>{t.nom}</strong>{' '}
                <span className="text-muted">
                  · {t.type === 'client' ? 'client' : 'fournisseur'} · {pluriel(t.pieces, 'pièce')}
                </span>
              </span>
              <select className="input w-72" aria-label={`Fiche à utiliser pour ${t.nom}`} value={choix.tiers[t.cle] ?? ''} onChange={(e) => poser('tiers', t.cle, e.target.value)}>
                <option value="">Choisir…</option>
                <option value={CREER}>Créer la fiche</option>
                <optgroup label="Utiliser une fiche existante">
                  {tiers
                    .filter((x) => x.actif && x.type === t.type)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.nom}
                      </option>
                    ))}
                </optgroup>
              </select>
            </li>
          ))}
        </Bloc>
      )}
    </>
  );
}

// ───────────────────────────── The pieces ─────────────────────────────

const rangsTexte = (rangs: number[]) => (rangs.length > 1 ? `lignes ${rangs[0]} à ${rangs[rangs.length - 1]}` : `ligne ${rangs[0]}`);

function ListePieces({
  pieces,
  vue,
  setVue,
  cochee,
  setCoches,
  creations,
  fiches,
}: {
  pieces: PieceImport[];
  vue: Vue;
  setVue: (v: Vue) => void;
  cochee: (p: PieceImport) => boolean;
  setCoches: (f: (m: Map<number, boolean>) => Map<number, boolean>) => void;
  creations: { numero: string; libelle: string }[];
  fiches: { compte: string; nom: string }[];
}) {
  const libelle = useLibelles();
  const [limite, setLimite] = useState(PAR_PAGE);
  const [ouvertes, setOuvertes] = useState<Set<number>>(new Set());
  const liste = pieces.filter((p) => p.statut === vue);
  const toutes = liste.length > 0 && liste.every(cochee);
  const nom = (compte: string) => libelle(compte) || creations.find((c) => c.numero === compte)?.libelle || fiches.find((f) => f.compte === compte)?.nom || '';
  const cocher = (choisies: PieceImport[], oui: boolean) => setCoches((m) => new Map([...m, ...choisies.map((p) => [p.rangs[0], oui] as const)]));

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="Pièces du fichier">
        {VUES.map((v) => {
          const n = pieces.filter((p) => p.statut === v.id).length;
          return (
            <button
              key={v.id}
              role="tab"
              aria-selected={vue === v.id}
              className={clsx('btn', vue === v.id ? 'btn-primary' : 'btn-secondary')}
              onClick={() => {
                setVue(v.id);
                setLimite(PAR_PAGE);
              }}
            >
              {v.label} ({n.toLocaleString('fr-FR')})
            </button>
          );
        })}
      </div>
      {vue === 'doublon' && liste.length > 0 && <p className="mb-3 text-sm text-muted">Ces pièces ressemblent à d’autres : elles ne sont pas cochées. Cochez celles que vous voulez importer quand même.</p>}
      {vue === 'erreur' && liste.length > 0 && <p className="mb-3 text-sm text-muted">Ces pièces ne seront pas importées. Complétez ce qui manque ci-dessus, ou corrigez le fichier et recommencez.</p>}
      {liste.length === 0 ? (
        <p className="rounded-xl border border-line px-4 py-6 text-center text-sm text-muted">{vue === 'erreur' ? 'Aucune erreur.' : vue === 'doublon' ? 'Aucun doublon.' : 'Aucune pièce valide pour l’instant.'}</p>
      ) : (
        <div className="max-h-[560px] overflow-auto rounded-xl border border-line">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className={clsx(TH, 'w-10')}>
                  {vue !== 'erreur' && (
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--color-brand-600)]"
                      aria-label="Tout cocher"
                      checked={toutes}
                      onChange={() => cocher(liste, !toutes)}
                    />
                  )}
                </th>
                <th className={TH}>Date</th>
                <th className={TH}>Journal</th>
                <th className={TH}>N° de pièce</th>
                <th className={TH}>Référence</th>
                <th className={TH}>Libellé</th>
                <th className={clsx(TH, 'text-right')}>Montant</th>
                <th className={clsx(TH, 'w-10')} />
              </tr>
            </thead>
            <tbody>
              {liste.slice(0, limite).map((p) => {
                const ouverte = ouvertes.has(p.cle);
                const t = totaux(p.draft.lignes);
                const note = p.statut === 'erreur' ? p.erreurs.join(' ') : p.doublon;
                return (
                  <Fragment key={p.cle}>
                    <tr className="align-top">
                      <td className="border-t border-line/60 px-3 py-2">
                        {p.statut !== 'erreur' && (
                          <input
                            type="checkbox"
                            className="mt-0.5 size-4 accent-[var(--color-brand-600)]"
                            aria-label={`Importer la pièce, ${rangsTexte(p.rangs)}`}
                            checked={cochee(p)}
                            onChange={() => cocher([p], !cochee(p))}
                          />
                        )}
                      </td>
                      <td className="whitespace-nowrap border-t border-line/60 px-3 py-2">{p.draft.date ? formatDate(p.draft.date) : '—'}</td>
                      <td className="border-t border-line/60 px-3 py-2 font-mono font-semibold">{p.draft.journal || '—'}</td>
                      <td className="border-t border-line/60 px-3 py-2">{p.draft.ordre ?? <span className="text-faint">Automatique</span>}</td>
                      <td className="border-t border-line/60 px-3 py-2">{p.draft.piece}</td>
                      <td className="border-t border-line/60 px-3 py-2">
                        {p.draft.libelle}
                        <span className="block text-xs text-muted">Fichier : {rangsTexte(p.rangs)}</span>
                        {note && <span className={clsx('mt-0.5 block text-[13px] font-medium', p.statut === 'erreur' ? 'text-danger-600' : 'text-warning-600')}>{note}</span>}
                      </td>
                      <td className="num whitespace-nowrap border-t border-line/60 px-3 py-2 text-right font-semibold">{formatMontant(Math.max(t.debit, t.credit))}</td>
                      <td className="border-t border-line/60 px-1 py-1">
                        <button
                          className="btn btn-ghost size-8 px-0"
                          aria-expanded={ouverte}
                          aria-label={`${ouverte ? 'Masquer' : 'Voir'} les lignes, ${rangsTexte(p.rangs)}`}
                          onClick={() =>
                            setOuvertes((s) => {
                              const next = new Set(s);
                              if (!next.delete(p.cle)) next.add(p.cle);
                              return next;
                            })
                          }
                        >
                          {ouverte ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </button>
                      </td>
                    </tr>
                    {ouverte && (
                      <tr>
                        <td />
                        <td colSpan={7} className="px-3 pb-3">
                          <table className="w-full rounded-lg bg-paper/70 text-[13px]">
                            <tbody>
                              {p.draft.lignes.map((l, i) => (
                                <tr key={i}>
                                  <td className="px-3 py-1 font-mono font-semibold">{l.compte || '—'}</td>
                                  <td className="px-3 py-1">{nom(l.compte)}</td>
                                  <td className="num w-36 px-3 py-1 text-right">{l.debit ? formatMontant(l.debit) : ''}</td>
                                  <td className="num w-36 px-3 py-1 text-right">{l.credit ? formatMontant(l.credit) : ''}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {liste.length > limite && (
            <div className="border-t border-line p-3 text-center">
              <button className="btn btn-secondary" onClick={() => setLimite((n) => n + PAR_PAGE)}>
                Afficher la suite ({(liste.length - limite).toLocaleString('fr-FR')})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
