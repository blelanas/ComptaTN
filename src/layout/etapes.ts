import { referenceAccounts } from '@/features/plan-comptable/accounts';
import { usePlanComptable } from '@/features/plan-comptable/store';
import { useCompta } from '@/features/saisie/store';
import { useCompany } from '@/lib/company';

const REFERENCE = new Map(referenceAccounts().map((a) => [a.numero, a.libelle]));

export interface Etape {
  titre: string;
  texte: string;
  to: string;
  cta: string;
  fait: boolean;
}

/** First steps with a new company: shown on the home page and in Aide → Premiers pas. */
export function useEtapes(): Etape[] {
  const { company } = useCompany();
  const { accounts } = usePlanComptable();
  const { ecritures } = useCompta();
  return [
    {
      titre: 'Complétez la fiche de la société',
      texte: 'Matricule fiscal et adresse : ils apparaîtront sur vos documents.',
      to: '/app/parametres',
      cta: 'Compléter la fiche',
      fait: Boolean(company.matriculeFiscal && company.adresse),
    },
    {
      titre: 'Vérifiez votre plan comptable',
      texte: 'Le plan SCE est déjà installé. Ajoutez vos comptes ou importez votre plan.',
      to: '/app/comptabilite/plan-comptable',
      cta: 'Ouvrir le plan',
      fait:
        accounts.length > 0 &&
        (accounts.length !== REFERENCE.size ||
          accounts.some((a) => a.origine === 'perso' || !a.actif || REFERENCE.get(a.numero) !== a.libelle)),
    },
    {
      titre: 'Saisissez votre première pièce',
      texte: 'Tapez le montant hors taxe, choisissez la TVA : les lignes sont remplies.',
      to: '/app/saisie',
      cta: 'Saisir une pièce',
      fait: ecritures.length > 0 || company.exercices.length > 1,
    },
    {
      titre: 'Invitez votre équipe',
      texte: 'Votre comptable ou vos collaborateurs travaillent sur la même société.',
      to: '/app/parametres?onglet=utilisateurs',
      cta: 'Inviter une personne',
      fait: company.memberIds.length > 1 || Object.keys(company.invites).length > 0,
    },
  ];
}
