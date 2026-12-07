import { TriangleAlert } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Spinner } from '@/components/FullPageLoader';
import { Modal } from '@/components/ui';
import { errorMessage } from '@/lib/errors';

/** Same text, ignoring case, accents and extra spaces. */
export function sameName(a: string, b: string): boolean {
  const n = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return n(a) !== '' && n(a) === n(b);
}

/**
 * Confirmation for actions that cannot be undone: the user types the
 * company name. The dialog stays open (with the error) if the action fails.
 */
export function DangerConfirm({
  open,
  onClose,
  title,
  message,
  name,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  message: ReactNode;
  /** Text to type, usually the raison sociale. */
  name: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = sameName(typed, name);

  const close = () => {
    if (busy) return;
    setTyped('');
    setError(null);
    onClose();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      setTyped('');
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={close} title={title} size="sm">
      <form onSubmit={submit} className="grid gap-4">
        <div className="flex gap-3 rounded-xl bg-danger-50 p-3 text-sm text-danger-600">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <div>{message}</div>
        </div>
        <label className="grid gap-1.5 text-sm">
          <span>
            Pour confirmer, saisissez <strong className="select-all">{name}</strong>
          </span>
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" />
        </label>
        {error && <p className="text-sm font-medium text-danger-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>
            Annuler
          </button>
          <button type="submit" className="btn btn-danger" disabled={!ok || busy}>
            {busy && <Spinner />} {confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
