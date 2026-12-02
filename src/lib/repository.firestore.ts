import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocs,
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
import type { Repository } from './repository';

/**
 * Cloud Firestore data model (security rules: firestore.rules):
 *
 *   companies/{companyId}            company info, exercices, members, pending invites
 *   companies/{companyId}/data/plan  the chart of accounts, one document
 *   companies/{companyId}/data/journaux             journals (ACH, VTE, BQ…)
 *   companies/{companyId}/data/tiers                customers and suppliers
 *   companies/{companyId}/data/ecritures-YYYY-MM    the entries of one month
 *   companies/{companyId}/data/compteurs            last number of each journal per exercice
 *   invitations/{companyId}__{email} lets an invited person find the invitation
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

export function createFirestoreRepository(db: Firestore, user: RepositoryUser): Repository {
  const companyRef = (id: string) => doc(db, 'companies', id);
  const planRef = (id: string) => doc(db, 'companies', id, 'data', 'plan');
  const dataRef = (id: string, name: string) => doc(db, 'companies', id, 'data', name);
  const moisRef = (id: string, mois: string) => dataRef(id, `ecritures-${mois}`);
  const invitationRef = (companyId: string, email: string) => doc(db, 'invitations', invitationId(companyId, email));
  const me = { nom: user.nom, email: emailKey(user.email) };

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
        if (moved && old) {
          const list = remove(old.exists() ? fromStored(old.data().ecritures) : [], ecriture.id);
          tx.set(moisRef(companyId, moved), { ecritures: list, updatedAt: serverTimestamp() });
        }
        const list = upsert(target.exists() ? fromStored(target.data().ecritures) : [], ecriture);
        tx.set(moisRef(companyId, mois), { ecritures: list, updatedAt: serverTimestamp() });
      });
    },

    async deleteEcriture(companyId, ecriture) {
      const mois = moisDe(ecriture.date);
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(moisRef(companyId, mois));
        const list = remove(snap.exists() ? fromStored(snap.data().ecritures) : [], ecriture.id);
        tx.set(moisRef(companyId, mois), { ecritures: list, updatedAt: serverTimestamp() });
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
