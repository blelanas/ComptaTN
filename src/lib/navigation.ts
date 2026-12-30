import {
  BookOpen,
  Building2,
  Calculator,
  CalendarDays,
  ChartPie,
  Files,
  FileText,
  FileUp,
  House,
  Landmark,
  LayoutList,
  ListTree,
  Lock,
  NotebookTabs,
  Package,
  Percent,
  ReceiptText,
  Repeat,
  Scale,
  Settings,
  ShoppingBag,
  SquarePen,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  /** 'ready' = implemented, 'soon' = placeholder page listing what is coming. */
  status: 'ready' | 'soon';
  description: string;
  /** What the module will contain — shown on the "bientôt" page. */
  upcoming?: string[];
}

const PAGES = {
  accueil: {
    label: 'Accueil',
    path: '/app',
    icon: House,
    status: 'ready',
    description: 'Les actions les plus courantes et les chiffres de la société.',
  },
  saisie: {
    label: 'Saisie de journaux',
    path: '/app/saisie',
    icon: SquarePen,
    status: 'ready',
    description: 'Saisie journal par journal et mois par mois.',
  },
  importJournaux: {
    label: 'Importer des journaux',
    path: '/app/saisie/importer',
    icon: FileUp,
    status: 'ready',
    description: 'Achats, ventes, banque, caisse et OD depuis Excel ou CSV.',
  },
  ecritures: {
    label: 'Liste des écritures',
    path: '/app/saisie/ecritures',
    icon: Files,
    status: 'ready',
    description: 'Toutes les écritures, filtrables et exportables.',
  },
  journaux: {
    label: 'Journaux',
    path: '/app/comptabilite/journaux',
    icon: NotebookTabs,
    status: 'ready',
    description: 'Journaux d’achats, de ventes, de banque, de caisse et d’opérations diverses.',
  },
  comptes: {
    label: 'Plan comptable',
    path: '/app/comptabilite/plan-comptable',
    icon: ListTree,
    status: 'ready',
    description: 'Comptes de la société, basés sur le SCE tunisien.',
  },
  tiers: {
    label: 'Clients et fournisseurs',
    path: '/app/tiers',
    icon: Users,
    status: 'ready',
    description: 'Fiches clients et fournisseurs.',
  },
  ouverture: {
    label: 'Balance d’ouverture',
    path: '/app/comptabilite/balance-ouverture',
    icon: Wallet,
    status: 'ready',
    description: 'Reprise des soldes au début de l’exercice.',
  },
  importBalance: {
    label: 'Importer la balance précédente',
    path: '/app/comptabilite/importer-balance',
    icon: FileUp,
    status: 'ready',
    description: 'La balance de clôture d’une année ouvre l’année suivante.',
  },
  balance: {
    label: 'Balance',
    path: '/app/comptabilite/balance',
    icon: Scale,
    status: 'ready',
    description: 'Balance générale, clients et fournisseurs.',
  },
  grandLivre: {
    label: 'Grand livre',
    path: '/app/comptabilite/grand-livre',
    icon: BookOpen,
    status: 'ready',
    description: 'Détail des mouvements de chaque compte.',
  },
  centralisateur: {
    label: 'Journal centralisateur',
    path: '/app/comptabilite/centralisateur',
    icon: LayoutList,
    status: 'ready',
    description: 'Totaux de chaque journal, mois par mois.',
  },
  parametres: {
    label: 'Paramètres',
    path: '/app/parametres',
    icon: Settings,
    status: 'ready',
    description: 'Société, exercices et utilisateurs.',
  },
  facturesClients: {
    label: 'Factures clients',
    path: '/app/factures',
    icon: ReceiptText,
    status: 'soon',
    description: 'Devis, factures et avoirs clients.',
    upcoming: [
      'Factures numérotées sans trou (FV-2026-0001)',
      'TVA par taux, droit de timbre, net à payer',
      'Facture électronique El Fatoora (TTN)',
    ],
  },
  facturesFournisseurs: {
    label: 'Factures fournisseurs',
    path: '/app/factures/fournisseurs',
    icon: ShoppingBag,
    status: 'soon',
    description: 'Factures d’achat et retenues à la source.',
    upcoming: ['Saisie ou lecture automatique des factures', 'Retenue à la source calculée', 'Échéances de paiement'],
  },
  modeles: {
    label: 'Écritures récurrentes',
    path: '/app/comptabilite/modeles',
    icon: Repeat,
    status: 'soon',
    description: 'Écritures types et abonnements générés chaque mois.',
    upcoming: ['Modèles d’écritures (loyer, salaires, abonnements)', 'Génération mensuelle automatique'],
  },
  documents: {
    label: 'Pièces justificatives',
    path: '/app/documents',
    icon: FileText,
    status: 'soon',
    description: 'Factures et reçus joints aux écritures.',
    upcoming: ['Dépôt de pièces (PDF, photos)', 'Lecture automatique des factures (OCR)', 'Pièces manquantes à réclamer'],
  },
  lettrage: {
    label: 'Lettrage',
    path: '/app/tiers/lettrage',
    icon: Truck,
    status: 'soon',
    description: 'Rapprochement des factures et règlements.',
    upcoming: ['Lettrage automatique', 'Échéancier clients et fournisseurs', 'Relances'],
  },
  banques: {
    label: 'Rapprochement bancaire',
    path: '/app/tresorerie',
    icon: Landmark,
    status: 'soon',
    description: 'Relevés et rapprochement bancaire.',
    upcoming: [
      'Import de relevés CSV avec mémorisation du format de chaque banque',
      'Rapprochement automatique par montant, date et référence',
    ],
  },
  caisse: {
    label: 'Caisse',
    path: '/app/tresorerie/caisse',
    icon: Wallet,
    status: 'soon',
    description: 'Journal de caisse.',
    upcoming: ['Brouillard de caisse', 'Contrôle du solde de caisse'],
  },
  immobilisations: {
    label: 'Immobilisations',
    path: '/app/comptabilite/immobilisations',
    icon: Package,
    status: 'soon',
    description: 'Registre et plan d’amortissement.',
    upcoming: ['Registre des immobilisations', 'Amortissements linéaires et dégressifs', 'Écritures de dotation générées'],
  },
  cloture: {
    label: 'Clôture de l’exercice',
    path: '/app/comptabilite/cloture',
    icon: Lock,
    status: 'soon',
    description: 'Clôture et report à nouveau.',
    upcoming: ['Contrôles avant clôture', 'Écritures de report à nouveau générées', 'Verrouillage de l’exercice clôturé'],
  },
  etats: {
    label: 'États financiers',
    path: '/app/etats-financiers',
    icon: ChartPie,
    status: 'ready',
    description: 'Bilan et état de résultat, modèles SCE.',
  },
  fiscalite: {
    label: 'Déclaration mensuelle',
    path: '/app/fiscalite',
    icon: Percent,
    status: 'soon',
    description: 'TVA, retenue à la source et déclaration mensuelle.',
    upcoming: [
      'Déclaration mensuelle préremplie (TVA, RS, TFP, FOPROLOS)',
      'Certificats de retenue à la source (TEJ)',
      'Taux datés : TVA 19 / 13 / 7 %, timbre fiscal',
    ],
  },
} satisfies Record<string, NavItem>;

