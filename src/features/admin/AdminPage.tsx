import clsx from 'clsx';
import { ArrowLeft, Building2, ExternalLink, Eye, FileText, FolderOpen, KeyRound, Search, ShieldCheck, Trash2, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { FullPageLoader, Spinner } from '@/components/FullPageLoader';
import { Logo } from '@/components/Logo';
import { Badge, Modal, useToast } from '@/components/ui';
import { normalize } from '@/features/plan-comptable/accounts';
import { DangerConfirm } from '@/features/societes/DangerConfirm';
import { formatDate } from '@/features/societes/model';
import { errorMessage } from '@/lib/errors';
import type { AdminCompany } from '@/lib/repository';
import { useCurrentUser, useSession } from '@/lib/session';
import { ThemeToggle } from '@/lib/theme';
import { ecrireVisite } from '@/lib/visite';

type Access = 'checking' | 'denied' | 'granted';

/**
 * Platform administration: every company with a summary (members, number of
 * entries, last activity). The admin can open any company; when they are not a
 * member of it, the security rules let them read the data, never change it.
 */
export default function AdminPage() {
  const { repo } = useCurrentUser();
  const [access, setAccess] = useState<Access>('checking');

  useEffect(() => {
    let cancelled = false;
    repo
      .isSuperAdmin()
      .then((yes) => !cancelled && setAccess(yes ? 'granted' : 'denied'))
      .catch(() => !cancelled && setAccess('denied'));
    return () => {
      cancelled = true;
    };
  }, [repo]);

  if (access === 'checking') return <FullPageLoader label="Vérification des droits…" />;
  if (access === 'denied') return <Navigate to="/app" replace />;
  return <AdminConsole />;
}

const dateOf = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10)) : '—');

function owner(c: AdminCompany) {
  return c.members[c.ownerId] ?? null;
}

