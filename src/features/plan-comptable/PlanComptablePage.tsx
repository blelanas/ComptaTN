import clsx from 'clsx';
import { BookOpen, Check, Cloud, CloudOff, Plus, Power, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ConfirmDialog, PageHeader, useToast } from '@/components/ui';
import { usePageActions } from '@/layout/actions';
import { PageAside } from '@/layout/shell';
import { useCompany } from '@/lib/company';
import { useCompta } from '@/features/saisie/store';
import { canDelete, matchesQuery, suggestChildNumero, toCsv, validateNumero, type AccountNode } from './accounts';
import { AccountModal, type AccountModalState } from './AccountModal';
import { ImportDialog } from './ImportDialog';
import { usePlanComptable } from './store';

/** Class filter of the right panel. Sub-filters give one-click access to the busiest groups. */
const FILTERS = [
  { id: 'all', label: 'Toutes les classes', prefix: '', sub: false },
  { id: '1', label: '1 · Capitaux propres', prefix: '1', sub: false },
  { id: '2', label: '2 · Immobilisations', prefix: '2', sub: false },
  { id: '3', label: '3 · Stocks', prefix: '3', sub: false },
  { id: '4', label: '4 · Tiers', prefix: '4', sub: false },
  { id: '40', label: 'Fournisseurs (40)', prefix: '40', sub: true },
  { id: '41', label: 'Clients (41)', prefix: '41', sub: true },
  { id: '43', label: 'État, TVA, retenues (43)', prefix: '43', sub: true },
  { id: '5', label: '5 · Financiers', prefix: '5', sub: false },
  { id: '6', label: '6 · Charges', prefix: '6', sub: false },
  { id: '7', label: '7 · Produits', prefix: '7', sub: false },
] as const;

type FilterId = (typeof FILTERS)[number]['id'];

export default function PlanComptablePage() {
  const { status, loadError, retry } = usePlanComptable();
  if (status === 'loading') {
    return (
      <div className="rounded-2xl border border-line bg-surface p-6" aria-busy="true">
        <p className="mb-5 text-xl font-extrabold">Plan comptable</p>
        <div className="space-y-3">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="h-5 animate-pulse rounded bg-ink/[0.06]" style={{ width: `${92 - (i % 4) * 12}%` }} />
          ))}
        </div>
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-surface p-10 text-center">
        <CloudOff className="size-8 text-danger-600" />
        <p className="font-semibold">Impossible de charger le plan comptable</p>
        <p className="text-sm text-muted">{loadError}</p>
        <button className="btn btn-primary mt-2" onClick={retry}>
          Réessayer
        </button>
      </div>
    );
  }
  return <PlanComptableView />;
}

/** Background-save status, in the table footer. */
function SaveIndicator() {
  const { saveStatus, saveError, retry } = usePlanComptable();
  if (saveStatus === 'saving') {
    return (
      <span className="inline-flex items-center gap-1">
        <Cloud className="size-3.5 animate-pulse" /> Enregistrement…
      </span>
    );
  }
  if (saveStatus === 'saved') {
    return (
      <span className="inline-flex items-center gap-1 text-success-600">
        <Check className="size-3.5" /> Enregistré
      </span>
    );
  }
  if (saveStatus === 'error') {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-danger-600" title={saveError ?? undefined}>
        <CloudOff className="size-3.5" /> Non enregistré.{' '}
        <button className="underline underline-offset-2" onClick={retry}>
          Réessayer
        </button>
      </span>
    );
  }
  return null;
}

