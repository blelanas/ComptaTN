import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  increment,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import { sortAccounts, type Account } from '@/features/plan-comptable/accounts';
import { moisDe } from '@/features/saisie/ecritures';
import type { Journal } from '@/features/saisie/journaux';
import { fromStored, remove, toStored, upsert, valider, type Compteurs } from '@/features/saisie/stockage';
import type { Tiers } from '@/features/tiers/model';
import {
  companyCode,
  emailKey,
  invitationId,
  todayIso,
  type Company,
  type Invitation,
} from '@/features/societes/model';
import type { AdminCompany, Note, Repository } from './repository';
import { chunk, dataDocNames } from './suppression';

/**
 * Cloud Firestore data model (security rules: firestore.rules):
 *
 *   companies/{companyId}            company info, exercices, members, pending invites
 *   companies/{companyId}/data/plan  the chart of accounts, one document
 *   companies/{companyId}/data/journaux             journals (ACH, VTE, BQ…)
 *   companies/{companyId}/data/tiers                customers and suppliers
 *   companies/{companyId}/data/notes                notes left on the pages
 *   companies/{companyId}/data/ecritures-YYYY-MM    the entries of one month
 *   companies/{companyId}/data/compteurs            last number of each journal per exercice
 *   invitations/{companyId}__{email} lets an invited person find the invitation
 *   config/superAdmins               { uids: [...] } platform administrators, edited in the console only
 *
 * The chart of accounts is a single document so that opening it costs one read
 * (the free plan allows 50 000 reads a day). Entries are grouped by month: a
 * whole exercice costs 12 reads, and a month holds a few thousand entries
 * (1 MiB per document).
 */

export interface RepositoryUser {
  uid: string;
  email: string;
  nom: string;
}

function toCompany(id: string, data: DocumentData): Company {
  return {
    id,
    code: data.code ?? companyCode(data.raisonSociale ?? ''),
    raisonSociale: data.raisonSociale ?? '',
    matriculeFiscal: data.matriculeFiscal ?? '',
    activite: data.activite ?? '',
    adresse: data.adresse ?? '',
    ville: data.ville ?? '',
    devise: 'TND',
    exercices: Array.isArray(data.exercices) ? data.exercices : [],
    ownerId: data.ownerId,
    memberIds: Array.isArray(data.memberIds) ? data.memberIds : [],
    members: data.members ?? {},
    invites: data.invites ?? {},
  };
}

/** Months recorded in stats.mois ('2026-01'...). */
function moisConnus(data: DocumentData): string[] {
  const list = (data.stats ?? {}).mois;
  return Array.isArray(list) ? list.filter((m): m is string => typeof m === 'string' && /^\d{4}-\d{2}$/.test(m)) : [];
}

function isoDate(value: unknown): string | null {
  const ts = value as { toDate?: () => Date } | null | undefined;
  return typeof ts?.toDate === 'function' ? ts.toDate().toISOString() : null;
}

function toAdminCompany(id: string, data: DocumentData): AdminCompany {
  const stats = (data.stats ?? {}) as { ecritures?: unknown; majLe?: unknown };
  return {
    ...toCompany(id, data),
    createdAt: isoDate(data.createdAt),
    ecritures: typeof stats.ecritures === 'number' ? Math.max(0, stats.ecritures) : null,
    majLe: isoDate(stats.majLe),
  };
}