function AdminConsole() {
  const { repo, user } = useCurrentUser();
  const toast = useToast();
  const navigate = useNavigate();
  const [companies, setCompanies] = useState<AdminCompany[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [membersOf, setMembersOf] = useState<AdminCompany | null>(null);
  const [toDelete, setToDelete] = useState<AdminCompany | null>(null);
  const [consoleUrl, setConsoleUrl] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setCompanies(await repo.listAllCompanies());
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, [repo]);

  useEffect(() => {
    void load();
  }, [load]);

  // Back on this page: the company being visited is left.
  useEffect(() => ecrireVisite(null), []);

  const ouvrir = (c: AdminCompany) => {
    ecrireVisite(c.id);
    navigate('/app');
  };

  // Link to the Firebase console of this project (disabling or deleting logins needs a server).
  useEffect(() => {
    if (repo.kind !== 'cloud') return;
    import('@/lib/firebase')
      .then((m) => m.getFirebase())
      .then((fb) => {
        const id = fb?.auth.app.options.projectId;
        if (id) setConsoleUrl(`https://console.firebase.google.com/project/${id}/authentication/users`);
      })
      .catch(() => {});
  }, [repo]);

  const list = useMemo(() => {
    const q = normalize(query.trim());
    if (!companies || !q) return companies ?? [];
    return companies.filter((c) => {
      const o = owner(c);
      return [c.raisonSociale, c.matriculeFiscal, o?.nom ?? '', o?.email ?? '', ...Object.values(c.members).map((m) => m.email)].some((t) =>
        normalize(t).includes(q),
      );
    });
  }, [companies, query]);

  const totals = useMemo(() => {
    const all = companies ?? [];
    return {
      societes: all.length,
      utilisateurs: new Set(all.flatMap((c) => c.memberIds)).size,
      ecritures: all.reduce((n, c) => n + (c.ecritures ?? 0), 0),
    };
  }, [companies]);

  return (
    <div className="min-h-screen bg-paper">
      <header className="sticky top-0 z-30 flex min-h-16 items-center gap-3 border-b border-line bg-surface px-4 py-3 md:px-7">
        <Logo className="h-8 shrink-0" />
        <span className="hidden h-6 w-px bg-line sm:block" />
        <span className="hidden items-center gap-1.5 rounded-full bg-accent-500/15 px-3 py-1 text-[13px] font-bold text-accent-700 dark:text-accent-500 sm:inline-flex">
          <ShieldCheck className="size-4" /> Administration
        </span>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <Link to="/app" className="btn btn-secondary">
            <ArrowLeft className="size-4" /> Retour <span className="-ml-1 hidden sm:inline">à l’application</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 md:px-7">
        <div className="mb-6">
          <h1 className="text-2xl font-extrabold tracking-tight">Sociétés de la plateforme</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
            <Eye className="size-3.5 shrink-0" /> Ouvrez une société pour consulter ses données. Celles dont vous n’êtes pas membre s’ouvrent en lecture seule.
          </p>
        </div>

        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          <Stat icon={Building2} label="Sociétés" value={totals.societes} />
          <Stat icon={Users} label="Utilisateurs" value={totals.utilisateurs} />
          <Stat icon={FileText} label="Écritures comptées" value={totals.ecritures} />
        </div>

        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
            <label className="relative min-w-56 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <input
                className="input h-9 pl-9"
                placeholder="Société, matricule, e-mail…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Rechercher une société"
              />
            </label>
            {consoleUrl && (
              <a href={consoleUrl} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
                Gérer les comptes dans la console Firebase <ExternalLink className="size-3.5" />
              </a>
            )}
          </div>

          {loadError ? (
            <div className="px-6 py-14 text-center">
              <p className="font-semibold text-danger-600">{loadError}</p>
              <button className="btn btn-secondary mt-4" onClick={() => void load()}>
                Réessayer
              </button>
            </div>
          ) : !companies ? (
            <div className="flex justify-center py-14">
              <Spinner className="size-6" />
            </div>
          ) : list.length === 0 ? (
            <p className="px-6 py-14 text-center font-semibold">{query ? 'Aucune société ne correspond.' : 'Aucune société pour le moment.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead>
                  <tr className="text-left text-[13px] font-semibold text-brand-800">
                    <th className="border-b border-line bg-brand-100 px-4 py-2.5">Société</th>
                    <th className="border-b border-line bg-brand-100 px-4 py-2.5">Propriétaire</th>
                    <th className="border-b border-line bg-brand-100 px-4 py-2.5 text-center">Membres</th>
                    <th className="border-b border-line bg-brand-100 px-4 py-2.5">Créée le</th>
                    <th className="border-b border-line bg-brand-100 px-4 py-2.5 text-right">Écritures</th>
                    <th className="border-b border-line bg-brand-100 px-4 py-2.5">Dernière écriture</th>
                    <th className="border-b border-line bg-brand-100 px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {list.map((c) => {
                    const o = owner(c);
                    const invites = Object.keys(c.invites).length;
                    return (
                      <tr key={c.id} className="hover:bg-brand-50/40">
                        <td className="border-b border-line/60 px-4 py-3">
                          <p className="font-semibold">{c.raisonSociale}</p>
                          <p className="font-mono text-xs text-muted">{c.matriculeFiscal || '—'}</p>
                        </td>
                        <td className="border-b border-line/60 px-4 py-3">
                          <p className="font-medium">{o?.nom ?? '—'}</p>
                          <p className="text-xs text-muted">{o?.email ?? ''}</p>
                        </td>
                        <td className="border-b border-line/60 px-4 py-3 text-center">
                          <button className="rounded-full bg-paper px-2.5 py-0.5 font-semibold hover:bg-brand-50" onClick={() => setMembersOf(c)}>
                            {c.memberIds.length}
                          </button>
                          {invites > 0 && <p className="mt-0.5 text-[11px] text-muted">+{invites} invitation{invites > 1 ? 's' : ''}</p>}
                        </td>
                        <td className="num border-b border-line/60 px-4 py-3">{dateOf(c.createdAt)}</td>
                        <td className="num border-b border-line/60 px-4 py-3 text-right font-semibold">{c.ecritures ?? '—'}</td>
                        <td className="num border-b border-line/60 px-4 py-3">{dateOf(c.majLe)}</td>
                        <td className="border-b border-line/60 px-4 py-3">
                          <div className="flex justify-end gap-1.5">
                            <button className="btn btn-primary h-8 px-2.5 text-[13px]" onClick={() => ouvrir(c)} aria-label={`Ouvrir ${c.raisonSociale}`}>
                              <FolderOpen className="size-3.5" /> Ouvrir
                            </button>
                            <button className="btn btn-secondary h-8 px-2.5 text-[13px]" onClick={() => setMembersOf(c)}>
                              <Users className="size-3.5" /> Membres
                            </button>
                            <button className="btn btn-ghost h-8 px-2.5 text-[13px] text-danger-600" onClick={() => setToDelete(c)} title="Supprimer la société">
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p className="mt-3 text-xs text-muted">
          Les écritures sont comptées à partir de cette version : une société plus ancienne affiche « — » ou un nombre partiel jusqu’à ce que ses données
          soient vidées.
        </p>
      </main>

      <MembersDialog company={membersOf} onClose={() => setMembersOf(null)} />

      <DangerConfirm
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title="Supprimer la société ?"
        name={toDelete?.raisonSociale ?? ''}
        confirmLabel="Supprimer définitivement"
        message={
          <>
            <strong>{toDelete?.raisonSociale}</strong>, toutes ses données et ses invitations seront supprimées pour ses{' '}
            {toDelete?.memberIds.length ?? 0} utilisateur{(toDelete?.memberIds.length ?? 0) > 1 ? 's' : ''}. Les comptes de connexion sont conservés.
            {toDelete?.memberIds.includes(user.uid) ? ' Vous êtes membre de cette société.' : ''}
          </>
        }
        onConfirm={async () => {
          if (!toDelete) return;
          await repo.deleteCompany(toDelete);
          setCompanies((l) => (l ?? []).filter((c) => c.id !== toDelete.id));
          toast(`${toDelete.raisonSociale} a été supprimée.`);
        }}
      />
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: number }) {
  return (
    <div className="card flex items-center gap-4 p-4">
      <span className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600">
        <Icon className="size-5" />
      </span>
      <div>
        <p className="text-sm font-semibold text-muted">{label}</p>
        <p className="text-2xl font-extrabold">{value.toLocaleString('fr-FR')}</p>
      </div>
    </div>
  );
}

function MembersDialog({ company, onClose }: { company: AdminCompany | null; onClose: () => void }) {
  const { resetPassword } = useSession();
  const toast = useToast();
  const [sending, setSending] = useState<string | null>(null);

  const send = async (email: string) => {
    setSending(email);
    try {
      await resetPassword(email);
      toast(`Lien de réinitialisation envoyé à ${email}.`);
    } catch (e) {
      toast(errorMessage(e), 'danger');
    } finally {
      setSending(null);
    }
  };

  const members = company ? Object.entries(company.members).sort(([, a], [, b]) => (a.role === b.role ? a.nom.localeCompare(b.nom, 'fr') : a.role === 'proprietaire' ? -1 : 1)) : [];
  const invites = company ? Object.entries(company.invites) : [];

  return (
    <Modal
      open={!!company}
      onClose={onClose}
      title={company ? `Membres — ${company.raisonSociale}` : ''}
      description="Le mot de passe n’est jamais visible : l’utilisateur reçoit un lien pour en choisir un nouveau."
    >
      <ul className="divide-y divide-line rounded-xl border border-line">
        {members.map(([uid, m]) => (
          <li key={uid} className="flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-semibold">
                {m.nom} {m.role === 'proprietaire' && <Badge tone="brand">Propriétaire</Badge>}
              </p>
              <p className="truncate text-xs text-muted">{m.email}</p>
            </div>
            <button className="btn btn-secondary h-8 px-2.5 text-[13px]" disabled={!!sending || !m.email} onClick={() => void send(m.email)}>
              {sending === m.email ? <Spinner /> : <KeyRound className="size-3.5" />} Réinitialiser le mot de passe
            </button>
          </li>
        ))}
        {invites.map(([email, inv]) => (
          <li key={email} className={clsx('flex items-center gap-3 p-3 text-sm')}>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{email}</p>
              <p className="text-xs text-muted">
                Invité le {formatDate(inv.date)} par {inv.par}
              </p>
            </div>
            <Badge tone="warning">En attente</Badge>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
