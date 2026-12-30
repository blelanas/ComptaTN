import clsx from 'clsx';
import { ChartPie, CheckCircle2, ChevronRight, CircleAlert, FileDown, FileSpreadsheet, Scale, TrendingUp, TriangleAlert } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router-dom';
import { PageHeader, useToast } from '@/components/ui';
import { exercicePrecedent } from '@/features/consultation/calculs';
import { periodeLabel, PrintTitle, TH, useJournauxAN, useLibelles, usePeriode } from '@/features/consultation/shared';
import { moisDeExercice, type Ecriture } from '@/features/saisie/ecritures';
import { ComptaGate } from '@/features/saisie/shared';
import type { BalancePrecedente } from '@/features/saisie/stockage';
import { useCompta } from '@/features/saisie/store';
import { formatDate, todayIso } from '@/features/societes/model';
import { usePageActions } from '@/layout/actions';
import { useCompany } from '@/lib/company';
import { download } from '@/lib/csv';
import { errorMessage } from '@/lib/errors';
import { formatMontant, type Millimes } from '@/lib/money';
import { pdfPeutEcrire } from '@/lib/pdf';
import { useCurrentUser } from '@/lib/session';
import {
  ACTIFS,
  calculerEtats,
  controles,
  detailLigne,
  etatsDepuisSoldes,
  lignesUtiles,
  PASSIFS,
  RESULTAT,
  totalActifs,
  totalPassifs,
  type Controle,
  type Etats,
  type LigneEtat,
  type TypeEtat,
} from './calculs';
import { etatsToPdf, etatsToXlsx, type ColonneEtat, type Dossier } from './exports';

export default function EtatsPage() {
  return (
    <ComptaGate title="États financiers">
      <EtatsView />
    </ComptaGate>
  );
}

const ONGLETS: { id: TypeEtat; label: string; icon: typeof Scale }[] = [
  { id: 'bilan', label: 'Bilan', icon: Scale },
  { id: 'resultat', label: 'État de résultat', icon: TrendingUp },
];

type Precedent = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; ecritures: Ecriture[]; cloture: BalancePrecedente | null };

/** Imported closing balance and entries of the exercice before this one, for the comparison column. */
function usePrecedent() {
  const { company, exercice, dataVersion } = useCompany();
  const { repo } = useCurrentUser();
  const precedent = exercicePrecedent(exercice, company.exercices);
  const mois = precedent ? moisDeExercice(precedent).join(',') : '';
  const [essai, setEssai] = useState(0);
  const cle = `${company.id}|${exercice.debut}|${mois}|${dataVersion}|${essai}`;
  const [charge, setCharge] = useState<{ cle: string; valeur: Precedent } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([mois ? repo.loadEcritures(company.id, mois.split(',')) : [], repo.loadBalancePrecedente(company.id, exercice.debut)])
      .then(([ecritures, cloture]) => !cancelled && setCharge({ cle, valeur: { status: 'ready', ecritures, cloture } }))
      .catch((e) => !cancelled && setCharge({ cle, valeur: { status: 'error', message: errorMessage(e) } }));
    return () => {
      cancelled = true;
    };
  }, [repo, company.id, exercice.debut, mois, cle]);

  // Never show the entries of another company or exercice while the right ones load.
  const etat: Precedent = charge?.cle === cle ? charge.valeur : { status: 'loading' };
  return { precedent, etat, reessayer: () => setEssai((n) => n + 1) };
}

/** A balance taken after the result was carried has no charge nor income to compare with. */
const avecResultat = (e: Etats) => [...e.soldes].some(([c, s]) => s !== 0 && (c[0] === '6' || c[0] === '7'));

