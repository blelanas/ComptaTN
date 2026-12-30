import clsx from 'clsx';
import { Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge, ConfirmDialog, useToast } from '@/components/ui';
import { TH } from '@/features/consultation/shared';
import type { ImportRecord } from '@/features/saisie/stockage';
import { useCompta } from '@/features/saisie/store';
import { formatDate } from '@/features/societes/model';
import { useCompany } from '@/lib/company';
import { errorMessage } from '@/lib/errors';
import { formatMontant } from '@/lib/money';
import { useCurrentUser } from '@/lib/session';
import { pluriel } from './commun';
import { A_RECHARGER } from './enregistrer';

const STATUTS = { actif: null, annule: 'Annulé', remplace: 'Remplacé' } as const;

/** Files already imported, with the way to take one back as a whole. */
export function HistoriqueImports() {
  const { company, exercice } = useCompany();
  const { repo } = useCurrentUser();
  const { recharger } = useCompta();
  const toast = useToast();
  const [imports, setImports] = useState<ImportRecord[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [cible, setCible] = useState<ImportRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const charger = useCallback(async () => {
    setErreur(null);
    try {
      setImports([...(await repo.loadImports(company.id))].reverse());
    } catch (e) {
      setErreur(errorMessage(e));
    }
  }, [repo, company.id]);
  useEffect(() => void charger(), [charger]);

  const annuler = async (record: ImportRecord) => {
    setBusy(true);
    try {
      const exercices = company.exercices.filter((x) => x.debut <= record.au && x.fin >= record.du);
      const n = await repo.annulerImport(company.id, exercices, record.id);
      toast(`Import annulé : ${pluriel(n, 'écriture supprimée', 'écritures supprimées')}`);
      if (exercices.some((x) => x.annee === exercice.annee)) await recharger().catch(() => toast(`L’import est annulé, ${A_RECHARGER}`, 'danger'));
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
      await charger();
    }
  };

  if (erreur) {
    return (
      <p className="mt-6 text-sm text-danger-600">
        Historique des imports : {erreur}{' '}
        <button className="font-semibold underline underline-offset-2" onClick={() => void charger()}>
          Réessayer
        </button>
      </p>
    );
  }
  if (!imports?.length) return null;
  return (
    <section className="mt-6">
      <h2 className="mb-1 text-lg font-bold">Historique des imports</h2>
      <p className="mb-3 text-sm text-muted">Un import s’annule en entier tant qu’aucune de ses écritures n’est validée.</p>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr>
              <th className={TH}>Fichier</th>
              <th className={TH}>Importé le</th>
              <th className={TH}>Période</th>
              <th className={clsx(TH, 'text-right')}>Pièces</th>
              <th className={clsx(TH, 'text-right')}>Total débit</th>
              <th className={clsx(TH, 'w-32')}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {imports.map((i) => (
              <tr key={i.id} className={clsx(i.statut !== 'actif' && 'text-muted')}>
                <td className="border-b border-line/60 px-3 py-2">
                  <span className="block max-w-64 truncate font-semibold" title={i.fichier}>
                    {i.fichier}
                  </span>
                  <span className="text-xs text-muted">{i.type === 'balance' ? `Balance d’ouverture ${i.exercices[0]}` : 'Journaux'}</span>
                </td>
                <td className="border-b border-line/60 px-3 py-2">
                  {new Date(i.le).toLocaleDateString('fr-FR')}
                  <span className="block text-xs text-muted">{i.par}</span>
                </td>
                <td className="whitespace-nowrap border-b border-line/60 px-3 py-2">
                  {formatDate(i.du)}
                  {i.au !== i.du && ` au ${formatDate(i.au)}`}
                </td>
                <td className="num border-b border-line/60 px-3 py-2 text-right">{i.nombre}</td>
                <td className="num whitespace-nowrap border-b border-line/60 px-3 py-2 text-right">{formatMontant(i.debit)}</td>
                <td className="border-b border-line/60 px-3 py-2 text-right">
                  {STATUTS[i.statut] ? (
                    <Badge>{STATUTS[i.statut]}</Badge>
                  ) : (
                    <button className="btn btn-secondary" disabled={busy} onClick={() => setCible(i)} aria-label={`Annuler l’import ${i.fichier}`}>
                      <Undo2 className="size-4" /> Annuler
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmDialog
        open={cible !== null}
        onClose={() => setCible(null)}
        onConfirm={() => cible && void annuler(cible)}
        title="Annuler cet import ?"
        message={
          cible && (
            <>
              {pluriel(cible.nombre, 'pièce')} de « {cible.fichier} » {cible.nombre > 1 ? 'seront supprimées' : 'sera supprimée'}, même modifiée{cible.nombre > 1 ? 's' : ''} depuis. Les comptes et les fiches créés pendant
              l’import restent.
            </>
          )
        }
        confirmLabel="Annuler l’import"
        cancelLabel="Garder l’import"
        danger
      />
    </section>
  );
}
