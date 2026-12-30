import clsx from 'clsx';
import { CheckCircle2, ChevronRight, FileSearch, Pencil, Plus, Search } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, ConfirmDialog, PageHeader, useToast } from '@/components/ui';
import { formatDate } from '@/features/societes/model';
import { usePageActions } from '@/layout/actions';
import { useCompany } from '@/lib/company';
import { download } from '@/lib/csv';
import { errorMessage } from '@/lib/errors';
import { formatMontant, formatMontantOuVide } from '@/lib/money';
import {
  ecrituresToCsv,
  matchesEcriture,
  moisDe,
  moisDeExercice,
  moisLabel,
  totaux,
  type Ecriture,
  type StatutEcriture,
} from './ecritures';
import { JournalCode } from './JournauxPage';
import { ComptaGate, useAccountLabel } from './shared';
import { useCompta } from './store';

export default function EcrituresPage() {
  return (
    <ComptaGate title="Liste des écritures">
      <EcrituresView />
    </ComptaGate>
  );
}

function EcrituresView() {
  const { ecritures, journaux, validerEcritures, deleteEcriture } = useCompta();
  const { exercice, company, lectureSeule } = useCompany();
  const label = useAccountLabel();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const journal = params.get('journal') ?? '';
  const mois = params.get('mois') ?? '';
  const statut = (params.get('statut') ?? '') as StatutEcriture | '';
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  /** Line chosen for Ouvrir / Supprimer (the checkboxes are for the validation). */
  const [ligne, setLigne] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Ecriture | null>(null);
  const allMois = useMemo(() => moisDeExercice(exercice), [exercice]);
  const journalByCode = useMemo(() => new Map(journaux.map((j) => [j.code, j])), [journaux]);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setSelected(new Set());
  };

  const list = useMemo(
    () =>
      ecritures.filter(
        (e) =>
          (!journal || e.journal === journal) &&
          (!mois || moisDe(e.date) === mois) &&
          (!statut || e.statut === statut) &&
          matchesEcriture(e, query),
      ),
    [ecritures, journal, mois, statut, query],
  );

  const sum = useMemo(
    () =>
      list.reduce(
        (acc, e) => {
          const t = totaux(e.lignes);
          return { debit: acc.debit + t.debit, credit: acc.credit + t.credit };
        },
        { debit: 0, credit: 0 },
      ),
    [list],
  );

  const valides = (e: Ecriture) => !lectureSeule && e.statut === 'brouillard' && e.libelle && e.lignes.length >= 2 && totaux(e.lignes).ecart === 0;
  const selectable = list.filter(valides);
  const chosen = selectable.filter((e) => selected.has(e.id));
  const brouillards = ecritures.filter((e) => e.statut === 'brouillard').length;
  const desequilibrees = ecritures.filter((e) => totaux(e.lignes).ecart !== 0).length;

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  const validate = async () => {
    setBusy(true);
    try {
      const done = await validerEcritures(chosen);
      setSelected(new Set());
      toast(`${done.length} écriture${done.length > 1 ? 's' : ''} validée${done.length > 1 ? 's' : ''}`);
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const ouvrir = (e: Ecriture) => navigate(`/app/saisie?journal=${e.journal}&mois=${moisDe(e.date)}&id=${e.id}`);
  const courante = list.find((e) => e.id === ligne);
  usePageActions({
    ouvrir: courante && { run: () => ouvrir(courante), titre: `Ouvrir « ${courante.libelle || 'Sans libellé'} »` },
    supprimer: courante && {
      run: () => setToDelete(courante),
      inactif: courante.statut === 'validee',
      titre: courante.statut === 'validee' ? 'Une écriture validée ne se supprime pas' : 'Supprimer ce brouillard',
    },
    exporter: list.length > 0 && {
      run: () => download(`ecritures-${company.code}-${exercice.annee}.csv`, ecrituresToCsv(list)),
      titre: 'Exporter les écritures affichées pour Excel',
    },
  });

  const supprimer = async (e: Ecriture) => {
    try {
      await deleteEcriture(e);
      toast('Brouillard supprimé');
    } catch (err) {
      toast(errorMessage(err), 'danger');
    }
  };

  return (
    <>
      <PageHeader
        title="Liste des écritures"
        description={`Exercice ${exercice.annee} · ${ecritures.length} écriture${ecritures.length > 1 ? 's' : ''}`}
      />

      {(brouillards > 0 || desequilibrees > 0) && (
        <div className="mb-4 flex flex-wrap gap-2 text-[13px]">
          {brouillards > 0 && (
            <button
              className="inline-flex items-center gap-1.5 rounded-full bg-warning-50 px-3 py-1 font-semibold text-warning-600"
              onClick={() => setParam('statut', 'brouillard')}
            >
              {brouillards} brouillard{brouillards > 1 ? 's' : ''} à valider
            </button>
          )}
          {desequilibrees > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-50 px-3 py-1 font-semibold text-danger-600">
              {desequilibrees} écriture{desequilibrees > 1 ? 's' : ''} déséquilibrée{desequilibrees > 1 ? 's' : ''}
            </span>
          )}
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="grid gap-3 border-b border-line p-4 print:hidden md:grid-cols-[1fr_10rem_11rem_10rem]">
          <label className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input
              className="input pl-9"
              placeholder="Libellé, pièce, compte, montant…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Rechercher"
            />
          </label>
          <select className="input cursor-pointer" value={journal} onChange={(e) => setParam('journal', e.target.value)} aria-label="Journal">
            <option value="">Tous les journaux</option>
            {journaux.map((j) => (
              <option key={j.code} value={j.code}>
                {j.code} · {j.libelle}
              </option>
            ))}
          </select>
          <select className="input cursor-pointer" value={mois} onChange={(e) => setParam('mois', e.target.value)} aria-label="Mois">
            <option value="">Tous les mois</option>
            {allMois.map((m) => (
              <option key={m} value={m}>
                {moisLabel(m)}
              </option>
            ))}
          </select>
          <select className="input cursor-pointer" value={statut} onChange={(e) => setParam('statut', e.target.value)} aria-label="Statut">
            <option value="">Tous les statuts</option>
            <option value="brouillard">Brouillards</option>
            <option value="validee">Validées</option>
          </select>
        </div>

        {chosen.length > 0 && (
          <div className="flex items-center gap-3 border-b border-line bg-brand-50 px-4 py-2.5 text-sm">
            <span className="font-semibold">{chosen.length} sélectionnée{chosen.length > 1 ? 's' : ''}</span>
            <button className="btn btn-primary ml-auto h-8 px-3 text-[13px]" disabled={busy} onClick={() => void validate()}>
              <CheckCircle2 className="size-3.5" /> {busy ? 'Validation…' : 'Valider la sélection'}
            </button>
          </div>
        )}

        {list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">
              <FileSearch className="size-7" />
            </span>
            <p className="font-semibold">{ecritures.length ? 'Aucune écriture ne correspond aux filtres.' : 'Aucune écriture pour l’instant.'}</p>
            {!ecritures.length && !lectureSeule && (
              <Link to="/app/saisie" className="btn btn-primary mt-1">
                <Plus className="size-4" /> Saisir la première écriture
              </Link>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="text-left text-[13px] font-semibold text-brand-800">
                  <th className="w-10 border-b border-line bg-brand-100 py-2.5 pl-4">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--color-brand-600)]"
                      aria-label="Tout sélectionner"
                      disabled={selectable.length === 0}
                      checked={selectable.length > 0 && chosen.length === selectable.length}
                      onChange={(e) => setSelected(e.target.checked ? new Set(selectable.map((x) => x.id)) : new Set())}
                    />
                  </th>
                  <th className="border-b border-line bg-brand-100 px-3 py-2.5">Journal</th>
                  <th className="border-b border-line bg-brand-100 px-3 py-2.5">N°</th>
                  <th className="border-b border-line bg-brand-100 px-3 py-2.5">Date</th>
                  <th className="border-b border-line bg-brand-100 px-3 py-2.5">Pièce</th>
                  <th className="border-b border-line bg-brand-100 px-3 py-2.5">Libellé</th>
                  <th className="border-b border-line bg-brand-100 px-3 py-2.5 text-right">Débit</th>
                  <th className="border-b border-line bg-brand-100 px-3 py-2.5 text-right">Crédit</th>
                  <th className="w-20 border-b border-line bg-brand-100 px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {list.map((e) => {
                  const t = totaux(e.lignes);
                  const isOpen = open.has(e.id);
                  const j = journalByCode.get(e.journal);
                  return (
                    <Fragment key={e.id}>
                      <tr
                        aria-selected={ligne === e.id}
                        onClick={(ev) => {
                          if (!(ev.target as HTMLElement).closest('button, input')) setLigne((l) => (l === e.id ? null : e.id));
                        }}
                        tabIndex={0}
                        onKeyDown={(ev) => {
                          if (ev.target !== ev.currentTarget || (ev.key !== 'Enter' && ev.key !== ' ')) return;
                          ev.preventDefault();
                          setLigne((l) => (l === e.id ? null : e.id));
                        }}
                        onDoubleClick={() => ouvrir(e)}
                        className={clsx(
                          'group cursor-pointer transition-colors',
                          ligne === e.id
                            ? 'bg-brand-50 shadow-[inset_3px_0_0_var(--color-brand-600)]'
                            : clsx('hover:bg-brand-50/50', isOpen && 'bg-brand-50/50'),
                        )}
                      >
                        <td className="border-b border-line/70 py-2.5 pl-4">
                          <input
                            type="checkbox"
                            className="size-4 accent-[var(--color-brand-600)]"
                            aria-label={`Sélectionner ${e.libelle}`}
                            disabled={!valides(e)}
                            checked={selected.has(e.id)}
                            onChange={() => setSelected((s) => toggle(s, e.id))}
                          />
                        </td>
                        <td className="border-b border-line/70 px-3 py-2.5">
                          {j ? <JournalCode journal={j} /> : <span className="font-mono text-xs">{e.journal}</span>}
                        </td>
                        <td className="border-b border-line/70 px-3 py-2.5">
                          {e.statut === 'validee' ? (
                            <span className="font-mono text-[12.5px] font-semibold">{e.numero}</span>
                          ) : (
                            <Badge tone="warning">Brouillard</Badge>
                          )}
                        </td>
                        <td className="num border-b border-line/70 px-3 py-2.5">{formatDate(e.date)}</td>
                        <td className="border-b border-line/70 px-3 py-2.5 text-muted">{e.piece || '—'}</td>
                        <td className="max-w-[20rem] border-b border-line/70 px-3 py-2.5">
                          <button
                            className="flex w-full items-center gap-1.5 text-left font-medium"
                            onClick={() => setOpen((s) => toggle(s, e.id))}
                            aria-expanded={isOpen}
                          >
                            <ChevronRight className={clsx('size-3.5 shrink-0 text-faint transition-transform', isOpen && 'rotate-90')} />
                            <span className="truncate">{e.libelle || 'Sans libellé'}</span>
                            {t.ecart !== 0 && <span className="shrink-0 text-xs font-semibold text-danger-600">déséquilibrée</span>}
                          </button>
                        </td>
                        <td className="num border-b border-line/70 px-3 py-2.5 text-right">{formatMontant(t.debit)}</td>
                        <td className="num border-b border-line/70 px-3 py-2.5 text-right">{formatMontant(t.credit)}</td>
                        <td className="border-b border-line/70 px-3 py-2.5 text-right">
                          <button
                            className="btn btn-ghost h-8 px-2 text-[13px]"
                            onClick={() => ouvrir(e)}
                            title={e.statut === 'validee' || lectureSeule ? 'Voir' : 'Modifier'}
                          >
                            <Pencil className="size-3.5" /> {e.statut === 'validee' || lectureSeule ? 'Voir' : 'Modifier'}
                          </button>
                        </td>
                      </tr>
                      {isOpen &&
                        e.lignes.map((l, i) => (
                          <tr key={`${e.id}-${i}`} className="bg-paper/60 text-[13px]">
                            <td className="border-b border-line/50" colSpan={5} />
                            <td className="border-b border-line/50 px-3 py-1.5">
                              <span className="font-mono font-semibold">{l.compte}</span>{' '}
                              <span className="text-muted">{label(l.compte)}</span>
                              {l.libelle && l.libelle !== e.libelle && <span className="block text-xs text-faint">{l.libelle}</span>}
                            </td>
                            <td className="num border-b border-line/50 px-3 py-1.5 text-right">{formatMontantOuVide(l.debit)}</td>
                            <td className="num border-b border-line/50 px-3 py-1.5 text-right">{formatMontantOuVide(l.credit)}</td>
                            <td className="border-b border-line/50" />
                          </tr>
                        ))}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="font-bold">
                  <td colSpan={6} className="px-3 py-3 text-right text-[13px] text-muted">
                    Total ({list.length})
                  </td>
                  <td className="num px-3 py-3 text-right">{formatMontant(sum.debit)}</td>
                  <td className="num px-3 py-3 text-right">{formatMontant(sum.credit)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => toDelete && void supprimer(toDelete)}
        title="Supprimer ce brouillard ?"
        message={`« ${toDelete?.libelle || 'Sans libellé'} » n’a pas encore de numéro : l’écriture sera supprimée définitivement.`}
        confirmLabel="Supprimer"
        danger
      />
    </>
  );
}
