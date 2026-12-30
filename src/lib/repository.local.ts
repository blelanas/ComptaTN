import { sortAccounts, type Account } from '@/features/plan-comptable/accounts';
import { moisDe } from '@/features/saisie/ecritures';
import type { Journal } from '@/features/saisie/journaux';
import { fromStored, remove, upsert, valider, type Compteurs } from '@/features/saisie/stockage';
import type { Tiers } from '@/features/tiers/model';
import { companyCode, exerciceCalendaire, type Company } from '@/features/societes/model';
import { DemoLimitError, type AdminCompany, type Note, type Repository } from './repository';

/** Demo mode: data stays in this browser (localStorage). */

const COMPANIES_KEY = 'raqib.demo.societes.v1';
const planKey = (companyId: string) => `raqib.plan-comptable.v1.${companyId}`;
const dataKey = (companyId: string, name: string) => `raqib.${name}.v1.${companyId}`;
const moisKey = (companyId: string, mois: string) => dataKey(companyId, `ecritures-${mois}`);
export const DEMO_UID = 'demo';

function demoCompany(): Company {
  return {
    id: 'demo',
    code: 'SD',
    raisonSociale: 'Société de démonstration',
    matriculeFiscal: '0000000A/A/M/000',
    activite: 'Commerce de détail',
    adresse: 'Avenue Habib Bourguiba',
    ville: 'Tunis',
    devise: 'TND',
    exercices: [exerciceCalendaire(new Date().getFullYear())],
    ownerId: DEMO_UID,
    memberIds: [DEMO_UID],
    members: { [DEMO_UID]: { nom: 'Compte démo', email: 'demo@raqib.tn', role: 'proprietaire' } },
    invites: {},
  };
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Keeps a copy in memory so the demo still works when storage is blocked. */
const memory = new Map<string, unknown>();

function write(key: string, value: unknown) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable (private mode…): the in-memory copy is used.
  }
}

function get<T>(key: string): T | null {
  return read<T>(key) ?? ((memory.get(key) as T | undefined) ?? null);
}

/** Every stored key of a company: chart, journals, tiers, counters, entries. */
function companyKeys(companyId: string): string[] {
  const suffix = `.v1.${companyId}`;
  const keys = new Set([...memory.keys()].filter((k) => k.startsWith('raqib.') && k.endsWith(suffix)));
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('raqib.') && k.endsWith(suffix)) keys.add(k);
    }
  } catch {
    // Storage unavailable: only the in-memory copy exists.
  }
  return [...keys];
}

function removeKey(key: string) {
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage unavailable.
  }
}

function companies(): Company[] {
  const list = get<Company[]>(COMPANIES_KEY);
  // An empty list is kept: the user deleted every company.
  if (Array.isArray(list)) return list;
  const seeded = [demoCompany()];
  write(COMPANIES_KEY, seeded);
  return seeded;
}

export function createLocalRepository(): Repository {
  return {
    kind: 'demo',

    async listCompanies() {
      return companies();
    },

    async createCompany(info, exercice) {
      const company: Company = {
        ...demoCompany(),
        ...info,
        id: `demo-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        code: companyCode(info.raisonSociale),
        exercices: [exercice],
      };
      write(COMPANIES_KEY, [...companies(), company]);
      return company;
    },

    async updateCompany(companyId, patch) {
      write(
        COMPANIES_KEY,
        companies().map((c) =>
          c.id === companyId
            ? { ...c, ...patch, code: patch.raisonSociale ? companyCode(patch.raisonSociale) : c.code }
            : c,
        ),
      );
    },

    async loadPlan(companyId) {
      const accounts = get<Account[]>(planKey(companyId));
      return Array.isArray(accounts) && accounts.length > 0 ? sortAccounts(accounts) : null;
    },

    async savePlan(companyId, accounts) {
      write(planKey(companyId), accounts);
    },

    async loadJournaux(companyId) {
      const list = get<Journal[]>(dataKey(companyId, 'journaux'));
      return Array.isArray(list) && list.length > 0 ? list : null;
    },

    async saveJournaux(companyId, journaux) {
      write(dataKey(companyId, 'journaux'), journaux);
    },

    async loadTiers(companyId) {
      const list = get<Tiers[]>(dataKey(companyId, 'tiers'));
      return Array.isArray(list) ? list : [];
    },

    async saveTiers(companyId, tiers) {
      write(dataKey(companyId, 'tiers'), tiers);
    },

    async loadNotes(companyId) {
      return get<Record<string, Note>>(dataKey(companyId, 'notes')) ?? {};
    },

    async saveNote(companyId, key, note) {
      const notes = { ...(get<Record<string, Note>>(dataKey(companyId, 'notes')) ?? {}) };
      if (note) notes[key] = note;
      else delete notes[key];
      write(dataKey(companyId, 'notes'), notes);
    },

    async loadEcritures(companyId, mois) {
      return mois.flatMap((m) => fromStored(get(moisKey(companyId, m))));
    },

    async saveEcriture(companyId, ecriture, ancienMois) {
      const mois = moisDe(ecriture.date);
      const moved = ancienMois && ancienMois !== mois ? ancienMois : null;
      // Compute both months before writing, so a refusal changes nothing.
      const old = moved ? remove(fromStored(get(moisKey(companyId, moved))), ecriture.id) : null;
      const target = upsert(fromStored(get(moisKey(companyId, mois))), ecriture);
      if (moved && old) write(moisKey(companyId, moved), old);
      write(moisKey(companyId, mois), target);
    },

    async deleteEcriture(companyId, ecriture) {
      const mois = moisDe(ecriture.date);
      write(moisKey(companyId, mois), remove(fromStored(get(moisKey(companyId, mois))), ecriture.id));
    },

    async validerEcritures(companyId, annee, ecritures, par) {
      const months = [...new Set(ecritures.map((e) => moisDe(e.date)))];
      const compteurs: Compteurs = { ...(get<Compteurs>(dataKey(companyId, 'compteurs')) ?? {}) };
      const byMonth = new Map(months.map((m) => [m, fromStored(get(moisKey(companyId, m)))]));
      const validated = valider(byMonth, compteurs, ecritures, annee, par, new Date().toISOString());
      write(dataKey(companyId, 'compteurs'), compteurs);
      for (const [m, list] of byMonth) write(moisKey(companyId, m), list);
      return validated;
    },

    async resetCompanyData(company) {
      for (const k of companyKeys(company.id)) removeKey(k);
    },

    async deleteCompany(company) {
      for (const k of companyKeys(company.id)) removeKey(k);
      removeKey(`raqib.exercice.${company.id}`);
      write(COMPANIES_KEY, companies().filter((c) => c.id !== company.id));
    },

    // Local mode only runs in development, on the developer's own data.
    async isSuperAdmin() {
      return true;
    },

    async listAllCompanies() {
      return companies().map<AdminCompany>((c) => {
        const months = companyKeys(c.id).filter((k) => k.startsWith('raqib.ecritures-'));
        return {
          ...c,
          createdAt: null,
          ecritures: months.reduce((n, k) => n + fromStored(get(k)).length, 0),
          majLe: null,
        };
      });
    },

    async loadCompany(companyId) {
      return companies().find((c) => c.id === companyId) ?? null;
    },

    async invite() {
      throw new DemoLimitError();
    },
    async cancelInvite() {
      throw new DemoLimitError();
    },
    async removeMember() {
      throw new DemoLimitError();
    },
    async listMyInvitations() {
      return [];
    },
    async acceptInvitation() {
      throw new DemoLimitError();
    },
    async declineInvitation() {
      throw new DemoLimitError();
    },
  };
}