function PlanComptableView() {
  const { accounts, tree, remove, update, reset } = usePlanComptable();
  const { comptesUtilises, tiers } = useCompta();
  const { company, lectureSeule } = useCompany();
  const toast = useToast();
  const [params, setParams] = useSearchParams();

  const [query, setQuery] = useState(params.get('q') ?? '');
  const [filter, setFilter] = useState<FilterId>('all');
  const [showGroups, setShowGroups] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [modal, setModal] = useState<AccountModalState>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<AccountNode | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // Opened from the command palette with ?q=…
  useEffect(() => {
    const q = params.get('q');
    if (q !== null) {
      setQuery(q);
      params.delete('q');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const nodes = useMemo(() => [...tree.values()], [tree]);
  const prefix = FILTERS.find((f) => f.id === filter)!.prefix;
  const q = query.trim();

  const rows = useMemo(
    () => nodes.filter((n) => n.numero.startsWith(prefix) && (showGroups || !n.isGroup) && matchesQuery(n, q)),
    [nodes, prefix, showGroups, q],
  );

  const stats = useMemo(
    () => ({
      mouvements: nodes.filter((n) => !n.isGroup).length,
      groupes: nodes.filter((n) => n.isGroup).length,
      fermes: nodes.filter((n) => !n.actif).length,
    }),
    [nodes],
  );

  const countFor = (p: string) => nodes.filter((n) => n.numero.startsWith(p) && (showGroups || !n.isGroup)).length;

  const current = selected ? tree.get(selected) : undefined;
  // "Nouveau compte" proposes the next free number in the selected group (401 → 401xxxxx)
  // or in the family of the selected account (40100000 → 40100001).
  const suggestPrefix = current ? (current.isGroup ? current.numero : current.numero.slice(0, 3)) : null;
  const deleteCheck = current
    ? comptesUtilises.has(current.numero)
      ? { ok: false, reason: 'Ce compte a des écritures : fermez-le plutôt.' }
      : tiers.some((t) => t.compte === current.numero)
        ? { ok: false, reason: 'C’est le compte d’un client ou fournisseur : supprimez le tiers.' }
        : canDelete(current.numero, tree)
    : null;

  const select = (numero: string) => setSelected((s) => (s === numero ? null : numero));

  const openCreate = (numero?: string) => setModal({ mode: 'create', numero });
  const openCreateInGroup = () => openCreate(suggestPrefix ? suggestChildNumero(suggestPrefix, accounts) : undefined);

  const reveal = (numero: string) => {
    setSelected(numero);
    setTimeout(() => document.getElementById(`acc-${numero}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  };

  const exportCsv = () => {
    const blob = new Blob([toCsv(accounts)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `plan-comptable-${company.code}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Plan comptable exporté (CSV, s’ouvre dans Excel)');
  };

  usePageActions({
    ouvrir: current && { run: () => setModal({ mode: 'edit', numero: current.numero }), titre: `Ouvrir le compte ${current.numero}` },
    ajouter: { run: openCreateInGroup, titre: suggestPrefix ? `Ajouter un compte ${suggestPrefix}…` : 'Ajouter un compte' },
    supprimer: current && {
      run: () => setConfirmDelete(current),
      inactif: !deleteCheck?.ok,
      titre: deleteCheck?.ok ? `Supprimer le compte ${current.numero}` : deleteCheck?.reason,
    },
    importer: { run: () => setImportOpen(true), titre: 'Importer votre plan comptable (CSV)' },
    exporter: { run: exportCsv, titre: 'Exporter le plan comptable pour Excel' },
  });

  const queryIsNewNumero = !lectureSeule && /^\d+$/.test(q) && !validateNumero(q, new Set(accounts.map((a) => a.numero)));

  return (
    <>
      <PageHeader
        title="Plan comptable"
        description={
          <>
            Référentiel SCE tunisien, comptes à 8 chiffres
            <span className="hidden print:inline"> · {company.raisonSociale}</span>
          </>
        }
      />
      <section className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface print:border-0">
        <div className="flex flex-wrap items-center gap-3.5 border-b border-line px-[18px] py-4">
          <label className="flex h-10 max-w-[380px] flex-[1_1_240px] items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-3 focus-within:border-brand-500 focus-within:ring-3 focus-within:ring-brand-100 print:hidden">
            <Search className="size-4 shrink-0 text-muted" />
            <span className="sr-only">Rechercher un compte</span>
            <input
              ref={searchRef}
              type="search"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
              placeholder="Numéro ou libellé"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                className="grid size-6 place-items-center rounded text-muted hover:text-ink"
                onClick={() => {
                  setQuery('');
                  searchRef.current?.focus();
                }}
                aria-label="Effacer la recherche"
              >
                <X className="size-4" />
              </button>
            )}
          </label>
          <button
            role="switch"
            aria-checked={showGroups}
            onClick={() => setShowGroups((s) => !s)}
            className="flex items-center gap-2.5 px-1 py-1.5 text-sm font-medium text-ink-soft print:hidden"
          >
            <span className={clsx('relative h-[22px] w-[38px] rounded-full transition-colors', showGroups ? 'bg-brand-600' : 'bg-line-strong')}>
              <span
                className={clsx(
                  'absolute top-[3px] size-4 rounded-full bg-white shadow-sm transition-[left]',
                  showGroups ? 'left-[19px]' : 'left-[3px]',
                )}
              />
            </span>
            Afficher les regroupements
          </button>
          <select
            className="input w-auto cursor-pointer xl:hidden print:hidden"
            value={filter}
            onChange={(e) => setFilter(e.target.value as FilterId)}
            aria-label="Classe"
          >
            {FILTERS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        <div className="max-h-[calc(100dvh-330px)] min-h-96 overflow-auto print:max-h-none print:overflow-visible">
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr>
                {['Numéro', 'Libellé', 'Type', 'Options'].map((h) => (
                  <th
                    key={h}
                    className={clsx(
                      'sticky top-0 z-[1] whitespace-nowrap border-b border-line bg-brand-100 px-4 py-[11px] text-left text-[13px] font-semibold text-brand-800',
                      h === 'Options' && 'hidden sm:table-cell',
                    )}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((node) => (
                <AccountRow
                  key={node.numero}
                  node={node}
                  indent={showGroups && !q}
                  selected={node.numero === selected}
                  onSelect={() => select(node.numero)}
                  onEdit={() => setModal({ mode: 'edit', numero: node.numero })}
                />
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <div className="flex flex-col items-center gap-2.5 px-6 py-12 text-center">
              <p className="text-[15px] font-bold">{q ? `Aucun compte ne correspond à « ${q} »` : 'Aucun compte dans cette classe'}</p>
              <p className="text-sm text-muted">
                {q ? 'Vérifiez le numéro ou cherchez par libellé.' : lectureSeule ? '' : 'Créez-en un avec le bouton Ajouter.'}
              </p>
              {queryIsNewNumero && (
                <button className="btn btn-primary mt-1.5 h-10 rounded-[10px]" onClick={() => openCreate(q)}>
                  <Plus className="size-4" /> Créer le compte {q}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-between gap-2 border-t border-line bg-ink/[0.02] px-[18px] py-3 text-[12.5px] text-muted print:hidden">
          <span>
            <span className="num">{rows.length}</span> compte{rows.length > 1 ? 's' : ''} affiché{rows.length > 1 ? 's' : ''}
            {!showGroups && ' · regroupements masqués'}
            <span className="ml-3">
              <SaveIndicator />
            </span>
          </span>
          <span>
            {current
              ? `Sélection : ${current.numero} · ${current.libelle}`
              : `Cliquez sur une ligne pour la sélectionner, double-cliquez pour ${lectureSeule ? 'l’ouvrir' : 'la modifier'}.`}
          </span>
        </div>
      </section>

      <PageAside>
        {!lectureSeule && (
          <div className="flex flex-wrap gap-2 xl:flex-col xl:rounded-2xl xl:border xl:border-line xl:bg-surface xl:p-2">
              <button
                className="btn btn-secondary h-10 justify-start"
                disabled={!current || current.isGroup}
                title={current?.isGroup ? 'Seuls les comptes de mouvement se ferment.' : 'Un compte fermé ne peut plus être utilisé en saisie.'}
                onClick={() => {
                  if (!current) return;
                  update(current.numero, { actif: !current.actif });
                  toast(current.actif ? `Compte ${current.numero} fermé` : `Compte ${current.numero} rouvert`);
                }}
              >
                <Power className="size-4 shrink-0" /> {current && !current.actif ? 'Rouvrir le compte' : 'Fermer le compte'}
              </button>
              <button className="btn btn-secondary h-10 justify-start" title="Remettre le plan au référentiel SCE d’origine" onClick={() => setConfirmReset(true)}>
                <BookOpen className="size-4 shrink-0" /> Plan de référence
              </button>
              {current && deleteCheck && !deleteCheck.ok && <p className="text-[13px] text-muted">{deleteCheck.reason}</p>}
          </div>
        )}
        <div className="hidden flex-col gap-4 rounded-2xl border border-line bg-surface p-3.5 xl:flex">
          <div>
            <PanelTitle className="mb-1.5">Plan</PanelTitle>
            <Stat label="Comptes de mouvement" value={stats.mouvements} />
            <Stat label="Regroupements" value={stats.groupes} />
            <Stat label="Fermés" value={stats.fermes} />
            <Stat label="Affichés" value={rows.length} highlight />
          </div>

          <div className="flex flex-col gap-0.5">
            <PanelTitle className="mb-1.5">Classes</PanelTitle>
            {FILTERS.map((f) => {
              const active = f.id === filter;
              return (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  aria-pressed={active}
                  className={clsx(
                    'flex items-center gap-2.5 rounded-lg py-[7px] pr-2 text-left text-sm transition-colors',
                    f.sub ? 'pl-5' : 'pl-2',
                    active ? 'bg-brand-50' : 'hover:bg-paper',
                  )}
                >
                  <span
                    className={clsx(
                      'grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px]',
                      active ? 'border-brand-600 bg-brand-600' : 'border-line-strong bg-surface',
                    )}
                  >
                    {active && <Check className="size-[11px] text-white" strokeWidth={3.4} />}
                  </span>
                  <span className={clsx('flex-1', active ? 'font-bold' : f.sub ? 'text-ink-soft' : 'font-medium')}>{f.label}</span>
                  <span className="num text-xs text-muted">{countFor(f.prefix)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </PageAside>

      <AccountModal
        state={modal}
        onClose={() => setModal(null)}
        onSaved={(numero, created) => {
          toast(created ? `Compte ${numero} créé` : `Compte ${numero} enregistré`);
          if (created) {
            setQuery('');
            if (numero.length <= 3) setShowGroups(true);
            if (!numero.startsWith(prefix)) setFilter('all');
            reveal(numero);
          }
        }}
      />
      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(n) => toast(`${n} compte${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''}`)}
      />
      <ConfirmDialog
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => {
          if (!confirmDelete) return;
          remove(confirmDelete.numero);
          setSelected(null);
          toast(`Compte ${confirmDelete.numero} supprimé`);
        }}
        title={`Supprimer le compte ${confirmDelete?.numero ?? ''} ?`}
        message={<>« {confirmDelete?.libelle} » sera retiré du plan comptable. Pour le garder dans l’historique, fermez-le plutôt.</>}
        confirmLabel="Supprimer"
        danger
      />
      <ConfirmDialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => {
          reset();
          setSelected(null);
          toast('Plan comptable remis au référentiel SCE');
        }}
        title="Revenir au plan de référence SCE ?"
        message="Vos comptes personnalisés et vos modifications de libellés seront perdus. Le plan revient au référentiel SCE d’origine."
        confirmLabel="Revenir au référentiel"
        danger
      />
    </>
  );
}

function AccountRow({
  node,
  indent,
  selected,
  onSelect,
  onEdit,
}: {
  node: AccountNode;
  indent: boolean;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
}) {
  const cell = clsx('border-b border-line/70 px-4 py-2.5 transition-colors', selected ? 'bg-brand-50' : 'group-hover:bg-brand-50/60');
  return (
    <tr id={`acc-${node.numero}`} className="group cursor-pointer" onClick={onSelect} onDoubleClick={onEdit} aria-selected={selected}>
      <td
        className={clsx(cell, 'whitespace-nowrap', selected && 'shadow-[inset_3px_0_0_var(--color-accent-500)]')}
        style={indent ? { paddingLeft: 16 + node.depth * 18 } : undefined}
      >
        <button
          className={clsx('num font-mono text-[13px] tracking-[0.01em]', node.isGroup ? 'font-bold' : 'font-medium')}
          aria-pressed={selected}
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
        >
          {node.numero}
        </button>
      </td>
      <td className={clsx(cell, node.isGroup && 'font-bold', !node.actif && 'text-faint')}>{node.libelle}</td>
      <td className={clsx(cell, 'whitespace-nowrap')}>
        {node.isGroup ? (
          <span className="inline-flex rounded-full bg-ink/[0.06] px-2.5 py-[3px] text-xs font-semibold text-ink-soft">Regroupement</span>
        ) : (
          <span className="inline-flex rounded-full bg-brand-50 px-2.5 py-[3px] text-xs font-semibold text-brand-700">Mouvement</span>
        )}
      </td>
      <td className={clsx(cell, 'hidden sm:table-cell')}>
        <div className="flex flex-wrap gap-1.5">
          {node.lettrable && !node.isGroup && <Tag tone="accent">Tiers · lettrable</Tag>}
          {node.origine === 'perso' && <Tag tone="success">Personnalisé</Tag>}
          {!node.actif && <Tag tone="danger">Fermé</Tag>}
        </div>
      </td>
    </tr>
  );
}

const TAG_TONES = {
  accent: 'bg-accent-50 text-accent-700',
  success: 'bg-success-50 text-success-600',
  danger: 'bg-danger-50 text-danger-600',
};

function Tag({ tone, children }: { tone: keyof typeof TAG_TONES; children: ReactNode }) {
  return <span className={clsx('whitespace-nowrap rounded-md px-2 py-[3px] text-[11.5px] font-semibold', TAG_TONES[tone])}>{children}</span>;
}

function PanelTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={clsx('font-title text-[15px] font-semibold', className)}>{children}</p>;
}

function Stat({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div className="flex justify-between py-[5px] text-sm">
      <span className="text-ink-soft">{label}</span>
      <span className={clsx('num font-bold', highlight && 'text-brand-600')}>{value}</span>
    </div>
  );
}
