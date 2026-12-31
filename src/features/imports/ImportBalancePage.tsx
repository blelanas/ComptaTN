import clsx from 'clsx';
import { Download } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, ConfirmDialog, PageHeader, useToast } from '@/components/ui';
import { Montant, TH, useLibelles } from '@/features/consultation/shared';
import { usePlanComptable } from '@/features/plan-comptable/store';
import { LIGNES_MAX_AN, moisDeExercice, newEcritureId, type Ecriture } from '@/features/saisie/ecritures';
import { AccountPicker, ComptaGate } from '@/features/saisie/shared';
import { useCompta } from '@/features/saisie/store';
import { addDays, addMonths, exerciceDe, exercicePourDate, formatDate, sortExercices, type Exercice } from '@/features/societes/model';
import { usePageActions } from '@/layout/actions';
import { useCompany } from '@/lib/company';
import { errorMessage } from '@/lib/errors';
import { formatMontant } from '@/lib/money';
import { useCurrentUser } from '@/lib/session';
import { CREER, lireBalance, preparerOuverture, type ChoixComptes } from './balance';
import { CHAMPS_BALANCE, colonnesManquantes, devinerSansEntetes, trouverColonnesBalance, type ChampBalance, type Colonnes } from './colonnes';
import { Chiffre, ChoisirColonnes, ChoisirFichier, Etapes, Message, Pied, pluriel, type Fichier } from './commun';
import { tiersDesComptes, useEnregistrerImport, A_RECHARGER } from './enregistrer';
import { telechargerModele } from './modeles';

export default function ImportBalancePage() {
  return (
    <ComptaGate title="Importer la balance précédente">
      <ImportBalance />
    </ComptaGate>
  );
}

interface Cloture {
  /** Closing date of the imported balance. */
  au: string;
  ouvre: Exercice;
  aCreer: boolean;
}

/** Closing dates offered: before each exercice, and a few years around them. */
function cloturesPossibles(exercices: Exercice[]): Cloture[] {
  const tries = sortExercices(exercices);
  const out = new Map<string, Cloture>();
  const ajouter = (debut: string) => {
    const existant = exerciceDe(debut, exercices);
    const ouvre = existant ?? exercicePourDate(debut, exercices);
    if (ouvre && ouvre.debut === debut) out.set(debut, { au: addDays(debut, -1), ouvre, aCreer: !existant });
  };
  for (const x of tries) ajouter(x.debut);
  const premier = tries[tries.length - 1].debut;
  for (let i = 1; i <= 6; i++) ajouter(addMonths(premier, -12 * i));
  const suivant = addDays(tries[0].fin, 1);
  for (let i = 0; i < 3; i++) ajouter(addMonths(suivant, 12 * i));
  return [...out.values()].sort((a, b) => b.au.localeCompare(a.au));
}

