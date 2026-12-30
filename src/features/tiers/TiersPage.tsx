import clsx from 'clsx';
import { Building2, Lock, Mail, Pencil, Phone, Plus, Search, Trash2, Truck, Unlock, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, ConfirmDialog, Modal, PageHeader, useToast } from '@/components/ui';
import { normalize } from '@/features/plan-comptable/accounts';
import { usePlanComptable } from '@/features/plan-comptable/store';
import { ComptaGate, ComptaSaveIndicator, Field } from '@/features/saisie/shared';
import { useCompta } from '@/features/saisie/store';
import { usePageActions } from '@/layout/actions';
import { useCompany } from '@/lib/company';
import { csvMontant, download, toCsv } from '@/lib/csv';
import { formatMontant } from '@/lib/money';
import {
  emptyTiers,
  suggestTiersCompte,
  tiersTypeLabel,
  validateTiers,
  type Tiers,
  type TiersDraft,
  type TiersErrors,
  type TiersType,
} from './model';

export default function TiersPage() {
  return (
    <ComptaGate title="Clients et fournisseurs">
      <TiersView />
    </ComptaGate>
  );
}

type ModalState = { mode: 'create'; type: TiersType } | { mode: 'edit'; tiers: Tiers } | null;

function TiersView() {
  const { tiers, soldes, comptesUtilises, setTiersActif, removeTiers } = useCompta();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const type: TiersType = params.get('type') === 'fournisseur' ? 'fournisseur' : 'client';
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState<ModalState>(null);
  const [toDelete, setToDelete] = useState<Tiers | null>(null);
  const [choisi, setChoisi] = useState<string | null>(null);
  const { company, lectureSeule } = useCompany();

  const counts = useMemo(
    () => ({
      client: tiers.filter((t) => t.type === 'client').length,
      fournisseur: tiers.filter((t) => t.type === 'fournisseur').length,
    }),
    [tiers],
  );

  const list = useMemo(() => {
    const q = normalize(query.trim());
    return tiers
      .filter((t) => t.type === type)
      .filter((t) => !q || normalize(`${t.nom} ${t.matriculeFiscal} ${t.ville} ${t.compte} ${t.email}`).includes(q));
  }, [tiers, type, query]);

  /** Customers: what they owe (debit − credit). Suppliers: what we owe (credit − debit). */
  const solde = (t: Tiers) => {
    const s = soldes.get(t.compte);
    if (!s) return 0;
    return t.type === 'client' ? s.debit - s.credit : s.credit - s.debit;
  };
  const total = list.reduce((sum, t) => sum + solde(t), 0);

  const nomType = type === 'client' ? 'client' : 'fournisseur';
  const selection = list.find((t) => t.id === choisi);
  const utilise = Boolean(selection && comptesUtilises.has(selection.compte));
  usePageActions({
    ouvrir: selection && { run: () => setModal({ mode: 'edit', tiers: selection }), titre: `Ouvrir la fiche de ${selection.nom}` },
    ajouter: { run: () => setModal({ mode: 'create', type }), titre: `Ajouter un ${nomType}` },
    supprimer: selection && {
      run: () => setToDelete(selection),
      inactif: utilise,
      titre: utilise ? `${selection.nom} a des écritures : fermez sa fiche plutôt` : `Supprimer ${selection.nom}`,
    },
    exporter: list.length > 0 && {
      run: () =>
        download(
          `${nomType}s-${company.code}.csv`,
          toCsv([
            ['Nom', 'Compte', 'Matricule fiscal', 'Adresse', 'Ville', 'Téléphone', 'E-mail', 'Solde'],
            ...list.map((t) => [t.nom, t.compte, t.matriculeFiscal, t.adresse, t.ville, t.telephone, t.email, csvMontant(solde(t))]),
          ]),
        ),
      titre: `Exporter les ${nomType}s pour Excel`,
    },
  });

  return (
    <>
      <PageHeader
        title="Clients et fournisseurs"
        description="Chaque tiers a son compte auxiliaire (411… pour les clients, 401… pour les fournisseurs), créé automatiquement."
      />

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <div className="flex rounded-xl bg-paper p-1" role="tablist">
            {(['client', 'fournisseur'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={type === t}
                onClick={() => setParams(t === 'client' ? {} : { type: t }, { replace: true })}
                className={clsx(
                  'flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors',
                  type === t ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink',
                )}
              >
                {t === 'client' ? <Users className="size-4" /> : <Truck className="size-4" />}
                {tiersTypeLabel(t, true)}
                <span className="num rounded-md bg-ink/5 px-1.5 text-xs">{counts[t]}</span>
              </button>
            ))}
          </div>
          <label className="relative ml-auto w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input
              className="input pl-9"
              placeholder="Nom, matricule, ville…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Rechercher un tiers"
            />
          </label>
        </div>

        {list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">
              {type === 'client' ? <Users className="size-7" /> : <Truck className="size-7" />}
            </span>
            <p className="font-semibold">
              {query ? 'Aucun résultat.' : `Aucun ${type === 'client' ? 'client' : 'fournisseur'} pour l’instant.`}
            </p>
            {!query && !lectureSeule && (
              <>
                <p className="max-w-sm text-sm text-muted">
                  Créez vos {type === 'client' ? 'clients' : 'fournisseurs'} pour les retrouver dans la saisie rapide et
                  suivre leur solde.
                </p>
                <button className="btn btn-primary mt-1" onClick={() => setModal({ mode: 'create', type })}>
                  <Plus className="size-4" /> Nouveau {type === 'client' ? 'client' : 'fournisseur'}
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="text-left text-[13px] font-semibold text-brand-800">
                  <th className="border-b border-line bg-brand-100 px-4 py-2.5">Nom</th>
                  <th className="border-b border-line bg-brand-100 px-4 py-2.5">Compte</th>
                  <th className="border-b border-line bg-brand-100 px-4 py-2.5">Matricule fiscal</th>
                  <th className="border-b border-line bg-brand-100 px-4 py-2.5">Contact</th>
                  <th className="border-b border-line bg-brand-100 px-4 py-2.5 text-right">
                    {type === 'client' ? 'À recevoir' : 'À payer'}
                  </th>
                  <th className="border-b border-line bg-brand-100 px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {list.map((t) => {
                  const s = solde(t);
                  const used = comptesUtilises.has(t.compte);
                  return (
                    <tr
                      key={t.id}
                      aria-selected={choisi === t.id}
                      onClick={() => setChoisi((c) => (c === t.id ? null : t.id))}
                      tabIndex={0}
                      onKeyDown={(ev) => {
                        if (ev.target !== ev.currentTarget || (ev.key !== 'Enter' && ev.key !== ' ')) return;
                        ev.preventDefault();
                        setChoisi((c) => (c === t.id ? null : t.id));
                      }}
                      onDoubleClick={() => setModal({ mode: 'edit', tiers: t })}
                      className={clsx(
                        'group cursor-pointer transition-colors',
                        choisi === t.id ? 'bg-brand-50 shadow-[inset_3px_0_0_var(--color-brand-600)]' : 'hover:bg-brand-50/60',
                        !t.actif && 'opacity-60',
                      )}
                    >
                      <td className="border-b border-line/70 px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span
                            className={clsx(
                              'grid size-9 shrink-0 place-items-center rounded-xl text-sm font-bold',
                              type === 'client'
                                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
                            )}
                          >
                            {t.nom.charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold">{t.nom}</p>
                            <p className="truncate text-xs text-muted">
                              {t.ville || '—'}
                              {t.delaiPaiement > 0 ? ` · ${t.delaiPaiement} jours` : ' · comptant'}
                            </p>
                          </div>
                          {!t.actif && <Badge>Fermé</Badge>}
                        </div>
                      </td>
                      <td className="border-b border-line/70 px-4 py-3 font-mono text-[13px] font-semibold">{t.compte}</td>
                      <td className="border-b border-line/70 px-4 py-3 font-mono text-[13px]">{t.matriculeFiscal || '—'}</td>
                      <td className="border-b border-line/70 px-4 py-3 text-xs text-muted">
                        {t.telephone && (
                          <span className="flex items-center gap-1.5">
                            <Phone className="size-3" /> {t.telephone}
                          </span>
                        )}
                        {t.email && (
                          <span className="flex items-center gap-1.5">
                            <Mail className="size-3" /> {t.email}
                          </span>
                        )}
                        {!t.telephone && !t.email && '—'}
                      </td>
                      <td
                        className={clsx(
                          'num border-b border-line/70 px-4 py-3 text-right font-semibold',
                          s < 0 && 'text-warning-600',
                        )}
                      >
                        {s === 0 ? <span className="text-faint">0,000</span> : formatMontant(s)}
                      </td>
                      <td className="border-b border-line/70 px-2 py-3">
                        <div className={clsx('justify-end gap-0.5 print:hidden', lectureSeule ? 'hidden' : 'flex')} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                          <button
                            className="btn btn-ghost h-8 w-8 px-0"
                            title="Modifier"
                            aria-label={`Modifier ${t.nom}`}
                            onClick={() => setModal({ mode: 'edit', tiers: t })}
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            className="btn btn-ghost h-8 w-8 px-0"
                            title={t.actif ? 'Fermer' : 'Rouvrir'}
                            aria-label={t.actif ? `Fermer ${t.nom}` : `Rouvrir ${t.nom}`}
                            onClick={() => {
                              setTiersActif(t.id, !t.actif);
                              toast(t.actif ? `${t.nom} fermé` : `${t.nom} rouvert`);
                            }}
                          >
                            {t.actif ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
                          </button>
                          <button
                            className="btn btn-ghost h-8 w-8 px-0 text-danger-600"
                            title={used ? 'Ce tiers a des écritures : fermez-le plutôt' : 'Supprimer'}
                            aria-label={`Supprimer ${t.nom}`}
                            disabled={used}
                            onClick={() => setToDelete(t)}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4} className="px-4 py-3 text-[12.5px] text-muted">
                    {list.length} {tiersTypeLabel(type, list.length > 1).toLowerCase()}
                    <span className="ml-3">
                      <ComptaSaveIndicator />
                    </span>
                  </td>
                  <td className="num px-4 py-3 text-right font-bold">{formatMontant(total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      <TiersModal state={modal} onClose={() => setModal(null)} />
      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => {
          if (!toDelete) return;
          removeTiers(toDelete.id);
          toast(`${toDelete.nom} supprimé`);
        }}
        title="Supprimer ce tiers ?"
        message={
          <>
            <strong>{toDelete?.nom}</strong> et son compte <span className="font-mono">{toDelete?.compte}</span> seront
            supprimés.
          </>
        }
        confirmLabel="Supprimer"
        danger
      />
    </>
  );
}

export function TiersModal({
  state,
  onClose,
  onCreated,
}: {
  state: ModalState;
  onClose: () => void;
  onCreated?: (tiers: Tiers) => void;
}) {
  const { tiers, addTiers, updateTiers } = useCompta();
  const { accounts } = usePlanComptable();
  const { lectureSeule } = useCompany();
  const toast = useToast();
  const [draft, setDraft] = useState<TiersDraft>(emptyTiers('client'));
  const [errors, setErrors] = useState<TiersErrors>({});
  const editing = state?.mode === 'edit' ? state.tiers : null;

  useEffect(() => {
    if (!state) return;
    if (state.mode === 'edit') {
      const { id: _id, compte: _c, actif: _a, ...rest } = state.tiers;
      setDraft(rest);
    } else setDraft(emptyTiers(state.type));
    setErrors({});
  }, [state]);

  const set = <K extends keyof TiersDraft>(key: K, value: TiersDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const compte = editing?.compte ?? suggestTiersCompte(draft.type, accounts);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validateTiers(draft, tiers, editing?.id ?? null);
    setErrors(found);
    if (Object.keys(found).length) return;
    if (editing) {
      updateTiers(editing.id, draft);
      toast(`${draft.nom.trim()} modifié`);
    } else {
      const created = addTiers(draft);
      toast(`${created.nom} créé · compte ${created.compte}`);
      onCreated?.(created);
    }
    onClose();
  };

  const kind = draft.type === 'client' ? 'client' : 'fournisseur';
  return (
    <Modal
      open={state !== null}
      onClose={onClose}
      title={editing ? editing.nom : `Nouveau ${kind}`}
      description={
        <>
          Compte auxiliaire : <span className="font-mono font-semibold text-ink-soft">{compte}</span>
          {!editing && ' (créé dans le plan comptable)'}
        </>
      }
      size="lg"
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            {lectureSeule ? 'Fermer' : 'Annuler'}
          </button>
          {!lectureSeule && (
            <button className="btn btn-primary" type="submit" form="tiers-form">
              {editing ? 'Enregistrer' : `Créer le ${kind}`}
            </button>
          )}
        </>
      }
    >
      <form id="tiers-form" onSubmit={submit} className="contents">
        <fieldset disabled={lectureSeule} className="grid gap-4 sm:grid-cols-2">
          {!editing && (
            <div className="flex gap-2 sm:col-span-2">
              {(['client', 'fournisseur'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => set('type', t)}
                  className={clsx(
                    'flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors',
                    draft.type === t ? 'border-brand-500 bg-brand-50 text-brand-800' : 'border-line-strong text-ink-soft hover:bg-paper',
                  )}
                >
                  {t === 'client' ? <Users className="size-4" /> : <Building2 className="size-4" />}
                  {tiersTypeLabel(t)}
                </button>
              ))}
            </div>
          )}
          <Field label="Nom ou raison sociale" error={errors.nom} className="sm:col-span-2">
            <input className="input" value={draft.nom} onChange={(e) => set('nom', e.target.value)} autoFocus placeholder="Sahel Équipements SARL" />
          </Field>
          <Field label="Matricule fiscal" hint="(facultatif)" error={errors.matriculeFiscal}>
            <input
              className="input font-mono"
              value={draft.matriculeFiscal}
              onChange={(e) => set('matriculeFiscal', e.target.value)}
              placeholder="1234567A/A/M/000"
            />
          </Field>
          <Field label="Délai de paiement" hint="(jours, 0 = comptant)" error={errors.delaiPaiement}>
            <input
              className="input num"
              type="number"
              min={0}
              max={365}
              value={draft.delaiPaiement}
              onChange={(e) => set('delaiPaiement', Number(e.target.value))}
            />
          </Field>
          <Field label="Adresse" hint="(facultatif)" error={errors.adresse}>
            <input className="input" value={draft.adresse} onChange={(e) => set('adresse', e.target.value)} />
          </Field>
          <Field label="Ville" hint="(facultatif)" error={errors.ville}>
            <input className="input" value={draft.ville} onChange={(e) => set('ville', e.target.value)} placeholder="Sousse" />
          </Field>
          <Field label="Téléphone" hint="(facultatif)" error={errors.telephone}>
            <input className="input" value={draft.telephone} onChange={(e) => set('telephone', e.target.value)} placeholder="+216 …" />
          </Field>
          <Field label="E-mail" hint="(facultatif)" error={errors.email}>
            <input className="input" type="email" value={draft.email} onChange={(e) => set('email', e.target.value)} />
          </Field>
        </fieldset>
      </form>
    </Modal>
  );
}