function EtatsView() {
  const { ecritures } = useCompta();
  const { company } = useCompany();
  const { periode, params, set, exercice } = usePeriode();
  const journauxAN = useJournauxAN();
  const libelle = useLibelles();
  const toast = useToast();
  const { precedent, etat: chargement, reessayer } = usePrecedent();

  const type: TypeEtat = params.get('etat') === 'resultat' ? 'resultat' : 'bilan';
  const toutDetailler = params.get('detail') === '1';
  const [ouvertes, setOuvertes] = useState<Set<string>>(new Set());
  const [toutImprimer, setToutImprimer] = useState(false);

  const { au, brouillards } = periode;
  const etats = useMemo(() => calculerEtats(ecritures, { au, brouillards }), [ecritures, au, brouillards]);

  // Exercices may share a month: only the entries of the previous one.
  const ecrituresPrecedentes = useMemo(
    () => (chargement.status === 'ready' && precedent ? chargement.ecritures.filter((e) => e.date >= precedent.debut && e.date <= precedent.fin) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chargement.status === 'ready' && chargement.ecritures, precedent],
  );
  const cloture = chargement.status === 'ready' ? chargement.cloture : null;
  /** The imported closing balance, else the entries of last year, else the opening balance (bilan only). */
  const comparaison = useMemo(() => {
    if (cloture) {
      const colonne: ColonneEtat = { date: cloture.au, etats: etatsDepuisSoldes(new Map(cloture.lignes.map((l) => [l.compte, l.debit - l.credit]))) };
      return { bilan: colonne, resultat: avecResultat(colonne.etats) ? colonne : null, ouverture: false };
    }
    if (precedent && ecrituresPrecedentes?.some((e) => brouillards || e.statut === 'validee')) {
      const colonne: ColonneEtat = { date: precedent.fin, etats: calculerEtats(ecrituresPrecedentes, { au: precedent.fin, brouillards }) };
      return { bilan: colonne, resultat: colonne, ouverture: false };
    }
    const ouverture = ecritures.filter((e) => journauxAN.has(e.journal));
    const colonne: ColonneEtat = { date: exercice.debut, etats: calculerEtats(ouverture, { au: exercice.fin, brouillards }) };
    return colonne.etats.soldes.size > 0 ? { bilan: colonne, resultat: null, ouverture: true } : null;
  }, [cloture, precedent, ecrituresPrecedentes, ecritures, journauxAN, brouillards, exercice.debut, exercice.fin]);

  const courant: ColonneEtat = { date: au, etats };
  const colonnesBilan = comparaison ? [courant, comparaison.bilan] : [courant];
  const colonnesResultat = comparaison?.resultat ? [courant, comparaison.resultat] : [courant];

  const points = useMemo(
    () => controles(etats, ecritures, { au, brouillards }, Boolean(cloture || ecrituresPrecedentes?.length), journauxAN),
    [etats, ecritures, au, brouillards, cloture, ecrituresPrecedentes, journauxAN],
  );
  const vide = etats.soldes.size === 0;
  const nbBrouillards = points.find((p) => p.id === 'brouillards')?.valeur ?? 0;

  const dossier = (): Dossier => ({
    raisonSociale: company.raisonSociale,
    matriculeFiscal: company.matriculeFiscal,
    annee: exercice.annee,
    periode: `Exercice ${exercice.annee}, arrêté au ${formatDate(au)}`,
    provisoire: nbBrouillards ? `Provisoire : ${nbBrouillards} brouillard${nbBrouillards > 1 ? 's compris' : ' compris'}` : '',
    bilan: colonnesBilan,
    resultat: colonnesResultat,
    libelle,
    editeLe: formatDate(todayIso()),
  });
  const nom = `etats-financiers-${company.code}-${exercice.annee}`;
  // Without last year (loading, or load failed), a file would silently miss its comparison column.
  const pret = !vide && chargement.status === 'ready';

  const exporterExcel = () => download(`${nom}.xlsx`, etatsToXlsx(dossier()) as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const exporterPdf = () => {
    if (!pdfPeutEcrire(company.raisonSociale + company.matriculeFiscal)) {
      // The standard PDF font has no Arabic letters: the browser's own PDF does.
      toast('Choisissez « Enregistrer au format PDF » dans la fenêtre d’impression.');
      setTimeout(() => {
        // Both statements, like the PDF file: not only the one on screen.
        window.addEventListener('afterprint', () => setToutImprimer(false), { once: true });
        flushSync(() => setToutImprimer(true));
        window.print();
      }, 300);
      return;
    }
    download(`${nom}.pdf`, etatsToPdf(dossier()) as BlobPart, 'application/pdf');
  };

  usePageActions({ importer: false, exporter: pret && { run: exporterExcel, titre: 'Exporter le bilan et l’état de résultat pour Excel' } });

  const titre = toutImprimer ? 'Bilan et état de résultat' : type === 'bilan' ? 'Bilan' : 'État de résultat';
  const basculer = (id: string) =>
    setOuvertes((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  /** Same date and same drafts as on screen. */
  const lienGrandLivre = (de: string, a = de) => {
    const p = new URLSearchParams({ de, a });
    if (au !== exercice.fin) p.set('au', au);
    if (!brouillards) p.set('brouillards', '0');
    return `/app/comptabilite/grand-livre?${p}`;
  };
  const tableau = (entete: string, lignes: LigneEtat[], colonnes: ColonneEtat[]) => (
    <Tableau
      entete={entete}
      lignes={lignes}
      colonnes={colonnes}
      ouverture={Boolean(comparaison?.ouverture)}
      ouvertes={toutDetailler ? 'toutes' : ouvertes}
      basculer={basculer}
      libelle={libelle}
      lienGrandLivre={lienGrandLivre}
    />
  );

  return (
    <>
      <PageHeader
        title="États financiers"
        description={`Exercice ${exercice.annee} · arrêtés au ${formatDate(au)} · en dinars`}
        actions={
          <>
            <button className="btn btn-secondary" disabled={!pret} onClick={exporterExcel}>
              <FileSpreadsheet className="size-4" /> Excel
            </button>
            <button className="btn btn-primary" disabled={!pret} onClick={exporterPdf}>
              <FileDown className="size-4" /> Télécharger le PDF
            </button>
          </>
        }
      />
      <PrintTitle title={titre} periode={{ ...periode, du: exercice.debut }} />

      <div className="mb-4 flex flex-wrap gap-2 print:hidden" role="tablist">
        {ONGLETS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={type === t.id}
            className={clsx(
              'inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors',
              type === t.id ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-line bg-surface text-ink-soft hover:border-line-strong',
            )}
            onClick={() => set({ etat: t.id === 'bilan' ? null : t.id })}
          >
            <t.icon className="size-4" /> {t.label}
          </button>
        ))}
      </div>

      <div className="card mb-4 flex flex-wrap items-end gap-x-5 gap-y-3 p-4 print:hidden">
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Arrêtés au
          <input
            type="date"
            className="input w-40"
            min={exercice.debut}
            max={exercice.fin}
            value={au}
            onChange={(e) => set({ au: e.target.value === exercice.fin ? null : e.target.value, du: null })}
          />
        </label>
        <Case checked={brouillards} onChange={(on) => set({ brouillards: on ? null : '0' })}>
          Inclure les brouillards
        </Case>
        <Case checked={toutDetailler} onChange={(on) => set({ detail: on ? '1' : null })}>
          Afficher les comptes de chaque ligne
        </Case>
      </div>

      {!vide && (
        <Points
          points={points}
          equilibre={totalActifs(etats) === totalPassifs(etats)}
          precedente={cloture ? Number(cloture.au.slice(0, 4)) : precedent?.annee}
          lienGrandLivre={lienGrandLivre}
          erreurPrecedent={chargement.status === 'error' ? chargement.message : null}
          reessayer={reessayer}
        />
      )}

      {vide ? (
        <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">
            <ChartPie className="size-7" />
          </span>
          <p className="font-semibold">Aucune écriture à cette date.</p>
          <p className="max-w-md text-sm text-muted">Le bilan et l’état de résultat se remplissent tout seuls à partir de vos écritures.</p>
          <Link to="/app/saisie" className="btn btn-primary mt-1">
            Saisir une pièce
          </Link>
          <Link to="/app/comptabilite/importer-balance" className="btn btn-secondary">
            Importer la balance précédente
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {(type === 'bilan' || toutImprimer) && (
            <>
              {tableau('Actifs', ACTIFS, colonnesBilan)}
              <div className="print:break-before-page">{tableau('Capitaux propres et passifs', PASSIFS, colonnesBilan)}</div>
            </>
          )}
          {(type === 'resultat' || toutImprimer) && (
            <div className={clsx(toutImprimer && 'print:break-before-page')}>{tableau('Charges classées par nature', RESULTAT, colonnesResultat)}</div>
          )}
        </div>
      )}

      {!vide && (
        <p className="mt-3 text-xs text-muted print:hidden">
          Cliquez sur une ligne pour voir ses comptes, puis sur un compte pour ouvrir son grand livre.
          {comparaison?.ouverture && type === 'bilan' ? ' La deuxième colonne reprend la balance d’ouverture.' : ''}
          {` Modèle SCE, charges par nature (${periodeLabel({ ...periode, du: exercice.debut })}).`}
        </p>
      )}
    </>
  );
}

function Case({ checked, onChange, children }: { checked: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex h-10 cursor-pointer items-center gap-2 text-sm font-medium">
      <input type="checkbox" className="size-4 accent-[var(--color-brand-600)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

// ───────────────────────────── Points to check ─────────────────────────────

type LienGrandLivre = (de: string, a?: string) => string;

function messageDe(p: Controle, precedente: number | undefined, lienGrandLivre: LienGrandLivre): { texte: string; lien?: { to: string; label: string } } {
  const montant = formatMontant(Math.abs(p.valeur));
  const s = p.valeur > 1 ? 's' : '';
  const compte = (prefixe: string) => lienGrandLivre(prefixe.padEnd(8, '0'), prefixe.padEnd(8, '9'));
  switch (p.id) {
    case 'desequilibre':
      return { texte: `Le bilan n’est pas équilibré : écart de ${montant}. Une écriture est déséquilibrée.`, lien: { to: '/app/comptabilite/balance', label: 'Voir la balance' } };
    case 'ouverture':
      return {
        texte: `Les soldes de ${precedente} ne sont pas repris : il manque au bilan tout ce qui date d’avant cet exercice.`,
        lien: { to: '/app/comptabilite/balance-ouverture', label: 'Reprendre les soldes' },
      };
    case 'caisse':
      return { texte: `La caisse est négative (${montant}) : une recette manque ou une dépense est en double.`, lien: { to: compte('54'), label: 'Voir la caisse' } };
    case 'brouillards':
      return { texte: `${p.valeur} brouillard${s} compté${s} : les montants peuvent encore changer.`, lien: { to: '/app/saisie/ecritures?statut=brouillard', label: 'Voir les brouillards' } };
    case 'attente':
      return { texte: `Les comptes d’attente (46) ne sont pas soldés : ${montant} à reclasser.`, lien: { to: compte('46'), label: 'Voir les comptes 46' } };
    case 'virements':
      return { texte: `Les virements internes (58) ne sont pas soldés : ${montant}. Un côté du virement manque.`, lien: { to: compte('58'), label: 'Voir le compte 58' } };
    case 'compte13':
      return {
        texte: `Le compte 13 a un solde de ${montant}. Il est compté dans les résultats reportés : affectez ce résultat en réserves, dividendes ou report.`,
        lien: { to: compte('13'), label: 'Voir le compte 13' },
      };
    case 'stocks603':
      return {
        texte: `Variation des stocks (603) de ${montant} classée dans les approvisionnements. Pour des marchandises, utilisez un compte 6037 (créez-le au besoin).`,
        lien: { to: compte('6030'), label: 'Voir le compte 603' },
      };
  }
}

function Points({
  points,
  equilibre,
  precedente,
  lienGrandLivre,
  erreurPrecedent,
  reessayer,
}: {
  points: Controle[];
  equilibre: boolean;
  precedente: number | undefined;
  lienGrandLivre: LienGrandLivre;
  erreurPrecedent: string | null;
  reessayer: () => void;
}) {
  return (
    <ul className="mb-4 space-y-2 text-sm print:hidden" aria-label="Points à vérifier">
      {equilibre && (
        <li className="flex items-center gap-2 px-1 font-semibold text-success-600">
          <CheckCircle2 className="size-4 shrink-0" /> Bilan équilibré
        </li>
      )}
      {erreurPrecedent && (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-warning-50 px-3.5 py-2.5 text-warning-600">
          <span>
            Les montants de l’année précédente n’ont pas pu être chargés : l’export attend. {erreurPrecedent}
          </span>
          <button className="font-semibold underline" onClick={reessayer}>
            Réessayer
          </button>
        </li>
      )}
      {points.map((p) => {
        const { texte, lien } = messageDe(p, precedente, lienGrandLivre);
        const Icon = p.ton === 'erreur' ? CircleAlert : TriangleAlert;
        return (
          <li
            key={p.id}
            className={clsx(
              'flex items-start gap-2.5 rounded-xl px-3.5 py-2.5',
              p.ton === 'erreur' ? 'bg-danger-50 text-danger-600' : 'bg-warning-50 text-warning-600',
            )}
          >
            <Icon className="mt-0.5 size-4 shrink-0" />
            <span>
              {texte}{' '}
              {lien && (
                <Link to={lien.to} className="whitespace-nowrap font-semibold underline">
                  {lien.label}
                </Link>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// ───────────────────────────── Statement table ─────────────────────────────

function Tableau({
  entete,
  lignes,
  colonnes,
  ouverture,
  ouvertes,
  basculer,
  libelle,
  lienGrandLivre,
}: {
  entete: string;
  lignes: LigneEtat[];
  colonnes: ColonneEtat[];
  /** The second column is the opening balance. */
  ouverture: boolean;
  ouvertes: Set<string> | 'toutes';
  basculer: (id: string) => void;
  libelle: (compte: string) => string;
  lienGrandLivre: (compte: string) => string;
}) {
  const etats = colonnes.map((c) => c.etats);
  return (
    <div className="card overflow-hidden print:border-0 print:shadow-none">
      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className={TH}>{entete}</th>
              {colonnes.map((c, i) => (
                <th key={c.date} className={clsx(TH, 'whitespace-nowrap text-right max-sm:px-2 sm:w-44')}>
                  {formatDate(c.date)}
                  {i > 0 && <span className="block text-[11px] font-normal text-muted">{ouverture ? 'Ouverture' : 'Précédent'}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lignesUtiles(lignes, etats).map((l) => {
              const detail = detailLigne(l, etats);
              const ouverte = detail.length > 0 && (ouvertes === 'toutes' || ouvertes.has(l.id));
              return (
                <Fragment key={l.id}>
                  <LigneTableau ligne={l} montants={l.valeur ? etats.map(l.valeur) : null} colonnes={colonnes.length} ouverte={ouverte} onClick={detail.length > 0 && ouvertes !== 'toutes' ? () => basculer(l.id) : undefined} />
                  {ouverte &&
                    detail.map((d) => (
                      <tr key={d.compte} className="bg-paper/70 text-[13px] text-ink-soft">
                        <td className="border-b border-line/60 py-1.5 pl-12 pr-3 print:pl-10!">
                          <Link to={lienGrandLivre(d.compte)} className="hover:text-brand-600 hover:underline" title="Ouvrir le grand livre">
                            <span className="font-mono font-semibold">{d.compte}</span> {libelle(d.compte)}
                          </Link>
                        </td>
                        {d.montants.map((m, i) => (
                          <CelluleMontant key={i} value={m} className="border-b border-line/60 py-1.5" />
                        ))}
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LigneTableau({ ligne: l, montants, colonnes, ouverte, onClick }: { ligne: LigneEtat; montants: Millimes[] | null; colonnes: number; ouverte: boolean; onClick?: () => void }) {
  if (!montants) {
    return (
      <tr>
        <td
          colSpan={colonnes + 1}
          className={clsx('border-b border-line/60 px-3', l.niveau === 'titre' ? 'pb-2 pt-4 text-[15px] font-semibold text-brand-800' : 'py-2 font-semibold')}
        >
          {l.label}
        </td>
      </tr>
    );
  }
  const secondaire = l.niveau === 'moins' || l.niveau === 'net';
  const total = l.niveau === 'total';
  const gras = total || l.niveau === 'soustotal';
  const bord = total ? 'border-y-2 border-brand-600/40 py-2.5' : 'border-b border-line/60 py-2';
  const label = (
    <>
      {onClick && <ChevronRight className={clsx('size-3.5 shrink-0 text-faint transition-transform print:hidden', ouverte && 'rotate-90')} />}
      {l.label}
    </>
  );
  return (
    <tr className={clsx(total && 'bg-brand-50 text-brand-800', gras && 'font-semibold', secondaire && 'text-[13px] text-muted', onClick && 'cursor-pointer transition-colors hover:bg-brand-50/50')} onClick={onClick}>
      <td className={clsx(bord, 'pr-3', gras ? 'pl-3' : secondaire ? 'pl-10 print:pl-8!' : 'pl-6 print:pl-5!')}>
        {onClick ? (
          <button type="button" className="-ml-5 flex items-center gap-1.5 text-left print:ml-0" aria-expanded={ouverte}>
            {label}
          </button>
        ) : (
          label
        )}
      </td>
      {montants.map((m, i) => (
        <CelluleMontant key={i} value={m} className={bord} gras={gras} />
      ))}
    </tr>
  );
}

function CelluleMontant({ value, className, gras }: { value: Millimes; className?: string; gras?: boolean }) {
  return (
    <td className={clsx('num whitespace-nowrap px-3 text-right max-sm:px-2 max-sm:text-xs', className)}>
      {value === 0 && !gras ? <span className="text-faint">–</span> : formatMontant(value)}
    </td>
  );
}