export const NAV_ITEMS: NavItem[] = Object.values(PAGES);

export const pageOf = (path: string): NavItem | undefined => NAV_ITEMS.find((p) => p.path === path);

/** Things the menu does without leaving the page. */
export type Commande =
  | 'societes'
  | 'nouvelle-societe'
  | 'quitter'
  | 'rechercher'
  | 'importer'
  | 'calculatrice'
  | 'raccourcis'
  | 'premiers-pas';

export interface MenuEntry {
  label: string;
  /** Link, with its query string if any. */
  to?: string;
  commande?: Commande;
  soon?: boolean;
}

const page = (p: NavItem, label = p.label): MenuEntry => ({ label, to: p.path, soon: p.status === 'soon' });

/** The menu bar: same families as a desktop accounting program. */
export const MENUS: { label: string; items: MenuEntry[] }[] = [
  {
    label: 'Fichier',
    items: [
      { label: 'Ouvrir une société', commande: 'societes' },
      { label: 'Nouvelle société', commande: 'nouvelle-societe' },
      { label: 'Exercices', to: '/app/parametres?onglet=exercices' },
      page(PAGES.parametres, 'Paramètres de la société'),
      { label: 'Fermer la session', commande: 'quitter' },
    ],
  },
  { label: 'Bases', items: [page(PAGES.comptes), page(PAGES.journaux), page(PAGES.tiers), page(PAGES.ouverture), page(PAGES.importBalance)] },
  {
    label: 'Saisies',
    items: [
      page(PAGES.saisie),
      page(PAGES.importJournaux),
      page(PAGES.ecritures),
      page(PAGES.facturesClients),
      page(PAGES.facturesFournisseurs),
      page(PAGES.modeles),
      page(PAGES.documents),
    ],
  },
  {
    label: 'Traitements',
    items: [page(PAGES.lettrage), page(PAGES.banques), page(PAGES.caisse), page(PAGES.immobilisations), page(PAGES.cloture)],
  },
  {
    label: 'Éditions',
    items: [page(PAGES.balance), page(PAGES.grandLivre), page(PAGES.centralisateur), page(PAGES.etats, 'Bilan'), { label: 'État de résultat', to: `${PAGES.etats.path}?etat=resultat` }, page(PAGES.fiscalite)],
  },
  {
    label: 'Outils',
    items: [
      { label: 'Rechercher', commande: 'rechercher' },
      { label: 'Importer un fichier', commande: 'importer' },
      { label: 'Calculatrice', commande: 'calculatrice' },
      { label: 'Équipe et invitations', to: '/app/parametres?onglet=utilisateurs' },
    ],
  },
  {
    label: 'Aide',
    items: [
      { label: 'Raccourcis clavier', commande: 'raccourcis' },
      { label: 'Premiers pas', commande: 'premiers-pas' },
    ],
  },
];

