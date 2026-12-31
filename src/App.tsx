import { useEffect } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import LandingPage from '@/pages/LandingPage';
import AuthPage from '@/pages/AuthPage';
import AppShell from '@/layout/AppShell';
import DashboardPage from '@/pages/app/DashboardPage';
import ComingSoonPage from '@/pages/app/ComingSoonPage';
import PlanComptablePage from '@/features/plan-comptable/PlanComptablePage';
import { PlanComptableProvider } from '@/features/plan-comptable/store';
import EcrituresPage from '@/features/saisie/EcrituresPage';
import JournauxPage from '@/features/saisie/JournauxPage';
import SaisiePage from '@/features/saisie/SaisiePage';
import { ComptaProvider } from '@/features/saisie/store';
import TiersPage from '@/features/tiers/TiersPage';
import BalanceOuverturePage from '@/features/consultation/BalanceOuverturePage';
import BalancePage from '@/features/consultation/BalancePage';
import ImportBalancePage from '@/features/imports/ImportBalancePage';
import ImportJournauxPage from '@/features/imports/ImportJournauxPage';
import EtatsPage from '@/features/etats/EtatsPage';
import CentralisateurPage from '@/features/consultation/CentralisateurPage';
import GrandLivrePage from '@/features/consultation/GrandLivrePage';
import AdminPage from '@/features/admin/AdminPage';
import OnboardingPage from '@/features/societes/OnboardingPage';
import SettingsPage from '@/features/societes/SettingsPage';
import { NAV_ITEMS } from '@/lib/navigation';
import { CompanyProvider } from '@/lib/company';
import { RequireSession, SessionLayout, useSession } from '@/lib/session';

/**
 * /demo: old links. The public demo is gone; the local (browser-only) mode
 * remains for development when Firebase is not configured.
 */
function StartDemo() {
  const { state, cloud, startDemo } = useSession();
  const navigate = useNavigate();
  useEffect(() => {
    if (cloud === 'checking') return;
    if (cloud !== 'absent') {
      navigate(state.status === 'signed-in' ? '/app' : '/connexion', { replace: true });
      return;
    }
    startDemo();
    navigate('/app', { replace: true });
  }, [cloud, state.status, startDemo, navigate]);
  return null;
}

export default function App() {
  return (
    <Routes>
      {/* .site: the landing page has its own colours and fonts (src/site.css). */}
      <Route path="/" element={<div className="site"><LandingPage /></div>} />
      <Route element={<SessionLayout />}>
        <Route path="/connexion" element={<AuthPage mode="connexion" />} />
        <Route path="/inscription" element={<AuthPage mode="inscription" />} />
        <Route path="/mot-de-passe-oublie" element={<AuthPage mode="reset" />} />
        <Route path="/demo" element={<StartDemo />} />
        <Route
          path="/admin"
          element={
            <RequireSession>
              <AdminPage />
            </RequireSession>
          }
        />
        <Route
          path="/app"
          element={
            <RequireSession>
              <CompanyProvider onboarding={<OnboardingPage />}>
                <PlanComptableProvider>
                  <ComptaProvider>
                    <AppShell />
                  </ComptaProvider>
                </PlanComptableProvider>
              </CompanyProvider>
            </RequireSession>
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="comptabilite/plan-comptable" element={<PlanComptablePage />} />
          <Route path="comptabilite/journaux" element={<JournauxPage />} />
          <Route path="saisie" element={<SaisiePage />} />
          <Route path="saisie/importer" element={<ImportJournauxPage />} />
          <Route path="saisie/ecritures" element={<EcrituresPage />} />
          <Route path="tiers" element={<TiersPage />} />
          <Route path="comptabilite/centralisateur" element={<CentralisateurPage />} />
          <Route path="comptabilite/grand-livre" element={<GrandLivrePage />} />
          <Route path="comptabilite/balance" element={<BalancePage />} />
          <Route path="comptabilite/balance-ouverture" element={<BalanceOuverturePage />} />
          <Route path="comptabilite/importer-balance" element={<ImportBalancePage />} />
          <Route path="etats-financiers" element={<EtatsPage />} />
          <Route path="parametres" element={<SettingsPage />} />
          {NAV_ITEMS.filter((item) => item.status === 'soon').map((item) => (
            <Route key={item.path} path={item.path.replace(/^\/app\//, '')} element={<ComingSoonPage item={item} />} />
          ))}
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
