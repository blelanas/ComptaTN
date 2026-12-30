/** Creates what an import needs (exercices, journals, accounts, tiers), then saves its entries in one go. */
import { useCallback } from 'react';
import type { ImportLine } from '@/features/plan-comptable/accounts';
import { usePlanComptable } from '@/features/plan-comptable/store';
import type { Journal } from '@/features/saisie/journaux';
import type { LotImport } from '@/features/saisie/stockage';
import { useCompta } from '@/features/saisie/store';
import { sortExercices, type Exercice } from '@/features/societes/model';
import { emptyTiers, type TiersType } from '@/features/tiers/model';
import { useCompany } from '@/lib/company';
import { useCurrentUser } from '@/lib/session';

export interface ACreer {
  exercices: Exercice[];
  journaux: Journal[];
  comptes: { numero: string; libelle: string }[];
  tiers: { nom: string; type: TiersType; matricule: string; compte: string }[];
}

/** New accounts under 401 / 411 are suppliers and customers: they get their fiche too. */
export function tiersDesComptes(comptes: ACreer['comptes']): ACreer['tiers'] {
  return comptes.flatMap(({ numero, libelle }) => {
    const type: TiersType | null = numero.endsWith('00000') ? null : numero.startsWith('401') ? 'fournisseur' : numero.startsWith('411') ? 'client' : null;
    return type ? [{ nom: libelle, type, matricule: '', compte: numero }] : [];
  });
}

export const A_RECHARGER = 'mais l’affichage n’a pas pu être mis à jour. Rechargez la page.';

/** Resolves once everything is saved: false when only the refresh of the screen failed. */
export function useEnregistrerImport() {
  const { company, exercice, updateCompany } = useCompany();
  const { repo } = useCurrentUser();
  const plan = usePlanComptable();
  const compta = useCompta();

  return useCallback(
    async (aCreer: ACreer, lot: LotImport): Promise<boolean> => {
      const nouveaux = aCreer.exercices.filter((x) => !company.exercices.some((e) => e.debut === x.debut));
      const exercices = sortExercices([...company.exercices, ...nouveaux]);
      if (nouveaux.length) await updateCompany({ exercices });

      const connus = new Set(plan.accounts.map((a) => a.numero));
      const comptes = new Map([...aCreer.comptes, ...aCreer.tiers.map((t) => ({ numero: t.compte, libelle: t.nom }))].map((c) => [c.numero, c]));
      const lignes: ImportLine[] = [...comptes.values()].filter((c) => !connus.has(c.numero)).map((c, i) => ({ ...c, line: i + 1, status: 'nouveau' }));
      if (lignes.length) plan.importLines(lignes);
      // Also sends what an earlier attempt could not save.
      if (!(await plan.enregistrer())) throw new Error('Le plan comptable n’a pas pu être enregistré. Aucune écriture n’a été importée : réessayez.');

      for (const j of aCreer.journaux) if (!compta.journaux.some((x) => x.code === j.code)) compta.saveJournal(j);
      const fiches = new Set(compta.tiers.map((t) => t.compte));
      compta.addTiersEnLot(
        aCreer.tiers
          .filter((t) => !fiches.has(t.compte))
          .map((t) => ({ compte: t.compte, draft: { ...emptyTiers(t.type), nom: t.nom, matriculeFiscal: t.matricule } })),
      );
      if (!(await compta.enregistrerFiches())) throw new Error('Les fiches n’ont pas pu être enregistrées. Aucune écriture n’a été importée : réessayez.');

      const { du, au } = lot.record;
      const concernes = exercices.filter((x) => x.debut <= au && x.fin >= du);
      await repo.importer(company.id, concernes, lot);
      if (!concernes.some((x) => x.annee === exercice.annee)) return true;
      // Saved from here on: a failed reload is not a failed import.
      return compta.recharger().then(
        () => true,
        () => false,
      );
    },
    [company, exercice, updateCompany, repo, plan, compta],
  );
}