function ImportBalance() {
  const { company, exercice, setExercice } = useCompany();
  const { user, repo } = useCurrentUser();
  const { journaux } = useCompta();
  const plan = usePlanComptable();
  const libelle = useLibelles();
  const navigate = useNavigate();
  const toast = useToast();
  const enregistrer = useEnregistrerImport();

  const clotures = useMemo(() => cloturesPossibles(company.exercices), [company.exercices]);
  const [au, setAu] = useState(() => addDays(exercice.debut, -1));
  const [etape, setEtape] = useState(0);
  const [fichier, setFichier] = useState<Fichier | null>(null);
  const [feuille, setFeuille] = useState(0);
  const [entete, setEntete] = useState(-1);
  const [colonnes, setColonnes] = useState<Colonnes<ChampBalance>>({});
  const [choix, setChoix] = useState<ChoixComptes>({});
  const [busy, setBusy] = useState(false);
  const [confirme, setConfirme] = useState(false);
  const [ouverture, setOuverture] = useState<{ annee: number; ecritures: Ecriture[] } | { annee: number; erreur: string } | null>(null);
  const importId = useRef('');
  const ecritureId = useRef('');
  // What was imported, kept for the last step: creating the accounts changes the live values.
  const [bilan, setBilan] = useState<{ annee: number; cloture: number; nombre: number; report: string } | null>(null);

  const cloture = clotures.find((c) => c.au === au) ?? clotures[0];
  const cible = cloture.ouvre;
  const annee = cloture.aCreer ? null : cible.annee;
  const lignes = useMemo(() => fichier?.feuilles[feuille]?.lignes ?? [], [fichier, feuille]);
  const manquantes = colonnesManquantes('balance', colonnes);
  const prepare = useMemo(() => {
    if (etape !== 2) return null;
    const lue = lireBalance(lignes, entete + 1, colonnes);
    return { lue, ...preparerOuverture(lue, plan.accounts, choix) };
  }, [etape, lignes, entete, colonnes, plan.accounts, choix]);

  // The opening balance this import would replace.
  const an = journaux.filter((j) => j.type === 'an').map((j) => j.code).join(',');
  useEffect(() => {
    if (annee === null) return setOuverture(null);
    let cancelled = false;
    setOuverture(null);
    repo
      .loadEcritures(company.id, moisDeExercice(cible))
      .then((list) => {
        const codes = an.split(',');
        if (!cancelled) setOuverture({ annee, ecritures: list.filter((e) => codes.includes(e.journal) && e.date >= cible.debut && e.date <= cible.fin) });
      })
      .catch((e) => !cancelled && setOuverture({ annee, erreur: errorMessage(e) }));
    return () => {
      cancelled = true;
    };
  }, [repo, company.id, annee, cible, an]);

  const existantes = ouverture && 'ecritures' in ouverture && ouverture.annee === annee ? ouverture.ecritures : null;
  const journalAN = journaux.find((j) => j.type === 'an' && j.actif) ?? journaux.find((j) => j.type === 'an');
  const blocage =
    cible.statut === 'cloture'
      ? `L’exercice ${cible.annee} est clôturé.`
      : journalAN && !journalAN.actif
      ? `Le journal ${journalAN.code} est fermé. Rouvrez-le dans Journaux avant d’importer.`
      : existantes?.some((e) => e.statut === 'validee')
        ? `La balance d’ouverture ${cible.annee} est déjà validée : elle ne peut plus être remplacée. Corrigez par une écriture d’OD.`
        : existantes && existantes.length > 1
          ? `L’exercice ${cible.annee} contient déjà ${existantes.length} écritures d’à-nouveaux en brouillard. Supprimez-les d’abord dans la liste des écritures.`
          : ouverture && 'erreur' in ouverture
            ? ouverture.erreur
            : null;
  const aRemplacer = existantes?.[0];

  const lireColonnes = (rows: typeof lignes) => {
    const e = trouverColonnesBalance(rows);
    const c = colonnesManquantes('balance', e.colonnes).length && e.ligne < 0 ? devinerSansEntetes(rows) : e.colonnes;
    setEntete(e.ligne);
    setColonnes(c);
  };
  const ouvrirFichier = (f: Fichier) => {
    const i = Math.max(0, f.feuilles.findIndex((x) => colonnesManquantes('balance', trouverColonnesBalance(x.lignes).colonnes).length === 0));
    setFichier(f);
    setFeuille(i);
    lireColonnes(f.feuilles[i].lignes);
    setChoix({});
    importId.current = newEcritureId();
    ecritureId.current = newEcritureId();
    setEtape(1);
  };

  const importer = async () => {
    if (!prepare || !fichier) return;
    setBusy(true);
    try {
      const le = new Date().toISOString();
      const journal = journalAN ?? { code: 'AN', libelle: 'À-nouveaux', type: 'an' as const, contrepartie: '', actif: true };
      const libelleEcriture = `Balance d’ouverture ${cible.annee}`;
      const aJour = await enregistrer(
        {
          exercices: cloture.aCreer ? [cible] : [],
          journaux: journalAN ? [] : [journal],
          comptes: prepare.aCreer,
          tiers: tiersDesComptes(prepare.aCreer),
        },
        {
          ecritures: [
            {
              id: ecritureId.current,
              journal: journal.code,
              date: cible.debut,
              ordre: 0,
              piece: '',
              libelle: libelleEcriture,
              lignes: prepare.lignes.map((l) => ({ ...l, libelle: libelleEcriture })),
              statut: 'brouillard',
              numero: '',
              creePar: user.nom,
              creeLe: le,
              validePar: '',
              valideLe: '',
            },
          ],
          record: {
            id: importId.current,
            type: 'balance',
            fichier: fichier.nom.slice(0, 120),
            le,
            par: user.nom,
            nombre: 1,
            debit: prepare.lignes.reduce((s, l) => s + l.debit, 0),
            du: cible.debut,
            au: cible.debut,
            exercices: [cible.annee],
            statut: 'actif',
          },
          ouverture: {
            ...(aRemplacer ? { remplace: { id: aRemplacer.id } } : {}),
            balance: { annee: cible.annee, au: cloture.au, lignes: prepare.cloture, fichier: fichier.nom.slice(0, 120), importId: importId.current },
          },
        },
      );
      if (!aJour) toast(`L’import est enregistré, ${A_RECHARGER}`, 'danger');
      setBilan({
        annee: cible.annee,
        cloture: Number(cloture.au.slice(0, 4)),
        nombre: prepare.lignes.length,
        report: prepare.compteReport ? `${prepare.resultat > 0 ? 'Bénéfice' : 'Perte'} de ${formatMontant(Math.abs(prepare.resultat))} TND reporté au compte ${prepare.compteReport}.` : '',
      });
      setEtape(3);
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  usePageActions({ ajouter: false, imprimer: false, exporter: false, importer: false, modifie: etape === 1 || etape === 2 });

  const aller = (path: string) => {
    if (bilan && bilan.annee !== exercice.annee) setExercice(bilan.annee);
    navigate(path);
  };
  const tropDeLignes = prepare && prepare.lignes.length > LIGNES_MAX_AN;
  const pret = prepare?.pret && !blocage && !tropDeLignes && (annee === null || existantes !== null);
  const ecart = prepare ? prepare.totalDebit - prepare.totalCredit : 0;

  return (
    <>
      <PageHeader title="Importer la balance précédente" description="La balance de clôture d’une année devient la balance d’ouverture de l’année suivante." />
      <Etapes courante={etape} />

      <section className="card p-4 sm:p-6">
        {etape === 0 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <label className="block">
                <span className="label">Votre fichier contient la balance au</span>
                <select className="input w-56" value={cloture.au} onChange={(e) => setAu(e.target.value)}>
                  {clotures.map((c) => (
                    <option key={c.au} value={c.au}>
                      {formatDate(c.au)}
                    </option>
                  ))}
                </select>
              </label>
              <p className="pb-2 text-sm">
                Elle ouvrira l’exercice <strong>{cible.annee}</strong>
                {cloture.aCreer && <span className="text-muted"> (il n’existe pas encore, il sera créé)</span>}.
              </p>
            </div>
            {blocage ? <Message ton="erreur">{blocage}</Message> : <ChoisirFichier onFichier={ouvrirFichier} />}
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
              <button type="button" className="btn btn-secondary" onClick={() => telechargerModele('balance')}>
                <Download className="size-4" /> Télécharger le modèle Excel
              </button>
              Ou utilisez la balance exportée de votre ancien logiciel : compte, solde débiteur, solde créditeur.
            </div>
          </div>
        )}

        {etape === 1 && fichier && (
          <>
            <h2 className="mb-1 text-lg font-bold">Vérifiez les colonnes</h2>
            <p className="mb-4 text-sm text-muted">Fichier « {fichier.nom} ». Prenez les soldes de fin d’année, pas les mouvements.</p>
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
              champs={CHAMPS_BALANCE}
              colonnes={colonnes}
              onColonnes={(c) => {
                // One « Solde » column, or two: not both.
                if (c.solde !== undefined && colonnes.solde === undefined) setColonnes({ ...c, debit: undefined, credit: undefined });
                else if ((c.debit !== undefined || c.credit !== undefined) && c.solde !== undefined) setColonnes({ ...c, solde: undefined });
                else setColonnes(c);
              }}
              manquantes={manquantes}
            />
            <Pied>
              <button className="btn btn-secondary btn-lg" onClick={() => setEtape(0)}>
                Changer de fichier
              </button>
              <button className="btn btn-primary btn-lg" disabled={manquantes.length > 0} onClick={() => setEtape(2)}>
                Vérifier la balance
              </button>
            </Pied>
          </>
        )}

        {etape === 2 && prepare && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold">Balance d’ouverture {cible.annee}</h2>
              <p className="text-sm text-muted">Voici ce qui sera créé. Rien n’est encore enregistré.</p>
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Chiffre label={`Total débit au ${formatDate(cloture.au)}`}>{formatMontant(prepare.totalDebit)}</Chiffre>
              <Chiffre label={`Total crédit au ${formatDate(cloture.au)}`}>{formatMontant(prepare.totalCredit)}</Chiffre>
              <Chiffre label="Écart" ton={ecart ? 'erreur' : 'succes'}>
                {formatMontant(Math.abs(ecart))}
              </Chiffre>
              <Chiffre label={prepare.resultat < 0 ? 'Perte reportée' : 'Bénéfice reporté'}>{formatMontant(Math.abs(prepare.resultat))}</Chiffre>
            </div>

            {prepare.lignes.length === 0 && <Message ton="erreur">Aucun solde trouvé dans ce fichier. Vérifiez les colonnes choisies.</Message>}
            {ecart !== 0 && (
              <Message ton="erreur">
                La balance n’est pas équilibrée : il manque {formatMontant(Math.abs(ecart))} au {ecart > 0 ? 'crédit' : 'débit'}. Corrigez le fichier, ou vérifiez les colonnes choisies.
              </Message>
            )}
            {tropDeLignes && <Message ton="erreur">{LIGNES_MAX_AN} comptes au maximum dans une balance d’ouverture.</Message>}
            {blocage && <Message ton="erreur">{blocage}</Message>}
            {prepare.reportFerme && (
              <Message ton="erreur">Le résultat doit être reporté au compte {prepare.compteReport}, mais ce compte est fermé. Rouvrez-le dans le plan comptable avant d’importer.</Message>
            )}
            {prepare.compteReport && (
              <Message ton="info">
                Votre fichier contient les charges et les produits. Le {prepare.resultat > 0 ? 'bénéfice' : 'résultat (perte)'} de {formatMontant(Math.abs(prepare.resultat))} TND est reporté au compte {prepare.compteReport}, et les
                comptes des classes 6 et 7 ne sont pas ouverts en {cible.annee}.
              </Message>
            )}
            {cloture.aCreer && (
              <Message ton="info">
                L’exercice {cible.annee} (du {formatDate(cible.debut)} au {formatDate(cible.fin)}) sera créé.
              </Message>
            )}
            {(prepare.lue.totaux > 0 || prepare.lue.horsBilan > 0) && (
              <p className="text-sm text-muted">
                {prepare.lue.totaux > 0 && `${pluriel(prepare.lue.totaux, 'ligne de total ignorée', 'lignes de total ignorées')}. `}
                {prepare.lue.horsBilan > 0 && `${pluriel(prepare.lue.horsBilan, 'compte')} hors classes 1 à 7 non repris.`}
              </p>
            )}

            {prepare.erreurs.length > 0 && (
              <div className="rounded-xl border border-danger-600/40 p-4 text-sm">
                <p className="font-semibold text-danger-600">{pluriel(prepare.erreurs.length, 'ligne à corriger dans le fichier', 'lignes à corriger dans le fichier')}</p>
                <ul className="mt-2 space-y-1">
                  {prepare.erreurs.slice(0, 30).map((l) => (
                    <li key={l.rang}>
                      Ligne {l.rang} <span className="font-mono">{l.compte}</span> {l.libelle} : {l.erreur}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {prepare.manquants.length > 0 && (
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold">{pluriel(prepare.manquants.length, 'compte absent de votre plan comptable', 'comptes absents de votre plan comptable')}</h3>
                  {prepare.manquants.some((m) => m.numero && !choix[m.compte]) && (
                    <button
                      className="btn btn-secondary"
                      onClick={() => setChoix((c) => ({ ...Object.fromEntries(prepare.manquants.filter((m) => m.numero && !c[m.compte]).map((m) => [m.compte, CREER])), ...c }))}
                    >
                      Tout créer
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto rounded-xl border border-line">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead>
                      <tr>
                        <th className={TH}>Compte du fichier</th>
                        <th className={clsx(TH, 'text-right')}>Solde</th>
                        <th className={clsx(TH, 'w-80')}>Que faire ?</th>
                      </tr>
                    </thead>
                    <tbody>
                      {prepare.manquants.map((m) => {
                        const c = choix[m.compte];
                        return (
                          <tr key={m.compte}>
                            <td className="border-b border-line/60 px-3 py-2">
                              <span className="font-mono font-semibold">{m.compte}</span> {m.libelle}
                              {m.raison === 'ferme' && <span className="ml-1 text-muted">(compte fermé)</span>}
                              {!m.numero && m.raison === 'absent' && <span className="block text-xs text-warning-600">Ce numéro n’est pas valable dans Raqib (8 chiffres).</span>}
                            </td>
                            <td className="num whitespace-nowrap border-b border-line/60 px-3 py-2 text-right">
                              {formatMontant(Math.abs(m.solde))} {m.solde > 0 ? 'D' : 'C'}
                            </td>
                            <td className="border-b border-line/60 px-3 py-2">
                              {c === CREER ? (
                                <span className="flex items-center gap-2">
                                  <Badge tone="success">Sera créé : {m.numero}</Badge>
                                  <button className="btn btn-ghost h-8 px-2" onClick={() => setChoix(({ [m.compte]: _, ...reste }) => reste)}>
                                    Changer
                                  </button>
                                </span>
                              ) : (
                                <span className="flex items-center gap-2">
                                  {m.numero && (
                                    <button className="btn btn-secondary" onClick={() => setChoix((x) => ({ ...x, [m.compte]: CREER }))}>
                                      Créer
                                    </button>
                                  )}
                                  <AccountPicker
                                    value={c ?? ''}
                                    placeholder="Ou un compte existant"
                                    ariaLabel={`Compte existant à utiliser pour ${m.compte}`}
                                    className="w-48"
                                    onChange={(numero) => setChoix(({ [m.compte]: _, ...reste }) => (plan.accounts.some((a) => a.numero === numero && a.actif && numero.length === 8) ? { ...reste, [m.compte]: numero } : reste))}
                                  />
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {prepare.lignes.length > 0 && (
              <div>
                <h3 className="mb-2 font-bold">{pluriel(prepare.lignes.length, 'compte ouvert', 'comptes ouverts')} en {cible.annee}</h3>
                <div className="max-h-[440px] overflow-auto rounded-xl border border-line">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead className="sticky top-0">
                      <tr>
                        <th className={TH}>Compte</th>
                        <th className={TH}>Libellé</th>
                        <th className={clsx(TH, 'text-right')}>Débit</th>
                        <th className={clsx(TH, 'text-right')}>Crédit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {prepare.lignes.map((l) => (
                        <tr key={l.compte} className={clsx(l.compte === prepare.compteReport && 'bg-brand-50')}>
                          <td className="border-b border-line/60 px-3 py-2 font-mono font-semibold">{l.compte}</td>
                          <td className="border-b border-line/60 px-3 py-2">{libelle(l.compte) || prepare.aCreer.find((a) => a.numero === l.compte)?.libelle}</td>
                          <Montant value={l.debit} className="border-b border-line/60" />
                          <Montant value={l.credit} className="border-b border-line/60" />
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="sticky bottom-0 bg-surface">
                      <tr>
                        <td colSpan={2} className="px-3 py-2 text-right font-semibold text-muted">
                          Total
                        </td>
                        <Montant value={prepare.lignes.reduce((s, l) => s + l.debit, 0)} strong />
                        <Montant value={prepare.lignes.reduce((s, l) => s + l.credit, 0)} strong />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
            <Pied>
              <button className="btn btn-secondary btn-lg" disabled={busy} onClick={() => setEtape(1)}>
                Retour aux colonnes
              </button>
              <button className="btn btn-primary btn-lg" disabled={!pret || busy} onClick={() => (aRemplacer ? setConfirme(true) : void importer())}>
                {busy ? 'Enregistrement…' : `Créer la balance d’ouverture ${cible.annee}`}
              </button>
            </Pied>
          </div>
        )}

        {etape === 3 && bilan && (
          <div className="space-y-5">
            <Message ton="succes">
              La balance {bilan.cloture} est importée : {pluriel(bilan.nombre, 'compte ouvert', 'comptes ouverts')} en {bilan.annee}. {bilan.report}
            </Message>
            <p className="max-w-2xl text-sm text-ink-soft">
              La balance d’ouverture {bilan.annee} est en brouillard : vérifiez-la, puis validez-la. L’année {bilan.cloture} apparaît aussi comme colonne de comparaison dans le bilan et l’état de résultat.
            </p>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary btn-lg" onClick={() => aller('/app/comptabilite/balance-ouverture')}>
                Voir la balance d’ouverture
              </button>
              <button className="btn btn-secondary btn-lg" onClick={() => aller('/app/etats-financiers')}>
                Voir le bilan
              </button>
              <button className="btn btn-secondary btn-lg" onClick={() => aller('/app/saisie/importer')}>
                Importer des journaux
              </button>
            </div>
          </div>
        )}
      </section>

      {etape === 0 && (
        <p className="mt-4 text-sm text-muted">
          Pour annuler un import, ouvrez l’historique dans{' '}
          <Link to="/app/saisie/importer" className="font-semibold text-brand-700 hover:underline">
            Importer des journaux
          </Link>
          .
        </p>
      )}

      <ConfirmDialog
        open={confirme}
        onClose={() => setConfirme(false)}
        onConfirm={() => void importer()}
        title={`Remplacer la balance d’ouverture ${cible.annee} ?`}
        message={`Un brouillard de ${pluriel(aRemplacer?.lignes.length ?? 0, 'ligne')} existe déjà. Il sera supprimé et remplacé par ce fichier.`}
        confirmLabel="Remplacer"
        danger
      />
    </>
  );
}
