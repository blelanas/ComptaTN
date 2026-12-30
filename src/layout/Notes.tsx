import { useCallback, useEffect, useRef, useState } from 'react';
import { Drawer, useToast } from '@/components/ui';
import { formatDate } from '@/features/societes/model';
import { useCompany } from '@/lib/company';
import { errorMessage } from '@/lib/errors';
import type { Note } from '@/lib/repository';
import { useCurrentUser } from '@/lib/session';

/** « /app/comptabilite/balance » → « comptabilite-balance » (one note per page). */
export const cleNote = (path: string) => path.replace(/\/+$/, '').replace(/^\/app\/?/, '').replace(/\//g, '-') || 'accueil';

/** Notes of the current company, by page. */
export function useNotes() {
  const { company, dataVersion, repo } = useCompany();
  const [state, setState] = useState<{ id: string; notes: Record<string, Note>; error: string | null } | null>(null);

  const demande = useRef(0);

  const charger = useCallback(async () => {
    // Only the latest request counts: a slow old answer is ignored.
    const n = ++demande.current;
    try {
      const notes = await repo.loadNotes(company.id);
      if (n === demande.current) setState({ id: company.id, notes, error: null });
    } catch (e) {
      if (n === demande.current) setState({ id: company.id, notes: {}, error: errorMessage(e) });
    }
  }, [repo, company.id]);

  useEffect(() => {
    void charger();
  }, [charger, dataVersion]);

  // Notes of the previous company are never shown while the new ones load.
  const current = state?.id === company.id ? state : null;

  const enregistrer = useCallback(
    async (key: string, note: Note | null) => {
      await repo.saveNote(company.id, key, note);
      setState((s) => {
        if (!s || s.id !== company.id) return s;
        const notes = { ...s.notes };
        if (note) notes[key] = note;
        else delete notes[key];
        return { ...s, notes };
      });
    },
    [repo, company.id],
  );

  return { societe: company.id, notes: current?.notes ?? {}, pret: current !== null, erreur: current?.error ?? null, charger, enregistrer };
}

export function NotesDrawer({
  open,
  onClose,
  page,
  cle,
  notes,
}: {
  open: boolean;
  onClose: () => void;
  page: string;
  cle: string;
  notes: ReturnType<typeof useNotes>;
}) {
  const { user } = useCurrentUser();
  const { lectureSeule } = useCompany();
  const toast = useToast();
  const [texte, setTexte] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const note = notes.notes[cle];
  const valeur = texte ?? note?.texte ?? '';
  const modifiee = texte !== null && texte.trim() !== (note?.texte ?? '');

  // A text started for one company or page never follows to another.
  useEffect(() => setTexte(null), [open, cle, notes.societe]);

  const save = async () => {
    if (!modifiee) return onClose();
    setBusy(true);
    try {
      const propre = valeur.trim();
      await notes.enregistrer(cle, propre ? { texte: propre, par: user.nom, le: new Date().toISOString() } : null);
      toast(propre ? 'Note enregistrée' : 'Note supprimée');
      onClose();
    } catch (e) {
      // The drawer stays open: the text is not lost.
      toast(errorMessage(e), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Notes"
      description={`Page « ${page} ». Toute l’équipe de la société voit cette note.`}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            {modifiee ? 'Ne pas enregistrer' : 'Fermer'}
          </button>
          {!lectureSeule && (
            <button className="btn btn-primary" disabled={!modifiee || busy || Boolean(notes.erreur)} onClick={() => void save()}>
              {busy ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          )}
        </>
      }
    >
      {notes.erreur ? (
        <div className="space-y-3 text-sm">
          <p className="text-danger-600">Impossible de charger les notes : {notes.erreur}</p>
          <button className="btn btn-secondary" onClick={() => void notes.charger()}>
            Réessayer
          </button>
        </div>
      ) : (
        <>
          <label className="label" htmlFor="note-texte">
            {lectureSeule ? 'Note de l’équipe' : 'Votre note'}
          </label>
          <textarea
            id="note-texte"
            autoFocus
            className="input h-64 resize-y py-2.5 leading-relaxed"
            maxLength={5000}
            disabled={!notes.pret || lectureSeule}
            placeholder={lectureSeule ? 'Aucune note sur cette page.' : 'Exemple : facture d’électricité de novembre à demander au client.'}
            value={valeur}
            onChange={(e) => setTexte(e.target.value)}
          />
          {note && (
            <p className="mt-2 text-[13px] text-muted">
              Écrite par {note.par} le {formatDate(note.le.slice(0, 10))}.{!lectureSeule && ' Effacez le texte puis enregistrez pour la supprimer.'}
            </p>
          )}
        </>
      )}
    </Drawer>
  );
}
