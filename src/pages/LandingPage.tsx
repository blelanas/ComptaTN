import { Link } from 'react-router-dom';
import { Logo } from '@/components/Logo';
import { BOUTONS } from '@/layout/ActionsPanel';
import { ThemeToggle } from '@/lib/theme';

const CONTENEUR = 'mx-auto w-full max-w-[1240px] px-5 sm:px-6';
const TITRE = 'text-balance text-[28px] font-medium leading-[1.18] tracking-tight sm:text-[34px] lg:text-[38px]';
const DUO = 'grid items-center gap-x-[72px] gap-y-10 lg:grid-cols-2';

const EXEMPLE = [
  ['Hors taxe', '1 850,000'],
  ['TVA 19 %', '351,500'],
  ['Timbre', '1,000'],
];

const CABINETS = [
  'Plusieurs sociétés dans un seul compte, on passe de l’une à l’autre en un clic.',
  'Le comptable et l’équipe travaillent sur le même dossier.',
  'Chaque société est privée : seules les personnes invitées y ont accès.',
];

function Essai({ children }: { children: string }) {
  return (
    <Link
      to="/inscription"
      className="inline-flex h-14 items-center self-start rounded-[14px] bg-accent-500 px-7 text-[19px] font-semibold text-brand-950 transition-[filter] hover:brightness-95"
    >
      {children}
    </Link>
  );
}

export default function LandingPage() {
  const lien = 'min-h-11 items-center rounded-[10px] px-3 font-semibold hover:bg-white/10';
  return (
    <div className="bg-paper text-[17px] leading-normal sm:text-[19px]">
      <div className="hero-deep overflow-hidden text-white">
        <header className={`${CONTENEUR} flex flex-wrap items-center gap-1 py-4`}>
          <Link to="/" aria-label="Raqib, accueil" className="mr-auto">
            <Logo inverted />
          </Link>
          <a href="#saisie" className={`${lien} hidden md:flex`}>
            Fonctionnalités
          </a>
          <a href="#cabinets" className={`${lien} hidden md:flex`}>
            Cabinets
          </a>
          <Link to="/connexion" className={`${lien} flex`}>
            Se connecter
          </Link>
          <ThemeToggle onDark className="size-11" />
        </header>

        <section className={`${CONTENEUR} pt-10 sm:pt-[72px]`}>
          <div className="grid items-end gap-x-16 gap-y-6 lg:grid-cols-2">
            <h1 className="text-balance text-[40px] font-medium leading-[1.04] tracking-[-0.03em] sm:text-[56px] xl:text-[72px]">
              La comptabilité tunisienne, simple à tenir.
            </h1>
            <div className="flex flex-col gap-6 pb-2">
              <p className="max-w-[500px] text-white/85 sm:text-[21px]">
                Le menu que vous connaissez, le plan comptable SCE déjà installé, et vos états à jour à chaque pièce validée. En ligne, sur
                ordinateur et téléphone.
              </p>
              <Essai>Essai gratuit</Essai>
            </div>
          </div>
          <div className="mt-12 h-[240px] overflow-hidden rounded-t-[22px] border border-b-0 border-white/25 sm:mt-16 sm:h-[420px] lg:h-[560px]">
            <img
              src="/apercu.webp"
              width={1440}
              height={900}
              alt="La page d’accueil de Raqib : le menu en haut, les raccourcis à gauche et les actions à droite."
              className="h-auto w-full min-w-[720px]"
            />
          </div>
        </section>
      </div>

      <main>
        <section id="saisie" className={`${CONTENEUR} ${DUO} scroll-mt-4 py-16 sm:py-24`}>
          <div>
            <h2 className={TITRE}>Tapez le hors taxe. Choisissez la TVA. C’est écrit.</h2>
            <p className="mt-4 max-w-[500px] text-muted">
              Raqib calcule la TVA et le timbre, puis remplit les lignes au débit et au crédit. Vous relisez et vous validez.
            </p>
          </div>
          <div className="num rounded-3xl bg-surface px-6 py-6 shadow-pop sm:px-[30px]">
            <dl className="divide-y divide-line">
              {EXEMPLE.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 py-3">
                  <dt>{label}</dt>
                  <dd className="font-semibold">{value}</dd>
                </div>
              ))}
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 pt-4">
                <dt className="font-semibold">Total TTC</dt>
                <dd className="font-title text-[26px] font-semibold text-brand-600 sm:text-[32px]">
                  2 202,500 <span className="text-lg">TND</span>
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="bg-surface">
          <div className={`${CONTENEUR} py-16 sm:py-24`}>
            <h2 className={`${TITRE} max-w-[720px]`}>Les mêmes boutons, au même endroit, sur chaque page.</h2>
            <ul className="mt-10 grid grid-cols-3 gap-x-3 gap-y-7 sm:grid-cols-4 lg:grid-cols-8">
              {BOUTONS.map((b) => (
                <li key={b.id} className="flex flex-col items-center gap-3 text-center text-base font-semibold sm:text-[19px]">
                  <span className="tile-icon grid size-[72px] place-items-center rounded-[24px] sm:size-[84px]">
                    <b.icon className="size-8" strokeWidth={1.7} />
                  </span>
                  {b.label}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="cabinets" className="scroll-mt-4 bg-brand-950 text-white">
          <div className={`${CONTENEUR} ${DUO} py-16 sm:py-[88px]`}>
            <div className="flex flex-col gap-6">
              <h2 className={TITRE}>Pour l’entreprise comme pour le cabinet.</h2>
              <Essai>Créer mon compte</Essai>
            </div>
            <ul className="divide-y divide-white/35">
              {CABINETS.map((t) => (
                <li key={t} className="py-[18px]">
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className={`${CONTENEUR} flex flex-wrap items-center justify-between gap-3 py-7 text-base text-muted`}>
        <span>Raqib, logiciel de comptabilité tunisien</span>
        <Link to="/connexion" className="flex min-h-11 items-center font-semibold text-brand-600 underline underline-offset-2">
          Se connecter
        </Link>
      </footer>
    </div>
  );
}