export interface Raccourci {
  label: string;
  icon: LucideIcon;
  to?: string;
  commande?: Commande;
}

/** The left strip: one click to the pages used every day. */
export const RACCOURCIS: Raccourci[] = [
  { label: 'Accueil', icon: House, to: '/app' },
  { label: 'Société', icon: Building2, to: '/app/parametres' },
  { label: 'Exercice', icon: CalendarDays, to: '/app/parametres?onglet=exercices' },
  { label: 'Journaux', icon: NotebookTabs, to: PAGES.journaux.path },
  { label: 'Comptes', icon: ListTree, to: PAGES.comptes.path },
  { label: 'Tiers', icon: Users, to: PAGES.tiers.path },
  { label: 'Saisie', icon: SquarePen, to: PAGES.saisie.path },
  { label: 'Écritures', icon: Files, to: PAGES.ecritures.path },
  { label: 'Grand livre', icon: BookOpen, to: PAGES.grandLivre.path },
  { label: 'Balance', icon: Scale, to: PAGES.balance.path },
  { label: 'États fin.', icon: ChartPie, to: PAGES.etats.path },
  { label: 'Calculette', icon: Calculator, commande: 'calculatrice' },
];

/** Is `to` the page on screen? « Exercice » and « Société » are two tabs of the same page. */
export function estActif(to: string, pathname: string, search: string): boolean {
  const [path, query] = to.split('?');
  if (path !== pathname) return false;
  if (path !== '/app/parametres') return true;
  const onExercices = new URLSearchParams(search).get('onglet') === 'exercices';
  return new URLSearchParams(query).get('onglet') === 'exercices' ? onExercices : !onExercices;
}