export function createFirestoreRepository(db: Firestore, user: RepositoryUser): Repository {
  const companyRef = (id: string) => doc(db, 'companies', id);
  const planRef = (id: string) => doc(db, 'companies', id, 'data', 'plan');
  const dataRef = (id: string, name: string) => doc(db, 'companies', id, 'data', name);
  const moisRef = (id: string, mois: string) => dataRef(id, `ecritures-${mois}`);
  const invitationRef = (companyId: string, email: string) => doc(db, 'invitations', invitationId(companyId, email));
  const me = { nom: user.nom, email: emailKey(user.email) };

  /** Entry counter shown in the super admin's list (without reading the entries). */
  const statsPatch = (delta: number, mois?: string) => ({
    ...(delta ? { 'stats.ecritures': increment(delta) } : {}),
    // Months that hold entries: lets the super admin delete them without reading the data.
    ...(mois ? { 'stats.mois': arrayUnion(mois) } : {}),
    'stats.majLe': serverTimestamp(),
  });

  /**
   * Deletes the company's data documents. Members list the collection; for the
   * super admin, every possible document name is deleted instead, so that a
   * deletion never depends on reading the data (deleting a missing document is
   * allowed and does nothing).
   */
  const deleteData = async (company: Company, mois: string[] = []) => {
    const names = new Set(dataDocNames(company, mois));
    if (company.memberIds.includes(user.uid)) {
      const snap = await getDocs(collection(db, 'companies', company.id, 'data'));
      for (const d of snap.docs) names.add(d.id);
    }
    for (const part of chunk([...names])) {
      const batch = writeBatch(db);
      for (const name of part) batch.delete(dataRef(company.id, name));
      await batch.commit();
    }
  };

  return {
    kind: 'cloud',

    async listCompanies() {
      const snap = await getDocs(query(collection(db, 'companies'), where('memberIds', 'array-contains', user.uid)));
      return snap.docs
        .map((d) => toCompany(d.id, d.data()))
        .sort((a, b) => a.raisonSociale.localeCompare(b.raisonSociale, 'fr'));
    },

    async createCompany(info, exercice) {
      const ref = doc(collection(db, 'companies'));
      const data = {
        ...info,
        code: companyCode(info.raisonSociale),
        devise: 'TND',
        exercices: [exercice],
        ownerId: user.uid,
        memberIds: [user.uid],
        members: { [user.uid]: { ...me, role: 'proprietaire' } },
        invites: {},
        stats: { ecritures: 0, mois: [] },
        createdAt: serverTimestamp(),
      };
      await setDoc(ref, data);
      return toCompany(ref.id, data);
    },

    async updateCompany(companyId, patch) {
      await updateDoc(companyRef(companyId), {
        ...patch,
        ...(patch.raisonSociale ? { code: companyCode(patch.raisonSociale) } : {}),
        updatedAt: serverTimestamp(),
      });
    },

    async loadPlan(companyId) {
      const snap = await getDoc(planRef(companyId));
      const accounts = snap.exists() ? (snap.data().accounts as Account[] | undefined) : undefined;
      return Array.isArray(accounts) && accounts.length > 0 ? sortAccounts(accounts) : null;
    },

    async savePlan(companyId, accounts) {
      await setDoc(planRef(companyId), {
        accounts: accounts.map(({ numero, libelle, actif, origine }) => ({ numero, libelle, actif, origine })),
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
    },

    async loadJournaux(companyId) {
      const snap = await getDoc(dataRef(companyId, 'journaux'));
      const list = snap.exists() ? (snap.data().journaux as Journal[] | undefined) : undefined;
      return Array.isArray(list) && list.length > 0 ? list : null;
    },

    async saveJournaux(companyId, journaux) {
      await setDoc(dataRef(companyId, 'journaux'), {
        journaux: journaux.map(({ code, libelle, type, contrepartie, actif }) => ({ code, libelle, type, contrepartie, actif })),
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
    },

    async loadTiers(companyId) {
      const snap = await getDoc(dataRef(companyId, 'tiers'));
      const list = snap.exists() ? (snap.data().tiers as Tiers[] | undefined) : undefined;
      return Array.isArray(list) ? list : [];
    },

    async saveTiers(companyId, tiers) {
      await setDoc(dataRef(companyId, 'tiers'), {
        tiers: tiers.map((t) => ({
          id: t.id,
          type: t.type,
          nom: t.nom,
          matriculeFiscal: t.matriculeFiscal,
          adresse: t.adresse,
          ville: t.ville,
          telephone: t.telephone,
          email: t.email,
          delaiPaiement: t.delaiPaiement,
          compte: t.compte,
          actif: t.actif,
        })),
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
    },

    async loadNotes(companyId) {
      const snap = await getDoc(dataRef(companyId, 'notes'));
      return (snap.exists() ? (snap.data().notes as Record<string, Note> | undefined) : undefined) ?? {};
    },

    async saveNote(companyId, key, note) {
      // Merge: two people writing on two pages never erase each other's note.
      await setDoc(
        dataRef(companyId, 'notes'),
        {
          notes: { [key]: note ? { texte: note.texte, par: note.par, le: note.le } : deleteField() },
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    },

    async loadEcritures(companyId, mois) {
      const snaps = await Promise.all(mois.map((m) => getDoc(moisRef(companyId, m))));
      return snaps.flatMap((snap) => (snap.exists() ? fromStored(snap.data().ecritures) : []));
    },

    async saveEcriture(companyId, ecriture, ancienMois) {
      const mois = moisDe(ecriture.date);
      const moved = ancienMois && ancienMois !== mois ? ancienMois : null;
      await runTransaction(db, async (tx) => {
        const target = await tx.get(moisRef(companyId, mois));
        const old = moved ? await tx.get(moisRef(companyId, moved)) : null;
        const before = target.exists() ? fromStored(target.data().ecritures) : [];
        let existed = before.some((e) => e.id === ecriture.id);
        if (moved && old) {
          const oldList = old.exists() ? fromStored(old.data().ecritures) : [];
          existed ||= oldList.some((e) => e.id === ecriture.id);
          tx.set(moisRef(companyId, moved), { ecritures: remove(oldList, ecriture.id), updatedAt: serverTimestamp() });
        }
        tx.set(moisRef(companyId, mois), { ecritures: upsert(before, ecriture), updatedAt: serverTimestamp() });
        tx.update(companyRef(companyId), statsPatch(existed ? 0 : 1, mois));
      });
    },

    async deleteEcriture(companyId, ecriture) {
      const mois = moisDe(ecriture.date);
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(moisRef(companyId, mois));
        const before = snap.exists() ? fromStored(snap.data().ecritures) : [];
        tx.set(moisRef(companyId, mois), { ecritures: remove(before, ecriture.id), updatedAt: serverTimestamp() });
        if (before.some((e) => e.id === ecriture.id)) tx.update(companyRef(companyId), statsPatch(-1));
      });
    },

    async validerEcritures(companyId, annee, ecritures, par) {
      const months = [...new Set(ecritures.map((e) => moisDe(e.date)))];
      return runTransaction(db, async (tx) => {
        const counterSnap = await tx.get(dataRef(companyId, 'compteurs'));
        const monthSnaps = await Promise.all(months.map((m) => tx.get(moisRef(companyId, m))));
        const compteurs: Compteurs = { ...((counterSnap.exists() ? counterSnap.data().compteurs : null) ?? {}) };
        const byMonth = new Map(
          months.map((m, i) => [m, monthSnaps[i].exists() ? fromStored(monthSnaps[i].data().ecritures) : []]),
        );
        const validated = valider(byMonth, compteurs, ecritures, annee, par, new Date().toISOString());
        if (validated.length === 0) return [];
        tx.set(dataRef(companyId, 'compteurs'), { compteurs, updatedAt: serverTimestamp() });
        for (const [m, list] of byMonth) {
          tx.set(moisRef(companyId, m), { ecritures: list.map(toStored), updatedAt: serverTimestamp() });
        }
        return validated;
      });
    },

    async resetCompanyData(company) {
      const snap = await getDoc(companyRef(company.id));
      await deleteData(company, snap.exists() ? moisConnus(snap.data()) : []);
      await updateDoc(companyRef(company.id), { stats: { ecritures: 0, mois: [], majLe: serverTimestamp() } });
    },

    async deleteCompany(company) {
      // Read the company again: the list on screen may be older (new invitations, exercices...).
      const snap = await getDoc(companyRef(company.id));
      if (!snap.exists()) return;
      const current = toCompany(company.id, snap.data());
      await deleteData(current, moisConnus(snap.data()));
      for (const part of chunk(Object.keys(current.invites))) {
        const batch = writeBatch(db);
        for (const email of part) batch.delete(invitationRef(current.id, email));
        await batch.commit();
      }
      // The company goes last: the rules check it to allow the other deletions.
      await deleteDoc(companyRef(current.id));
    },

    async isSuperAdmin() {
      try {
        const snap = await getDoc(doc(db, 'config', 'superAdmins'));
        const uids = snap.exists() ? snap.data().uids : null;
        return Array.isArray(uids) && uids.includes(user.uid);
      } catch {
        // Everyone else is refused by the rules.
        return false;
      }
    },

    async listAllCompanies() {
      const snap = await getDocs(collection(db, 'companies'));
      return snap.docs
        .map((d) => toAdminCompany(d.id, d.data()))
        .sort((a, b) => a.raisonSociale.localeCompare(b.raisonSociale, 'fr'));
    },

    async loadCompany(companyId) {
      const snap = await getDoc(companyRef(companyId));
      return snap.exists() ? toCompany(snap.id, snap.data()) : null;
    },

    async invite(company, email) {
      const key = emailKey(email);
      const batch = writeBatch(db);
      batch.set(invitationRef(company.id, key), {
        companyId: company.id,
        raisonSociale: company.raisonSociale,
        email: key,
        invitedBy: user.uid,
        invitedByName: user.nom,
        createdAt: serverTimestamp(),
      });
      batch.update(companyRef(company.id), new FieldPath('invites', key), { date: todayIso(), par: user.nom });
      await batch.commit();
    },

    async cancelInvite(company, email) {
      const key = emailKey(email);
      const batch = writeBatch(db);
      batch.delete(invitationRef(company.id, key));
      batch.update(companyRef(company.id), new FieldPath('invites', key), deleteField());
      await batch.commit();
    },

    async removeMember(company, uid) {
      await updateDoc(
        companyRef(company.id),
        new FieldPath('members', uid),
        deleteField(),
        'memberIds',
        arrayRemove(uid),
      );
    },

    async listMyInvitations() {
      const snap = await getDocs(query(collection(db, 'invitations'), where('email', '==', me.email)));
      return snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          companyId: data.companyId,
          raisonSociale: data.raisonSociale ?? '',
          email: data.email,
          invitedByName: data.invitedByName ?? '',
        };
      });
    },

    async acceptInvitation(invitation: Invitation) {
      const batch = writeBatch(db);
      batch.update(
        companyRef(invitation.companyId),
        'memberIds',
        arrayUnion(user.uid),
        new FieldPath('members', user.uid),
        { ...me, role: 'membre' },
        new FieldPath('invites', me.email),
        deleteField(),
      );
      batch.delete(doc(db, 'invitations', invitation.id));
      await batch.commit();
    },

    async declineInvitation(invitation: Invitation) {
      const batch = writeBatch(db);
      batch.update(companyRef(invitation.companyId), new FieldPath('invites', me.email), deleteField());
      batch.delete(doc(db, 'invitations', invitation.id));
      await batch.commit();
    },
  };
}
