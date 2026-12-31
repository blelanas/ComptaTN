import clsx from 'clsx';
import { CheckCircle2, CircleAlert, Pencil, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Modal } from '@/components/ui';
import { formatDate } from '@/features/societes/model';
import { formatMontant } from '@/lib/money';
import { totaux, validateEcriture, type Ecriture, type EcritureErrors, type ValidationContext } from './ecritures';

/** Every reason why an entry cannot be validated, in plain words. */
export function raisons(e: EcritureErrors): string[] {
  const lignes = Object.entries(e.lignes).flatMap(([i, l]) => [l.compte, l.montant].filter(Boolean).map((m) => `Ligne ${Number(i) + 1} : ${m}`));
  return [e.journal, e.date, e.ordre, e.piece, e.libelle, ...lignes, e.global].filter((m): m is string => Boolean(m));
}

export interface SaisieEnCours {
  titre: string;
  raisons: string[];
  /** A saved draft with changes: discarding goes back to what was saved. */
  modification: boolean;
  /** The saved draft comes from an import. */
  importee: boolean;
}

/**
 * The user asks for another journal while entries of this one are not validated:
 * « Valider et changer » or « Rester sur ce journal ».
 */
export function ChangementJournal({
  journal,
  mois,
  saisie,
  brouillards,
  ctx,
  busy,
  onValider,
  onRester,
  onAbandonner,
  onSupprimer,
  onCorriger,
}: {
  journal: string;
  mois: string;
  /** What is typed in the form and not saved. */
  saisie: SaisieEnCours | null;
  brouillards: Ecriture[];
  ctx: ValidationContext;
  busy: boolean;
  onValider: () => void;
  onRester: () => void;
  onAbandonner: () => void;
  onSupprimer: (e: Ecriture) => void;
  onCorriger: (e: Ecriture) => void;
}) {
  const controles = brouillards.map((e) => ({ e, raisons: raisons(validateEcriture(e, ctx, true)) }));
  const bloquees = controles.filter((c) => c.raisons.length > 0);
  const pretes = controles.filter((c) => c.raisons.length === 0);
  const nbBloquees = bloquees.length + (saisie?.raisons.length ? 1 : 0);
  const nb = brouillards.length + (saisie ? 1 : 0);
  const importees = brouillards.filter((e) => e.importId).length + (saisie?.importee ? 1 : 0);
  const titre = (e: Ecriture) => `N° ${e.ordre} · ${formatDate(e.date)} · ${e.libelle || 'Sans libellé'}`;

  return (
    <Modal
      open
      onClose={busy ? () => {} : onRester}
      title="Valider avant de changer de journal"
      description={
        nb === 0
          ? 'Il ne reste rien à valider.'
          : `${journal}, ${mois.toLowerCase()} : ${nb} écriture${nb > 1 ? 's' : ''} non validée${nb > 1 ? 's' : ''}.`
      }
      footer={
        <>
          <button className="btn btn-secondary" disabled={busy} onClick={onRester}>
            Rester sur ce journal
          </button>
          <button className="btn btn-primary" disabled={busy || nbBloquees > 0} onClick={onValider}>
            <CheckCircle2 className="size-4" /> {busy ? 'Validation…' : nb === 0 ? 'Changer de journal' : 'Valider et changer'}
          </button>
        </>
      }
    >
      <div className="max-h-[50vh] space-y-3 overflow-y-auto text-sm">
        {nbBloquees > 0 && (
          <p className="font-semibold text-danger-600">
            {nbBloquees > 1 ? `${nbBloquees} écritures ne peuvent pas être validées. Corrigez-les ou supprimez-les.` : 'Une écriture ne peut pas être validée. Corrigez-la ou supprimez-la.'}
          </p>
        )}
        {saisie && (
          <Ligne
            titre={saisie.titre}
            raisons={saisie.raisons}
            actions={
              saisie.raisons.length > 0 && (
                <Abandon
                  label={saisie.modification ? 'Annuler mes modifications' : 'Abandonner cette saisie'}
                  question={saisie.modification ? 'Revenir au brouillard enregistré ?' : 'Cette saisie sera perdue.'}
                  disabled={busy}
                  onConfirm={onAbandonner}
                />
              )
            }
          />
        )}
        {bloquees.map(({ e, raisons: r }) => (
          <Ligne
            key={e.id}
            titre={titre(e)}
            raisons={r}
            actions={
              <>
                {!saisie && (
                  <button type="button" className="btn btn-secondary h-9 px-3 text-[13px]" disabled={busy} onClick={() => onCorriger(e)}>
                    <Pencil className="size-3.5" /> Corriger
                  </button>
                )}
                <Abandon label="Supprimer" question="Supprimer définitivement ?" disabled={busy} onConfirm={() => onSupprimer(e)} />
              </>
            }
          />
        ))}
        {pretes.length > 0 && (
          <div className="rounded-xl border border-line px-3.5 py-3">
            <p className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="size-4 shrink-0 text-success-600" />
              {pretes.length > 1 ? `${pretes.length} brouillards prêts à valider` : '1 brouillard prêt à valider'}
            </p>
            <ul className="mt-2 space-y-1 text-muted">
              {pretes.slice(0, 5).map(({ e }) => (
                <li key={e.id} className="flex gap-3">
                  <span className="truncate">{titre(e)}</span>
                  <span className="num ml-auto shrink-0">{formatMontant(totaux(e.lignes).debit)}</span>
                </li>
              ))}
              {pretes.length > 5 && <li>et {pretes.length - 5} de plus</li>}
            </ul>
          </div>
        )}
        {importees > 0 && (
          <p className="rounded-xl bg-warning-50 px-3.5 py-2.5 text-warning-600">
            {importees > 1 ? `${importees} de ces brouillards viennent` : 'Un de ces brouillards vient'} d’un import. Une fois validé{importees > 1 ? 's' : ''}, l’import ne pourra plus être annulé en entier.
          </p>
        )}
        {nb > 0 && <p className="text-muted">Une écriture validée ne se modifie plus.</p>}
      </div>
    </Modal>
  );
}

