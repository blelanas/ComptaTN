import clsx from 'clsx';
import { CheckCircle2, History, Lock, Plus, Save, Trash2, TriangleAlert } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, ConfirmDialog, PageHeader, useToast } from '@/components/ui';
import { usePlanComptable } from '@/features/plan-comptable/store';
import {
  emptyLigne,
  hasErrors,
  isEmptyLigne,
  moisDeExercice,
  totaux,
  validateEcriture,
  type Ecriture,
  type EcritureDraft,
  type LigneEcriture,
} from '@/features/saisie/ecritures';
import { MontantInput } from '@/features/saisie/MontantInput';
import { AccountPicker, ComptaGate, useAccountLabel } from '@/features/saisie/shared';
import { useCompta } from '@/features/saisie/store';
import { formatDate } from '@/features/societes/model';
import { usePageActions } from '@/layout/actions';
import { useCompany } from '@/lib/company';
import { csvMontant, download, toCsv } from '@/lib/csv';
import { errorMessage } from '@/lib/errors';
import { formatMontant } from '@/lib/money';
import {
  COMPTE_REPORT_CREDITEUR,
  COMPTE_REPORT_DEBITEUR,
  exercicePrecedent,
  parseBalanceImport,
  reportANouveau,
  type LigneImport,
} from './calculs';
import { Montant, TH, useJournauxAN } from './shared';

export default function BalanceOuverturePage() {
  return (
    <ComptaGate title="Balance d’ouverture">
      <BalanceOuvertureView />
    </ComptaGate>
  );
}

function BalanceOuvertureView() {
  const { ecritures, journaux } = useCompta();
  const { exercice } = useCompany();
  const journauxAN = useJournauxAN();
  const journal = journaux.find((j) => j.type === 'an' && j.actif) ?? journaux.find((j) => j.type === 'an');
  const existantes = useMemo(() => ecritures.filter((e) => journauxAN.has(e.journal)), [ecritures, journauxAN]);
  const cible = existantes[0];

  if (!journal) {
    return (
      <>
        <PageHeader title="Balance d’ouverture" description={`Exercice ${exercice.annee}`} />
        <div className="card flex flex-col items-center gap-3 p-10 text-center">
          <TriangleAlert className="size-8 text-warning-600" />
          <p className="font-semibold">Aucun journal d’à-nouveaux</p>
          <p className="max-w-md text-sm text-muted">La balance d’ouverture est passée dans un journal de type « À-nouveaux ». Créez-en un d’abord.</p>
          <Link to="/app/comptabilite/journaux" className="btn btn-primary mt-1">
            Ouvrir les journaux
          </Link>
        </div>
      </>
    );
  }

  // Re-mount the editor when the saved entry changes (save, validation, deletion).
  return <Editeur key={`${cible?.id ?? 'new'}-${cible?.statut ?? ''}`} journalCode={journal.code} cible={cible} autres={existantes.length - 1} />;
}

const LIGNES_VIDES = 6;

