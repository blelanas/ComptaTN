/** Parts shared by the two import pages: steps, file, columns. */
import clsx from 'clsx';
import { Check, CheckCircle2, FileSpreadsheet, Info, TriangleAlert, Upload } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { errorMessage } from '@/lib/errors';
import { lireTableur, type CelluleLue, type FeuilleLue } from '@/lib/tableur';
import { exemples, nombreColonnes, nomColonne, type Champ, type Colonnes } from './colonnes';

export interface Fichier {
  nom: string;
  feuilles: FeuilleLue[];
}

const ETAPES = ['Fichier', 'Colonnes', 'Vérification', 'Terminé'];

export function Etapes({ courante }: { courante: number }) {
  return (
    <ol className="mb-5 flex flex-wrap gap-x-2 gap-y-2" aria-label="Étapes de l’import">
      {ETAPES.map((nom, i) => (
        <li key={nom} className="flex items-center gap-2" aria-current={i === courante ? 'step' : undefined}>
          <span
            className={clsx(
              'grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-bold',
              i < courante ? 'bg-success-50 text-success-600' : i === courante ? 'bg-brand-600 text-white dark:bg-brand-900' : 'bg-ink/5 text-muted',
            )}
          >
            {i < courante ? <Check className="size-4" aria-label="Fait" /> : i + 1}
          </span>
          <span className={clsx('text-sm', i === courante ? 'font-bold' : 'text-muted')}>{nom}</span>
          {i < ETAPES.length - 1 && <span aria-hidden className="mx-1 hidden h-px w-8 bg-line-strong sm:block" />}
        </li>
      ))}
    </ol>
  );
}

const TONS = {
  info: ['bg-brand-50 text-brand-800', Info],
  succes: ['bg-success-50 text-success-600', CheckCircle2],
  attention: ['bg-warning-50 text-warning-600', TriangleAlert],
  erreur: ['bg-danger-50 text-danger-600', TriangleAlert],
} as const;

export function Message({ ton, children, action }: { ton: keyof typeof TONS; children: ReactNode; action?: ReactNode }) {
  const [classes, Icone] = TONS[ton];
  return (
    <div role={ton === 'erreur' ? 'alert' : undefined} className={clsx('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-4 py-3 text-sm', classes)}>
      <span className="flex min-w-0 flex-1 basis-64 items-start gap-2">
        <Icone className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0">{children}</span>
      </span>
      {action}
    </div>
  );
}

/** Drop zone + file button. The file is read in the browser, nothing is sent. */
export function ChoisirFichier({ onFichier }: { onFichier: (f: Fichier) => void }) {
  const [survol, setSurvol] = useState(false);
  const [lecture, setLecture] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  const lire = async (file: File | undefined) => {
    if (!file || lecture) return;
    setErreur(null);
    setLecture(true);
    try {
      onFichier({ nom: file.name, feuilles: await lireTableur(file.name, new Uint8Array(await file.arrayBuffer())) });
    } catch (e) {
      setErreur(errorMessage(e));
    } finally {
      setLecture(false);
    }
  };

  return (
    <div className="space-y-3">
      <div
        className={clsx(
          'flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-colors',
          survol ? 'border-brand-500 bg-brand-50' : 'border-line-strong bg-paper/60',
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setSurvol(true);
        }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => {
          e.preventDefault();
          setSurvol(false);
          void lire(e.dataTransfer.files[0]);
        }}
      >
        <FileSpreadsheet className="size-9 text-brand-600" aria-hidden />
        <p className="font-semibold">Déposez votre fichier ici</p>
        <button type="button" className="btn btn-primary btn-lg" disabled={lecture} onClick={() => ref.current?.click()}>
          <Upload className="size-4" /> {lecture ? 'Lecture du fichier…' : 'Choisir un fichier'}
        </button>
        <p className="text-sm text-muted">Excel (.xlsx) ou CSV. Rien n’est enregistré avant votre validation.</p>
        <input
          ref={ref}
          type="file"
          accept=".xlsx,.csv,.txt,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain"
          className="hidden"
          aria-label="Fichier à importer"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            void lire(f);
          }}
        />
      </div>
      {erreur && <Message ton="erreur">{erreur}</Message>}
    </div>
  );
}