function Ligne({ titre, raisons: r, actions }: { titre: string; raisons: string[]; actions: ReactNode }) {
  const bloquee = r.length > 0;
  return (
    <div className={clsx('rounded-xl border px-3.5 py-3', bloquee ? 'border-danger-600/40' : 'border-line')}>
      <p className="flex items-start gap-2 font-semibold">
        {bloquee ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger-600" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success-600" />}
        <span className="min-w-0 [overflow-wrap:anywhere]">{titre}</span>
      </p>
      {bloquee && (
        <>
          <ul className="mt-1 list-disc pl-10 text-ink-soft">
            {r.slice(0, 4).map((m) => (
              <li key={m}>{m}</li>
            ))}
            {r.length > 4 && <li>et {r.length - 4} autres points</li>}
          </ul>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-6">{actions}</div>
        </>
      )}
    </div>
  );
}

/** Two clicks to discard: the second one says what is lost. */
function Abandon({ label, question, disabled, onConfirm }: { label: string; question: string; disabled: boolean; onConfirm: () => void }) {
  const [sur, setSur] = useState(false);
  if (!sur) {
    return (
      <button type="button" className="btn btn-ghost h-9 px-3 text-[13px] text-danger-600" disabled={disabled} onClick={() => setSur(true)}>
        <Trash2 className="size-3.5" /> {label}
      </button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-[13px] font-medium">{question}</span>
      <button type="button" className="btn btn-danger h-9 px-3 text-[13px]" disabled={disabled} onClick={onConfirm}>
        {label}
      </button>
      <button type="button" className="btn btn-ghost h-9 px-3 text-[13px]" disabled={disabled} onClick={() => setSur(false)}>
        Garder
      </button>
    </span>
  );
}
