# États financiers : quel compte va sur quelle ligne

> **À faire valider par un expert-comptable avant tout usage officiel.**
> L’ordre des lignes et leurs intitulés suivent les modèles du Système Comptable
> des Entreprises (SCE), comparés aux états financiers 2024 publiés par une société
> cotée. Le classement des comptes ci-dessous est notre lecture de ces modèles.
> Il est appliqué par `src/features/etats/rubriques.ts` : modifier les deux ensemble.

Les états se calculent à partir des écritures de l’exercice, jusqu’à la date d’arrêté.
Un compte est classé d’après les premiers chiffres de son numéro ; le numéro le plus
précis l’emporte (755 avant 75).

## Actifs

| Ligne | Comptes |
| --- | --- |
| Immobilisations incorporelles | 20, 21, 231 |
| Moins : amortissements et provisions | 281, 291 |
| Immobilisations corporelles | 22, 23 (sauf 231), 24 |
| Moins : amortissements et provisions | 28 (sauf 281), 29 (sauf 291, 295, 296, 297) |
| Immobilisations financières | 25, 26 |
| Moins : provisions | 295, 296, 297 |
| Autres actifs non courants | 27 |
| Stocks | 31 à 38 |
| Moins : provisions | 39 |
| Clients et comptes rattachés | 41 **débiteur** |
| Moins : provisions | 491 |
| Autres actifs courants | 40 **débiteur** ; 42 à 48 **débiteurs** |
| Moins : provisions | 49 (sauf 491) |
| Placements et autres actifs financiers | 51, 52 |
| Moins : provisions | 59 |
| Liquidités et équivalents de liquidités | 53, 54, 55, 58 **débiteurs** |

## Capitaux propres et passifs

| Ligne | Comptes |
| --- | --- |
| Capital social | 10 |
| Réserves | 11 |
| Autres capitaux propres | 14 |
| Résultats reportés | 12, 13 |
| Résultat de l’exercice | calculé : produits (classe 7) moins charges (classe 6) |
| Emprunts | 16, 17 |
| Autres passifs financiers | 18 |
| Provisions | 15 |
| Fournisseurs et comptes rattachés | 40 **créditeur** |
| Autres passifs courants | 41 **créditeur** ; 42 à 48 **créditeurs** |
| Concours bancaires et autres passifs financiers | 50 ; 53, 54, 55, 58 **créditeurs** |

Chaque compte est placé selon son propre solde : un fournisseur débiteur n’est pas
déduit des autres fournisseurs.

## État de résultat (charges par nature)

| Ligne | Comptes |
| --- | --- |
| Revenus | 70 |
| Autres produits d’exploitation | 73 (sauf 731), 74 |
| Production immobilisée | 72 |
| Variation des stocks des produits finis et des encours | 71 |
| Achats de marchandises consommés | 607, 6037, 6087, 6097 |
| Achats d’approvisionnements consommés | le reste de 60 |
| Charges de personnel | 64 |
| Dotations aux amortissements et aux provisions | 68 (sauf 686), moins 78 (sauf 786) |
| Autres charges d’exploitation | 61, 62, 63, 66, moins 79 |
| Charges financières nettes | 65, 686, moins 755 |
| Produits des placements | 75 (sauf 755), 731, 786 : placements, participations, cessions de valeurs mobilières (756), autres produits financiers (758), reprises financières |
| Autres gains ordinaires | 77, éléments extraordinaires compris |
| Autres pertes ordinaires | 67, éléments extraordinaires compris |
| Impôt sur les bénéfices | 69 |

## Questions pour l’expert-comptable

1. **Compte 13** (résultat de l’exercice non affecté) : compté dans les résultats
   reportés, avec un message qui demande de l’affecter. Est-ce correct ?
2. **Biens en leasing (24)** : dans les immobilisations corporelles. Est-ce correct ?
3. **Échéances à moins d’un an des emprunts** : elles ne passent en passif courant que
   si elles sont enregistrées en classe 50. Faut-il un reclassement automatique ?
4. **Variation des stocks (603)** : un compte 603 sans précision va dans les
   approvisionnements ; 6037 va dans les marchandises. Est-ce correct ?
5. **TVA collectée et TVA déductible** : présentées chacune de leur côté du bilan
   jusqu’à l’écriture de liquidation de la TVA. Est-ce correct ?
6. **Compte 604, 605, 606** (études, matériel, fournitures non stockées) : dans les
   achats d’approvisionnements. Ou plutôt dans les autres charges d’exploitation ?
7. **Compte 58** (virements internes) non soldé : compté dans les liquidités ou les
   concours bancaires, avec un message.
8. **Lignes non affichées** : « Éléments extraordinaires » et « Effets des
   modifications comptables ». Vos clients en ont-ils besoin ?
9. **Éléments extraordinaires** : les comptes 67 et 77 mélangent l’ordinaire et
   l’extraordinaire. Raqib les montre tous dans les gains et pertes ordinaires. Faut-il
   une ligne à part ?
10. **Comptes 756 et 758** : dans les produits des placements. Est-ce correct ?
11. **Résultat repris de l’année précédente** : bénéfice au compte 12110000, perte au
   compte 12180000. Est-ce correct ?

## Présentation

- Colonne de comparaison : la balance de clôture importée ; sinon l’exercice précédent
  s’il est tenu dans Raqib ; sinon, pour le bilan seulement, la balance d’ouverture.
- Les lignes « Moins : … » et « Net » n’apparaissent que s’il y a un amortissement ou
  une provision.
- Pas encore fait : état des flux de trésorerie, notes, choix des lignes par société.

## Colonne de comparaison

Raqib prend, dans cet ordre : la balance de clôture importée, les écritures de l’exercice
précédent, puis la balance d’ouverture (bilan seulement).