function Editeur({ journalCode, cible, autres }: { journalCode: string; cible: Ecriture | undefined; autres: number }) {
  const { journaux, saveEcriture, deleteEcriture } = useCompta();
  const { company, exercice, repo, lectureSeule } = useCompany();
  const plan = usePlanComptable();
  const label = useAccountLabel();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [lignes, setLignes] = useState<LigneEcriture[]>(() =>
    cible ? cible.lignes.map((l) => ({ ...l })) : Array.from({ length: LIGNES_VIDES }, emptyLigne),
  );
  const [checkMode, setCheckMode] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{ tone: 'brand' | 'warning'; text: string } | null>(null);
  const [rejets, setRejets] = useState<LigneImport[]>([]);
  const [confirm, setConfirm] = useState<null | 'report' | 'supprimer'>(null);
  const [initiales, setInitiales] = useState(() => JSON.stringify(cible?.lignes ?? []));

  const precedent = exercicePrecedent(exercice, company.exercices);
  const validee = cible?.statut === 'validee';
  const verrouillee = validee || lectureSeule;
  const remplies = lignes.filter((l) => !isEmptyLigne(l));
  const t = totaux(remplies);

  const draft: EcritureDraft = {
    journal: journalCode,
    date: exercice.debut,
    piece: 'BO',
    libelle: `Balance d’ouverture ${exercice.annee}`,
    lignes,
  };
  const ctx = { accounts: plan.accounts, journaux, exercice };
  const errors = checkMode === null ? null : validateEcriture(draft, ctx, checkMode);

  const setLigne = (i: number, patch: Partial<LigneEcriture>) => setLignes((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const replaceAll = (next: LigneEcriture[]) => {
    setLignes(next.length ? [...next, emptyLigne()] : Array.from({ length: LIGNES_VIDES }, emptyLigne));
    setCheckMode(null);
  };

  const reprendre = async () => {
    if (!precedent) return;
    setBusy(true);
    try {
      const prev = await repo.loadEcritures(company.id, moisDeExercice(precedent));
      const r = reportANouveau(prev);
      if (r.lignes.length === 0) {
        setInfo({ tone: 'warning', text: `Aucun solde à reprendre : l’exercice ${precedent.annee} n’a pas d’écriture.` });
        return;
      }
      // The result goes to « résultats reportés »: make sure the account exists.
      const known = new Set(plan.accounts.map((a) => a.numero));
      if (r.resultat > 0 && !known.has(COMPTE_REPORT_CREDITEUR)) {
        plan.add({ numero: COMPTE_REPORT_CREDITEUR, libelle: 'Résultats reportés antérieurs (créditeurs)' });
      }
      if (r.resultat < 0 && !known.has(COMPTE_REPORT_DEBITEUR)) {
        plan.add({ numero: COMPTE_REPORT_DEBITEUR, libelle: 'Résultats reportés antérieurs (débiteurs)' });
      }
      replaceAll(r.lignes);
      setRejets([]);
      const res =
        r.resultat === 0
          ? 'résultat nul'
          : `${r.resultat > 0 ? 'bénéfice' : 'perte'} de ${formatMontant(Math.abs(r.resultat))} TND reporté en ${r.resultat > 0 ? COMPTE_REPORT_CREDITEUR : COMPTE_REPORT_DEBITEUR}`;
      setInfo({
        tone: r.brouillards ? 'warning' : 'brand',
        text:
          `${r.lignes.length} soldes repris de l’exercice ${precedent.annee} (${res}).` +
          (r.brouillards ? ` Attention : ${r.brouillards} brouillard${r.brouillards > 1 ? 's' : ''} de ${precedent.annee} ${r.brouillards > 1 ? 'sont inclus' : 'est inclus'} ; validez-les pour figer les montants.` : ''),
      });
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const importer = async (file: File) => {
    const rows = parseBalanceImport(await file.text(), plan.accounts);
    const ok = rows.filter((r) => !r.erreur);
    const ko = rows.filter((r) => r.erreur);
    if (ok.length === 0) {
      setRejets(ko);
      setInfo({ tone: 'warning', text: 'Aucune ligne utilisable dans ce fichier. Format attendu : compte ; débit ; crédit (une ligne par compte).' });
      return;
    }
    replaceAll(ok.map((r) => ({ compte: r.compte, libelle: '', debit: r.debit, credit: r.credit })));
    setRejets(ko);
    setInfo({
      tone: ko.length ? 'warning' : 'brand',
      text: `${ok.length} ligne${ok.length > 1 ? 's' : ''} importée${ok.length > 1 ? 's' : ''} depuis « ${file.name} »${ko.length ? `, ${ko.length} ignorée${ko.length > 1 ? 's' : ''} (voir ci-dessous)` : ''}.`,
    });
  };

  const enregistrer = async (valider: boolean) => {
    setCheckMode(valider);
    if (hasErrors(validateEcriture(draft, ctx, valider))) return;
    setBusy(true);
    try {
      const saved = await saveEcriture(draft, cible, valider);
      setInitiales(JSON.stringify(remplies));
      toast(saved.statut === 'validee' ? `Balance d’ouverture validée · n° ${saved.numero}` : 'Balance d’ouverture enregistrée en brouillard');
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const supprimer = async () => {
    if (!cible) return;
    setBusy(true);
    try {
      await deleteEcriture(cible);
      toast('Balance d’ouverture supprimée');
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const exporter = () =>
    download(
      `balance-ouverture-${company.code}-${exercice.annee}.csv`,
      toCsv([['Compte', 'Débit', 'Crédit'], ...remplies.map((l) => [l.compte, csvMontant(l.debit), csvMontant(l.credit)])]),
    );
  const figee = 'La balance d’ouverture est validée : elle ne se modifie plus';

  usePageActions({
    ajouter: verrouillee
      ? { run: () => {}, titre: figee, inactif: true }
      : { run: () => setLignes((ls) => [...ls, emptyLigne()]), titre: 'Ajouter une ligne' },
    supprimer: cible && !verrouillee && { run: () => setConfirm('supprimer'), titre: 'Supprimer la balance d’ouverture', inactif: busy },
    importer: verrouillee
      ? { run: () => {}, titre: figee, inactif: true }
      : { run: () => fileRef.current?.click(), titre: 'Importer un fichier CSV : compte ; débit ; crédit', inactif: busy },
    exporter: remplies.length > 0 && { run: exporter, titre: 'Exporter la balance d’ouverture pour Excel' },
    modifie: !verrouillee && JSON.stringify(remplies) !== initiales,
  });

  return (
    <>
      <PageHeader
        title="Balance d’ouverture"
        description={
          <>
            Exercice {exercice.annee} · soldes au {formatDate(exercice.debut)}, passés dans le journal <span className="font-mono font-semibold">{journalCode}</span>
          </>
        }
        actions={
          !verrouillee && (
            <>
              {precedent && (
                <button
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => (remplies.length ? setConfirm('report') : void reprendre())}
                >
                  <History className="size-4" /> Reprendre l’exercice {precedent.annee}
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void importer(f);
                }}
              />
            </>
          )
        }
      />

      {cible && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          {validee ? (
            <Badge tone="success">
              <Lock className="mr-1 inline size-3" /> Validée · n° {cible.numero}
            </Badge>
          ) : (
            <Badge tone="warning">Brouillard</Badge>
          )}
          {validee && <span className="text-muted">Une écriture validée ne se modifie plus : corrigez par une écriture d’OD.</span>}
          {autres > 0 && (
            <span className="text-muted">
              · {autres} autre{autres > 1 ? 's' : ''} écriture{autres > 1 ? 's' : ''} d’à-nouveaux dans l’exercice (
              <Link to={`/app/saisie/ecritures?journal=${journalCode}`} className="font-semibold text-brand-700 hover:underline">
                voir
              </Link>
              )
            </span>
          )}
        </div>
      )}

      {!cible && lectureSeule && <p className="mb-4 text-sm text-muted">Aucune balance d’ouverture pour cet exercice.</p>}
      {!cible && !info && !lectureSeule && (
        <div className="mb-4 rounded-xl border border-line bg-surface p-4 text-sm text-ink-soft">
          Saisissez le solde de chaque compte au {formatDate(exercice.debut)}
          {precedent ? `, reprenez-les de l’exercice ${precedent.annee}` : ''} ou importez la balance de votre ancien logiciel (bouton Importer, fichier
          CSV : <span className="font-mono">compte ; débit ; crédit</span>). Comptes de bilan seulement (classes 1 à 5).
        </div>
      )}

      {info && (
        <div
          className={clsx(
            'mb-4 flex items-start gap-2 rounded-xl px-4 py-3 text-sm',
            info.tone === 'brand' ? 'bg-brand-50 text-brand-800' : 'bg-warning-50 text-warning-600',
          )}
        >
          {info.tone === 'brand' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" />}
          <span>{info.text}</span>
        </div>
      )}

      {rejets.length > 0 && (
        <details className="mb-4 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
          <summary className="cursor-pointer font-semibold">
            {rejets.length} ligne{rejets.length > 1 ? 's' : ''} ignorée{rejets.length > 1 ? 's' : ''}
          </summary>
          <ul className="mt-2 space-y-1 text-muted">
            {rejets.slice(0, 50).map((r) => (
              <li key={r.ligne}>
                Ligne {r.ligne} · <span className="font-mono">{r.compte}</span> : {r.erreur}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                <th className={clsx(TH, 'w-12')}>#</th>
                <th className={TH}>Compte</th>
                <th className={clsx(TH, 'w-48 text-right')}>Solde débiteur</th>
                <th className={clsx(TH, 'w-48 text-right')}>Solde créditeur</th>
                {!verrouillee && <th className={clsx(TH, 'w-12')} />}
              </tr>
            </thead>
            <tbody>
              {verrouillee
                ? remplies.map((l, i) => (
                    <tr key={i}>
                      <td className="border-b border-line/60 px-3 py-2 text-xs text-faint">{i + 1}</td>
                      <td className="border-b border-line/60 px-3 py-2">
                        <span className="font-mono font-semibold">{l.compte}</span> <span className="text-muted">{label(l.compte)}</span>
                      </td>
                      <Montant value={l.debit} className="border-b border-line/60" />
                      <Montant value={l.credit} className="border-b border-line/60" />
                    </tr>
                  ))
                : lignes.map((l, i) => {
                    const e = errors?.lignes[i];
                    return (
                      <tr key={i} className="align-top">
                        <td className="border-b border-line/60 px-3 py-2.5 text-xs text-faint">{i + 1}</td>
                        <td className="border-b border-line/60 px-3 py-1.5">
                          <AccountPicker
                            value={l.compte}
                            onChange={(compte) => setLigne(i, { compte })}
                            invalid={!!e?.compte}
                            placeholder="Compte"
                            ariaLabel={`Compte, ligne ${i + 1}`}
                            className="h-9 w-full max-w-xs"
                          />
                          <p className={clsx('mt-0.5 truncate text-xs', e?.compte ? 'text-danger-600' : 'text-muted')}>
                            {e?.compte ?? label(l.compte)}
                          </p>
                        </td>
                        <td className="border-b border-line/60 px-3 py-1.5">
                          <MontantInput
                            value={l.debit}
                            onChange={(debit) => setLigne(i, { debit, credit: debit ? 0 : l.credit })}
                            invalid={!!e?.montant}
                            ariaLabel={`Solde débiteur, ligne ${i + 1}`}
                            className="h-9"
                          />
                        </td>
                        <td className="border-b border-line/60 px-3 py-1.5">
                          <MontantInput
                            value={l.credit}
                            onChange={(credit) => setLigne(i, { credit, debit: credit ? 0 : l.debit })}
                            invalid={!!e?.montant}
                            ariaLabel={`Solde créditeur, ligne ${i + 1}`}
                            className="h-9"
                          />
                          {e?.montant && <p className="mt-0.5 text-xs text-danger-600">{e.montant}</p>}
                        </td>
                        <td className="border-b border-line/60 px-2 py-1.5 text-center">
                          <button
                            className="btn btn-ghost h-9 px-2 text-faint hover:text-danger-600"
                            aria-label={`Supprimer la ligne ${i + 1}`}
                            onClick={() => setLignes((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : [emptyLigne()]))}
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2} className="px-3 py-3">
                  {!verrouillee && (
                    <button className="btn btn-ghost h-8 px-2 text-[13px]" onClick={() => setLignes((ls) => [...ls, emptyLigne()])}>
                      <Plus className="size-3.5" /> Ajouter une ligne
                    </button>
                  )}
                  <span className="float-right pt-1.5 text-[13px] font-semibold text-muted">
                    Total ({remplies.length} compte{remplies.length > 1 ? 's' : ''})
                  </span>
                </td>
                <Montant value={t.debit} strong />
                <Montant value={t.credit} strong />
                {!verrouillee && <td />}
              </tr>
            </tfoot>
          </table>
        </div>

        {!verrouillee && (
          <div className="flex flex-wrap items-center gap-3 border-t border-line bg-paper/60 px-4 py-3">
            {remplies.length > 0 &&
              (t.ecart === 0 ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-success-600">
                  <CheckCircle2 className="size-4" /> Équilibrée
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-danger-600">
                  <TriangleAlert className="size-4" /> Écart {formatMontant(Math.abs(t.ecart))} ({t.ecart > 0 ? 'manque au crédit' : 'manque au débit'})
                </span>
              ))}
            {errors?.global && <span className="text-sm text-danger-600">{errors.global}</span>}
            <div className="ml-auto flex flex-wrap gap-2">
              {cible && (
                <button className="btn btn-ghost text-danger-600" disabled={busy} onClick={() => setConfirm('supprimer')}>
                  <Trash2 className="size-4" /> Supprimer
                </button>
              )}
              <button className="btn btn-secondary" disabled={busy || remplies.length === 0} onClick={() => void enregistrer(false)}>
                <Save className="size-4" /> Brouillard
              </button>
              <button className="btn btn-primary" disabled={busy || remplies.length === 0} onClick={() => void enregistrer(true)}>
                <CheckCircle2 className="size-4" /> Valider
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirm === 'report'}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void reprendre();
        }}
        title={`Reprendre l’exercice ${precedent?.annee ?? ''} ?`}
        message="Les lignes déjà saisies ici seront remplacées par les soldes de fin de l’exercice précédent."
        confirmLabel="Remplacer les lignes"
      />
      <ConfirmDialog
        open={confirm === 'supprimer'}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void supprimer();
        }}
        title="Supprimer la balance d’ouverture ?"
        message="Le brouillard est supprimé. Vous pourrez la saisir à nouveau."
        confirmLabel="Supprimer"
        danger
      />
    </>
  );
}