/** Which sheet, which header row, and which column holds what. */
export function ChoisirColonnes<K extends string>({
  fichier,
  feuille,
  onFeuille,
  lignes,
  entete,
  onEntete,
  champs,
  colonnes,
  onColonnes,
  manquantes,
}: {
  fichier: Fichier;
  feuille: number;
  onFeuille: (i: number) => void;
  lignes: CelluleLue[][];
  entete: number;
  onEntete: (ligne: number) => void;
  champs: Champ<K>[];
  colonnes: Colonnes<K>;
  onColonnes: (c: Colonnes<K>) => void;
  manquantes: string[];
}) {
  const largeur = nombreColonnes(lignes);
  const choisir = (id: K, valeur: string) => {
    const next = { ...colonnes };
    // A column serves one field only.
    for (const k of Object.keys(next) as K[]) if (String(next[k]) === valeur) delete next[k];
    if (valeur === '') delete next[id];
    else next[id] = Number(valeur) as Colonnes<K>[K];
    onColonnes(next);
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-4">
        {fichier.feuilles.length > 1 && (
          <label className="block">
            <span className="label">Feuille</span>
            <select className="input w-60" value={feuille} onChange={(e) => onFeuille(Number(e.target.value))}>
              {fichier.feuilles.map((f, i) => (
                <option key={i} value={i}>
                  {f.nom}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span className="label">Ligne des titres</span>
          <select className="input w-60" value={entete} onChange={(e) => onEntete(Number(e.target.value))}>
            <option value={-1}>Aucune</option>
            {lignes.slice(0, 30).map((l, i) =>
              l.length === 0 ? null : (
                <option key={i} value={i}>
                  Ligne {i + 1} : {l.filter((c) => c !== '').slice(0, 3).join(', ').slice(0, 40)}
                </option>
              ),
            )}
          </select>
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-[13px] font-semibold text-muted">
              <th className="border-b border-line py-2 pr-3">Dans Raqib</th>
              <th className="border-b border-line px-3 py-2">Colonne de votre fichier</th>
              <th className="border-b border-line py-2 pl-3">Exemples</th>
            </tr>
          </thead>
          <tbody>
            {champs.map((c) => {
              const col = colonnes[c.id] as number | undefined;
              return (
                <tr key={c.id}>
                  <td className="border-b border-line/60 py-2 pr-3 font-semibold">
                    {c.label}
                    {c.requis && <span className="text-danger-600"> *</span>}
                  </td>
                  <td className="border-b border-line/60 px-3 py-2">
                    <select
                      aria-label={`Colonne : ${c.label}`}
                      className={clsx('input w-60', col === undefined && 'text-muted')}
                      value={col ?? ''}
                      onChange={(e) => choisir(c.id, e.target.value)}
                    >
                      <option value="">Pas dans le fichier</option>
                      {Array.from({ length: largeur }, (_, i) => (
                        <option key={i} value={i}>
                          {nomColonne(lignes, entete, i)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="max-w-72 truncate border-b border-line/60 py-2 pl-3 text-muted">{col === undefined ? '' : exemples(lignes, entete, col).join('  ·  ')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {manquantes.length > 0 && <Message ton="attention">Il manque encore : {manquantes.join(', ')}.</Message>}
    </div>
  );
}

export function Pied({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">{children}</div>;
}

export function Chiffre({ label, children, ton }: { label: string; children: ReactNode; ton?: 'succes' | 'erreur' }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <p className="text-[13px] text-muted">{label}</p>
      <p className={clsx('num mt-0.5 text-lg font-bold', ton === 'succes' && 'text-success-600', ton === 'erreur' && 'text-danger-600')}>{children}</p>
    </div>
  );
}

export const pluriel = (n: number, mot: string, mots = `${mot}s`) => `${n.toLocaleString('fr-FR')} ${n > 1 ? mots : mot}`;
