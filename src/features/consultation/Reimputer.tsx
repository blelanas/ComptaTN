import clsx from 'clsx';
import { ArrowLeft, ArrowRight, ArrowRightLeft, Lock, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Modal, useToast } from '@/components/ui';
import { normalize } from '@/features/plan-comptable/accounts';
import { usePlanComptable } from '@/features/plan-comptable/store';
import { newEcritureId, totaux } from '@/features/saisie/ecritures';
import { AccountPicker, Field, useAccountLabel } from '@/features/saisie/shared';
import { cleLigne, libelleCorrection, lignesCorrigees, lignesDeCorrection, type LigneAReimputer } from '@/features/saisie/stockage';
import { useCompta } from '@/features/saisie/store';
import { formatDate, todayIso } from '@/features/societes/model';
import { useCompany } from '@/lib/company';
import { errorMessage } from '@/lib/errors';
import { formatMontant, formatMontantOuVide, type Millimes } from '@/lib/money';

interface LigneCompte extends LigneAReimputer {
  cle: string;
  date: string;
  journal: string;
  ordre: number;
  piece: string;
  libelle: string;
  brouillard: boolean;
  /** Text of its correcting lines. */
  motif: string;
  /** Why it cannot be chosen. */
  bloquee?: string;
}

/** An OD entry holds 200 lines, two per corrected line. */
const VALIDEES_MAX = 100;

const cote = (solde: Millimes) => (solde === 0 ? 'soldé' : `${formatMontant(Math.abs(solde))} ${solde > 0 ? 'débit' : 'crédit'}`);

/**
 * Moves lines of an account to another one. Drafts change directly; validated entries
 * stay locked and one correcting OD entry is created. Nothing is saved before the last click.
 */
