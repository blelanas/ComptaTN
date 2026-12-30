import clsx from 'clsx';
import { CheckCircle2, CircleAlert, Eye, Pencil } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Modal, useToast } from '@/components/ui';
import { usePlanComptable } from '@/features/plan-comptable/store';
import { formatDate } from '@/features/societes/model';
import { useCompany } from '@/lib/company';
import { errorMessage } from '@/lib/errors';
import { formatMontant } from '@/lib/money';
import { raisons } from './ChangementJournal';
import { foliosDe, moisLabel, totaux, validateEcriture, type Ecriture, type Folio } from './ecritures';
import { JournalCode } from './JournauxPage';
import type { Journal } from './journaux';
import { Field } from './shared';
import { useCompta } from './store';

const TH = 'border-b border-line bg-brand-100 px-3 py-2 text-left text-[13px] font-semibold text-brand-800';
const TD = 'border-b border-line/60 px-3 py-2';
/** On a phone: journal, month, number of entries and the buttons. */
const LARGE = 'hidden md:table-cell';

const pieces = (n: number) => `${n} pièce${n > 1 ? 's' : ''}`;

/** One row per journal and month already started: open it, or validate its drafts. */
export function ListeFolios({ lien }: { lien: (journal: string, mois: string) => string }) {
  const { ecritures, journaux } = useCompta();
  const { exercice } = useCompany();
  const navigate = useNavigate();
  const [journal, setJournal] = useState('');
  const [mois, setMois] = useState('');
  const [aValider, setAValider] = useState<{ journal: Journal; mois: string } | null>(null);

  const folios = useMemo(() => foliosDe(ecritures, journaux.map((j) => j.code)), [ecritures, journaux]);
  if (folios.length === 0) return null;

  const parCode = new Map(journaux.map((j) => [j.code, j]));
  const codes = [...new Set(folios.map((f) => f.journal))];
  const lesMois = [...new Set(folios.map((f) => f.mois))];
  const visibles = folios.filter((f) => (!journal || f.journal === journal) && (!mois || f.mois === mois));
  const somme = (champ: 'pieces' | 'brouillards' | 'debit' | 'credit') => visibles.reduce((s, f) => s + f[champ], 0);
  const cloture = exercice.statut === 'cloture';

  /** The opening balance has its own page; a closed journal can only be read. */
  const adresse = (f: Folio) => {
    const j = parCode.get(f.journal);
    if (j?.type === 'an') return '/app/comptabilite/balance-ouverture';
    return j?.actif ? lien(f.journal, f.mois) : `/app/saisie/ecritures?journal=${encodeURIComponent(f.journal)}&mois=${f.mois}`;
  };

  return (
    <section className="card mt-6 overflow-hidden" aria-labelledby="titre-folios">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4 print:hidden">
        <div className="mr-auto">
          <h2 id="titre-folios" className="text-lg font-bold">
            Saisies par mois
          </h2>
          <p className="text-sm text-muted">Une ligne par journal et par mois.</p>
        </div>
        <select className="input w-full cursor-pointer sm:w-48" value={journal} onChange={(e) => setJournal(e.target.value)} aria-label="Filtrer par journal">
          <option value="">Tous les journaux</option>
          {codes.map((c) => (
            <option key={c} value={c}>
              {c} · {parCode.get(c)?.libelle ?? 'Journal supprimé'}
            </option>
          ))}
        </select>
        <select className="input w-full cursor-pointer sm:w-44" value={mois} onChange={(e) => setMois(e.target.value)} aria-label="Filtrer par mois">
          <option value="">Tous les mois</option>
          {lesMois.map((m) => (
            <option key={m} value={m}>
              {moisLabel(m)}
            </option>
          ))}
        </select>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className={clsx(TH, 'md:pl-5')}>Journal</th>
              <th className={clsx(TH, LARGE)}>Mois</th>
              <th className={clsx(TH, 'text-right')}>Pièces</th>
              <th className={clsx(TH, LARGE, 'text-right')}>Brouillards</th>
              <th className={clsx(TH, LARGE, 'text-right')}>Total débit</th>
              <th className={clsx(TH, LARGE, 'text-right')}>Total crédit</th>
              <th className={clsx(TH, 'print:hidden')}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((f) => {
              const j = parCode.get(f.journal);
              const nom = j?.libelle ?? f.journal;
              const saisir = !cloture && j?.actif;
              return (
                <tr
                  key={`${f.journal}|${f.mois}`}
                  className="cursor-pointer hover:bg-brand-50/60"
                  onClick={(e) => !(e.target as HTMLElement).closest('a,button') && navigate(adresse(f))}
                >
                  <td className={clsx(TD, 'md:pl-5')}>
                    <span className="flex items-center gap-2.5">
                      {j && <JournalCode journal={j} />}
                      <span className="min-w-0">
                        <span className="block font-medium [overflow-wrap:anywhere]">{nom}</span>
                        <span className="block text-[13px] text-muted md:hidden">{moisLabel(f.mois)}</span>
                      </span>
                    </span>
                  </td>
                  <td className={clsx(TD, LARGE, 'whitespace-nowrap')}>{moisLabel(f.mois)}</td>
                  <td className={clsx(TD, 'num text-right')}>{f.pieces}</td>
                  <td className={clsx(TD, LARGE, 'num text-right', f.brouillards > 0 ? 'font-semibold text-warning-600' : 'text-faint')}>{f.brouillards || '—'}</td>
                  <td className={clsx(TD, LARGE, 'num whitespace-nowrap text-right')}>{formatMontant(f.debit)}</td>
                  <td className={clsx(TD, LARGE, 'num whitespace-nowrap text-right', f.debit !== f.credit && 'font-semibold text-danger-600')}>{formatMontant(f.credit)}</td>
                  <td className={clsx(TD, 'print:hidden')}>
                    <span className="flex flex-col items-stretch justify-end gap-1.5 md:flex-row">
                      <Link to={adresse(f)} className="btn btn-secondary h-9 px-3 text-[13px]" aria-label={`${saisir ? 'Saisir' : 'Voir'} ${nom}, ${moisLabel(f.mois)}`}>
                        {saisir ? <Pencil className="size-3.5" /> : <Eye className="size-3.5" />} {saisir ? 'Saisir' : 'Voir'}
                      </Link>
                      {saisir && j.type !== 'an' && f.brouillards > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary h-9 whitespace-nowrap px-3 text-[13px]"
                          aria-label={`Valider ${nom}, ${moisLabel(f.mois)} : ${f.brouillards} brouillard${f.brouillards > 1 ? 's' : ''}`}
                          onClick={() => setAValider({ journal: j, mois: f.mois })}
                        >
                          <CheckCircle2 className="size-3.5" /> Valider ({f.brouillards})
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
            {visibles.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  Aucune saisie pour ce journal et ce mois.
                </td>
              </tr>
            )}
          </tbody>
          {visibles.length > 1 && (
            <tfoot>
              <tr className="font-bold">
                <td className="px-3 py-3 text-muted md:pl-5">Total</td>
                <td className={LARGE} />
                <td className="num px-3 py-3 text-right">{somme('pieces')}</td>
                <td className={clsx(LARGE, 'num px-3 py-3 text-right')}>{somme('brouillards') || '—'}</td>
                <td className={clsx(LARGE, 'num whitespace-nowrap px-3 py-3 text-right')}>{formatMontant(somme('debit'))}</td>
                <td className={clsx(LARGE, 'num whitespace-nowrap px-3 py-3 text-right')}>{formatMontant(somme('credit'))}</td>
                <td className="print:hidden" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {aValider && <ValiderFolio journal={aValider.journal} mois={aValider.mois} onClose={() => setAValider(null)} />}
    </section>
  );
}

/** Says what will be validated and what cannot be, before doing it. */
function ValiderFolio({ journal, mois, onClose }: { journal: Journal; mois: string; onClose: () => void }) {
  const { ecritures, journaux, validerEcritures } = useCompta();
  const { accounts } = usePlanComptable();
  const { exercice } = useCompany();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const controles = ecritures
    .filter((e) => e.statut === 'brouillard' && e.journal === journal.code && e.date.startsWith(mois))
    .map((e) => ({ e, motifs: raisons(validateEcriture(e, { accounts, journaux, exercice }, true)) }));
  const pretes = controles.filter((c) => c.motifs.length === 0).map((c) => c.e);
  const bloquees = controles.filter((c) => c.motifs.length > 0);
  const importees = pretes.filter((e) => e.importId).length;
  const total = pretes.reduce((s, e) => s + totaux(e.lignes).debit, 0);
  const lienPiece = (e: Ecriture) => `/app/saisie?journal=${encodeURIComponent(e.journal)}&mois=${mois}&id=${e.id}`;

  const valider = async () => {
    setBusy(true);
    try {
      const n = (await validerEcritures(pretes)).length;
      toast(`${pieces(n)} validée${n > 1 ? 's' : ''}`);
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'danger');
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      title="Valider les brouillards"
      description={`${journal.libelle}, ${moisLabel(mois).toLowerCase()}.`}
      footer={
        <>
          <button className="btn btn-secondary" disabled={busy} onClick={onClose}>
            Annuler
          </button>
          <button className="btn btn-primary" disabled={busy || pretes.length === 0} onClick={() => void valider()}>
            <CheckCircle2 className="size-4" /> {busy ? 'Validation…' : `Valider ${pieces(pretes.length)}`}
          </button>
        </>
      }
    >
      <div className="max-h-[50vh] space-y-3 overflow-y-auto text-sm">
        {pretes.length > 0 && (
          <p>
            <strong>{pieces(pretes.length)}</strong> à valider, pour un total de <strong className="num">{formatMontant(total)} TND</strong>. Une écriture validée ne se modifie plus.
          </p>
        )}
        {importees > 0 && (
          <p className="rounded-xl bg-warning-50 px-3.5 py-2.5 text-warning-600">
            {importees > 1 ? `${importees} de ces pièces viennent` : 'Une de ces pièces vient'} d’un import. Une fois validé{importees > 1 ? 'es' : 'e'}, l’import ne pourra plus être annulé en entier.
          </p>
        )}
        {bloquees.length > 0 && (
          <>
            <p className="font-semibold text-danger-600">
              {bloquees.length > 1 ? `${pieces(bloquees.length)} ne peuvent pas être validées et resteront en brouillard.` : 'Une pièce ne peut pas être validée et restera en brouillard.'}
            </p>
            <ul className="space-y-2">
              {bloquees.map(({ e, motifs }) => (
                <li key={e.id} className="rounded-xl border border-danger-600/40 px-3.5 py-3">
                  <p className="flex items-start gap-2 font-semibold">
                    <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger-600" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      N° {e.ordre} · {formatDate(e.date)} · {e.libelle || 'Sans libellé'}
                    </span>
                  </p>
                  <ul className="mt-1 list-disc pl-10 text-ink-soft">
                    {motifs.slice(0, 4).map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                    {motifs.length > 4 && (
                      <li>
                        et {motifs.length - 4} autre{motifs.length > 5 ? 's points' : ' point'}
                      </li>
                    )}
                  </ul>
                  <Link to={lienPiece(e)} className="ml-6 mt-1 inline-block py-1 font-semibold text-brand-700 hover:underline">
                    Corriger
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Journal + month, then the entry page: the « nouveau folio » of other programs. */
export function NouvelleSaisie({
  actifs,
  lesMois,
  moisInitial,
  lien,
  onClose,
}: {
  actifs: Journal[];
  lesMois: string[];
  moisInitial: string;
  lien: (journal: string, mois: string) => string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [journal, setJournal] = useState('');
  const [mois, setMois] = useState(moisInitial);
  return (
    <Modal open onClose={onClose} size="sm" title="Nouvelle saisie" description="Choisissez le journal et le mois.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (journal) navigate(lien(journal, mois));
        }}
      >
        <Field label="Journal">
          <select className="input cursor-pointer" autoFocus value={journal} onChange={(e) => setJournal(e.target.value)}>
            <option value="">Choisir…</option>
            {actifs
              .filter((j) => j.type !== 'an')
              .map((j) => (
                <option key={j.code} value={j.code}>
                  {j.code} · {j.libelle}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Mois">
          <select className="input cursor-pointer" value={mois} onChange={(e) => setMois(e.target.value)}>
            {lesMois.map((m) => (
              <option key={m} value={m}>
                {moisLabel(m)}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-primary" disabled={!journal}>
            Saisir
          </button>
        </div>
      </form>
    </Modal>
  );
}
