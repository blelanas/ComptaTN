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
import { moisDe, moisDeExercice } from '@/features/saisie/ecritures';
import type { Journal } from '@/features/saisie/journaux';
import { fromStored, Livres, type BalancePrecedente, type ExerciceRef, type ImportRecord, type Numeros } from '@/features/saisie/stockage';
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
 *   companies/{companyId}/data/numeros              piece numbers in use, per exercice and journal
 *   companies/{companyId}/data/imports              files imported (to cancel a whole import)
 *   companies/{companyId}/data/precedente-YYYY-MM   closing balance imported for the year before the exercice that starts in YYYY-MM
 *   companies/{companyId}/data/compteurs            old validation counters, no longer used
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
  const statsPatch = (delta: number, mois: string[]) => ({
    ...(delta ? { 'stats.ecritures': increment(delta) } : {}),
    // Months that hold entries: lets the super admin delete them without reading the data.
    ...(mois.length ? { 'stats.mois': arrayUnion(...mois) } : {}),
    'stats.majLe': serverTimestamp(),
  });

  /** Reads what the change needs, applies it, and writes what it touched: everything or nothing. */
  const transaction = <T>(
    companyId: string,
    lu: { exercices: ExerciceRef[]; mois?: string[]; imports?: boolean },
    run: (livres: Livres) => T,
  ): Promise<T> =>
    runTransaction(db, async (tx) => {
      const [numSnap, impSnap] = await Promise.all([
        tx.get(dataRef(companyId, 'numeros')),
        lu.imports ? tx.get(dataRef(companyId, 'imports')) : null,
      ]);
      const numeros = structuredClone(((numSnap.exists() ? numSnap.data().exercices : null) ?? {}) as Numeros);
      const mois = Livres.moisALire(numeros, lu.exercices, lu.mois ?? []);
      const snaps = await Promise.all(mois.map((m) => tx.get(moisRef(companyId, m))));
      const livres = new Livres(
        new Map(mois.map((m, i) => [m, snaps[i].exists() ? fromStored(snaps[i].data()?.ecritures) : []])),
        numeros,
        impSnap?.exists() ? ((impSnap.data().imports as ImportRecord[] | undefined) ?? []) : [],
      );
      const result = run(livres);
      livres.verifierTaille();
      for (const m of livres.modifies) {
        tx.set(moisRef(companyId, m), { ecritures: livres.mois.get(m) ?? [], updatedAt: serverTimestamp() });
      }
      if (livres.numerosModifies) tx.set(dataRef(companyId, 'numeros'), { exercices: livres.numeros, updatedAt: serverTimestamp() });
      if (livres.importsModifies) tx.set(dataRef(companyId, 'imports'), { imports: livres.imports, updatedAt: serverTimestamp() });
      for (const [mois, balance] of livres.balances) {
        const ref = dataRef(companyId, `precedente-${mois}`);
        if (balance) tx.set(ref, { ...balance, updatedAt: serverTimestamp() });
        else tx.delete(ref);
      }
      if (livres.modifies.size) tx.update(companyRef(companyId), statsPatch(livres.delta, [...livres.modifies]));
      return result;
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

    saveEcriture(companyId, exercice, ecriture, { ancienMois, impose, validerPar } = {}) {
      const mois = [moisDe(ecriture.date), ...(ancienMois ? [ancienMois] : [])];
      const valider = validerPar === undefined ? undefined : { par: validerPar, le: new Date().toISOString() };
      return transaction(companyId, { exercices: [exercice], mois }, (l) => l.enregistrer(ecriture, exercice, { ancienMois, impose, valider }));
    },

    deleteEcriture(companyId, exercice, ecriture) {
      const mois = moisDe(ecriture.date);
      return transaction(companyId, { exercices: [exercice], mois: [mois] }, (l) => l.supprimer(ecriture.id, mois, exercice));
    },

    validerEcritures(companyId, exercice, ecritures, par) {
      const mois = ecritures.map((e) => moisDe(e.date));
      return transaction(companyId, { exercices: [exercice], mois }, (l) => l.valider(ecritures, exercice, par, new Date().toISOString()));
    },

    reimputer(companyId, exercice, demande) {
      // Every month: a line may already be moved by a correcting entry of another month.
      return transaction(companyId, { exercices: [exercice], mois: moisDeExercice(exercice) }, (l) => l.reimputer(demande, exercice));
    },

    importer(companyId, exercices, lot) {
      const mois = [...lot.ecritures.map((e) => moisDe(e.date)), ...(lot.ouverture ? moisDeExercice(exercices[0]) : [])];
      return transaction(companyId, { exercices, mois, imports: true }, (l) => l.importer(lot, exercices));
    },

    async loadImports(companyId) {
      const snap = await getDoc(dataRef(companyId, 'imports'));
      return (snap.exists() ? (snap.data().imports as ImportRecord[] | undefined) : undefined) ?? [];
    },

    annulerImport(companyId, exercices, importId) {
      // Every month of its exercices: an imported draft may have been moved to another date.
      return transaction(companyId, { exercices, mois: exercices.flatMap(moisDeExercice), imports: true }, (l) => l.annulerImport(importId, exercices));
    },

    async loadBalancePrecedente(companyId, debut) {
      const snap = await getDoc(dataRef(companyId, `precedente-${moisDe(debut)}`));
      if (!snap.exists()) return null;
      const { annee, au, lignes, fichier, importId } = snap.data() as BalancePrecedente;
      return { annee, au, lignes, fichier, importId };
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