export function Reimputer({ compte: initial, onClose }: { compte: string; onClose: () => void }) {
  const { ecritures, soldes, journaux, reimputer, recharger } = useCompta();
  const { accounts } = usePlanComptable();
  const { exercice } = useCompany();
  const label = useAccountLabel();
  const toast = useToast();

  const [compte, setCompte] = useState(initial);
  const [vers, setVers] = useState('');
  const [query, setQuery] = useState('');
  const [choisies, setChoisies] = useState<Set<string>>(new Set());
  const [apercu, setApercu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const journauxOd = journaux.filter((j) => j.type === 'od' && j.actif);
  const [journalOd, setJournalOd] = useState(journauxOd[0]?.code ?? '');
  const [dateOd, setDateOd] = useState(() => {
    const t = todayIso();
    return t >= exercice.debut && t <= exercice.fin ? t : exercice.fin;
  });
  const [libelleOd, setLibelleOd] = useState('');
  const [valider, setValider] = useState(false);
  /** Kept between two tries: the same correcting entry is never created twice. */
  const [odId] = useState(newEcritureId);

  const lignes = useMemo<LigneCompte[]>(() => {
    if (!compte) return [];
    const corrigees = lignesCorrigees(ecritures);
    return ecritures.flatMap((e) =>
      e.lignes.flatMap((l, index) => {
        if (l.compte !== compte) return [];
        const cle = cleLigne(e.id, index);
        const brouillard = e.statut === 'brouillard';
        const bloquee = corrigees.has(cle) ? 'Déjà corrigée' : brouillard && e.corrige?.length ? 'Correction en brouillard' : undefined;
        return [
          {
            cle,
            ecritureId: e.id,
            index,
            compte,
            debit: l.debit,
            credit: l.credit,
            date: e.date,
            journal: e.journal,
            ordre: e.ordre,
            piece: e.piece,
            libelle: l.libelle || e.libelle,
            brouillard,
            motif: libelleCorrection(e),
            bloquee,
          },
        ];
      }),
    );
  }, [ecritures, compte]);

  const q = normalize(query.trim());
  const sansEspaces = (s: string) => s.replace(/\s/g, '');
  const visibles = q
    ? lignes.filter(
        (l) =>
          normalize(`${l.libelle} ${l.piece} ${l.journal} ${l.ordre} ${formatDate(l.date)} ${(l.debit || l.credit) / 1000}`).includes(q) ||
          sansEspaces(formatMontant(l.debit || l.credit)).includes(sansEspaces(q)),
      )
    : lignes;
  const libres = visibles.filter((l) => !l.bloquee);
  const selection = lignes.filter((l) => choisies.has(l.cle) && !l.bloquee);
  const validees = selection.filter((l) => !l.brouillard);
  const brouillards = selection.length - validees.length;
  const deplace = totaux(selection);
  const net = deplace.debit - deplace.credit;
  const solde = (c: string) => {
    const s = soldes.get(c);
    return s ? s.debit - s.credit : 0;
  };

  const compteVers = accounts.find((a) => a.numero === vers);
  const versInvalide = vers !== '' && (vers === compte || !compteVers || vers.length !== 8 || !compteVers.actif);
  const cloture = exercice.statut === 'cloture';
  const dateInvalide = dateOd < exercice.debut || dateOd > exercice.fin;
  const trop = validees.length > VALIDEES_MAX;
  const libelle = libelleOd.trim() || `Réimputation du ${compte} au ${vers}`;
  const pret = selection.length > 0 && vers !== '' && !versInvalide && !trop;
  const odPrete = validees.length === 0 || (journalOd !== '' && !dateInvalide);
  const correction = lignesDeCorrection(validees, vers, libelle);

  const choisirCompte = (c: string) => {
    setCompte(c);
    setChoisies(new Set());
  };
  const basculer = (cle: string) =>
    setChoisies((s) => {
      const next = new Set(s);
      if (!next.delete(cle)) next.add(cle);
      return next;
    });

  const confirmer = async () => {
    setBusy(true);
    setErreur(null);
    try {
      const r = await reimputer({
        lignes: selection.map(({ ecritureId, index, compte: c, debit, credit }) => ({ ecritureId, index, compte: c, debit, credit })),
        vers,
        od: { id: odId, journal: journalOd, date: dateOd, libelle, valider },
      });
      const n = selection.length;
      toast(
        `${n} ligne${n > 1 ? 's' : ''} réimputée${n > 1 ? 's' : ''} au ${vers}` +
          (r.od ? ` · ${r.od.journal} n° ${r.od.ordre} ${r.od.statut === 'validee' ? 'validée' : 'en brouillard'}` : ''),
      );
      onClose();
    } catch (e) {
      setErreur(errorMessage(e));
      // Someone may have changed a line: show what is really there now.
      await recharger().catch(() => {});
      setApercu(false);
      setBusy(false);
    }
  };

  const th = 'sticky top-0 border-b border-line bg-brand-100 px-3 py-2 text-left text-[13px] font-semibold text-brand-800';
  const td = 'border-b border-line/60 px-3 py-2';

  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      size="xl"
      title="Réimputer"
      description={
        apercu
          ? 'Vérifiez avant de confirmer. Rien n’est encore enregistré.'
          : compte
            ? `${compte} ${label(compte)} : cochez les lignes à déplacer, puis choisissez le bon compte.`
            : 'Déplacez des lignes d’un compte vers un autre.'
      }
      footer={
        cloture ? undefined : apercu ? (
          <>
            <button className="btn btn-secondary mr-auto" disabled={busy} onClick={() => setApercu(false)}>
              <ArrowLeft className="size-4" /> Retour
            </button>
            <button className="btn btn-primary" disabled={busy || !pret || !odPrete} onClick={() => void confirmer()}>
              <ArrowRightLeft className="size-4" /> {busy ? 'Enregistrement…' : `Réimputer ${selection.length} ligne${selection.length > 1 ? 's' : ''}`}
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-secondary" onClick={onClose}>
              Annuler
            </button>
            <button
              className="btn btn-primary"
              disabled={!pret}
              onClick={() => {
                setErreur(null);
                setApercu(true);
              }}
            >
              Voir l’aperçu <ArrowRight className="size-4" />
            </button>
          </>
        )
      }
    >
      {erreur && (
        <p role="alert" className="mb-4 rounded-xl bg-danger-50 px-3.5 py-2.5 text-sm text-danger-600">
          {erreur}
        </p>
      )}
      {cloture ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Lock className="size-4" /> L’exercice {exercice.annee} est clôturé : ses écritures ne changent plus.
        </p>
      ) : !apercu ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Compte à corriger">
              <AccountPicker value={compte} onChange={choisirCompte} placeholder="Numéro ou nom" ariaLabel="Compte à corriger" />
              <span className="mt-1 block truncate text-xs text-muted">{compte ? label(compte) || 'Compte inconnu' : ' '}</span>
            </Field>
            <Field
              label="Nouveau compte"
              error={versInvalide ? (vers === compte ? 'Choisissez un autre compte.' : 'Choisissez un compte ouvert à 8 chiffres.') : undefined}
            >
              <AccountPicker value={vers} onChange={setVers} invalid={versInvalide} placeholder="Numéro ou nom" ariaLabel="Nouveau compte" />
              {!versInvalide && <span className="mt-1 block truncate text-xs text-muted">{vers ? label(vers) : ' '}</span>}
            </Field>
          </div>

          {compte && lignes.length === 0 && <p className="rounded-xl bg-paper px-4 py-6 text-center text-sm text-muted">Aucune ligne sur ce compte dans l’exercice {exercice.annee}.</p>}
          {lignes.length > 0 && (
            <>
              <label className="relative block sm:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
                <input className="input pl-9" placeholder="Libellé, référence, montant…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Rechercher une ligne" />
              </label>
              <div className="max-h-[42vh] overflow-auto rounded-xl border border-line">
                <table className="w-full min-w-[680px] text-sm">
                  <thead>
                    <tr>
                      <th className={clsx(th, 'w-10')}>
                        <input
                          type="checkbox"
                          className="size-4 accent-[var(--color-brand-600)]"
                          aria-label="Choisir toutes les lignes"
                          disabled={libres.length === 0}
                          checked={libres.length > 0 && libres.every((l) => choisies.has(l.cle))}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setChoisies((s) => {
                              const next = new Set(s);
                              for (const l of libres) if (on) next.add(l.cle);
                              else next.delete(l.cle);
                              return next;
                            });
                          }}
                        />
                      </th>
                      <th className={th}>Date</th>
                      <th className={th}>Pièce</th>
                      <th className={th}>Libellé</th>
                      <th className={clsx(th, 'text-right')}>Débit</th>
                      <th className={clsx(th, 'text-right')}>Crédit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.map((l) => (
                      <tr
                        key={l.cle}
                        className={clsx(l.bloquee ? 'text-muted' : 'cursor-pointer hover:bg-brand-50/50', choisies.has(l.cle) && !l.bloquee && 'bg-brand-50')}
                        onClick={(e) => !l.bloquee && !(e.target as HTMLElement).closest('input') && basculer(l.cle)}
                      >
                        <td className={td}>
                          <input
                            type="checkbox"
                            className="size-4 accent-[var(--color-brand-600)]"
                            aria-label={`Choisir ${l.libelle}, ${formatMontant(l.debit || l.credit)}`}
                            disabled={Boolean(l.bloquee)}
                            checked={choisies.has(l.cle) && !l.bloquee}
                            onChange={() => basculer(l.cle)}
                          />
                        </td>
                        <td className={clsx(td, 'num whitespace-nowrap')}>{formatDate(l.date)}</td>
                        <td className={clsx(td, 'whitespace-nowrap')}>
                          {l.journal} n° {l.ordre}
                        </td>
                        <td className={clsx(td, 'max-w-[18rem]')}>
                          <span className="block truncate">{l.libelle}</span>
                          {l.bloquee ? <Badge>{l.bloquee}</Badge> : l.brouillard ? <Badge tone="warning">Brouillard</Badge> : null}
                        </td>
                        <td className={clsx(td, 'num whitespace-nowrap text-right')}>{formatMontantOuVide(l.debit)}</td>
                        <td className={clsx(td, 'num whitespace-nowrap text-right')}>{formatMontantOuVide(l.credit)}</td>
                      </tr>
                    ))}
                    {visibles.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-3 py-6 text-center text-muted">
                          Aucune ligne ne correspond.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className={clsx('text-sm', trop ? 'font-medium text-danger-600' : 'text-muted')} role="status">
                {trop
                  ? `${VALIDEES_MAX} lignes validées au maximum à la fois : décochez-en ${validees.length - VALIDEES_MAX}.`
                  : selection.length === 0
                    ? 'Aucune ligne cochée.'
                    : `${selection.length} ligne${selection.length > 1 ? 's' : ''} cochée${selection.length > 1 ? 's' : ''} · ${cote(net)}`}
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-5 text-sm">
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[520px]">
              <thead>
                <tr>
                  <th className={th}>Compte</th>
                  <th className={clsx(th, 'text-right')}>Solde avant</th>
                  <th className={clsx(th, 'text-right')}>Solde après</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { c: compte, apres: solde(compte) - net },
                  { c: vers, apres: solde(vers) + net },
                ].map(({ c, apres }) => (
                  <tr key={c}>
                    <td className={td}>
                      <span className="font-mono font-semibold">{c}</span> {label(c)}
                    </td>
                    <td className={clsx(td, 'num whitespace-nowrap text-right')}>{cote(solde(c))}</td>
                    <td className={clsx(td, 'num whitespace-nowrap text-right font-bold')}>{cote(apres)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {brouillards > 0 && (
            <p>
              <strong>
                {brouillards} ligne{brouillards > 1 ? 's' : ''} en brouillard :
              </strong>{' '}
              le compte est changé directement.
            </p>
          )}
          {validees.length > 0 && (
            <section className="space-y-3">
              <p>
                <strong>
                  {validees.length} ligne{validees.length > 1 ? 's' : ''} validée{validees.length > 1 ? 's' : ''} :
                </strong>{' '}
                {validees.length > 1 ? 'elles restent verrouillées' : 'elle reste verrouillée'}. Cette écriture de correction est créée :
              </p>
              {journauxOd.length === 0 ? (
                <p className="rounded-xl bg-danger-50 px-3.5 py-2.5 text-danger-600">
                  Aucun journal d’opérations diverses n’est ouvert.{' '}
                  <Link to="/app/comptabilite/journaux" className="font-semibold underline">
                    Ouvrir les journaux
                  </Link>
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-[9rem_11rem_1fr]">
                  <Field label="Journal">
                    <select className="input cursor-pointer" value={journalOd} onChange={(e) => setJournalOd(e.target.value)}>
                      {journauxOd.map((j) => (
                        <option key={j.code} value={j.code}>
                          {j.code}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Date" error={dateInvalide ? 'Dans l’exercice.' : undefined}>
                    <input type="date" className="input" min={exercice.debut} max={exercice.fin} value={dateOd} onChange={(e) => setDateOd(e.target.value)} />
                  </Field>
                  <Field label="Libellé">
                    <input className="input" maxLength={120} value={libelleOd} placeholder={libelle} onChange={(e) => setLibelleOd(e.target.value)} />
                  </Field>
                </div>
              )}
              <div className="max-h-56 overflow-auto rounded-xl border border-line">
                <table className="w-full min-w-[600px]">
                  <thead>
                    <tr>
                      <th className={th}>Compte</th>
                      <th className={th}>Libellé</th>
                      <th className={clsx(th, 'text-right')}>Débit</th>
                      <th className={clsx(th, 'text-right')}>Crédit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {correction.map((l, i) => (
                      <tr key={i}>
                        <td className={clsx(td, 'font-mono font-semibold')}>{l.compte}</td>
                        <td className={td}>{l.libelle}</td>
                        <td className={clsx(td, 'num whitespace-nowrap text-right')}>{formatMontantOuVide(l.debit)}</td>
                        <td className={clsx(td, 'num whitespace-nowrap text-right')}>{formatMontantOuVide(l.credit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <label className="flex cursor-pointer items-start gap-2.5">
                <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-brand-600)]" checked={valider} onChange={(e) => setValider(e.target.checked)} />
                <span>
                  Valider cette écriture tout de suite
                  <span className="block text-xs text-muted">Sinon elle reste en brouillard et vous pouvez la vérifier. Une écriture validée ne se modifie plus.</span>
                </span>
              </label>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
