/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { RedcoverProvider, useRedcover } from './contexts/RedcoverContext';
import { AppLayout } from './components/layout/AppLayout';
import { TOGETHER_SERVERS_ENABLED } from './config/featureFlags';
import { isStudioHost, isStudioPathname } from './config/studio';
import { useCapacitorNativeLifecycle } from './utils/capacitorBridge';

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      const mod = await importer();
      try {
        sessionStorage.removeItem('rc_chunk_reload_at');
      } catch {}
      return mod;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error || '');
      const isChunkError =
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('error loading dynamically imported module');
      if (isChunkError && typeof window !== 'undefined') {
        try {
          const last = Number(sessionStorage.getItem('rc_chunk_reload_at') || 0);
          if (Date.now() - last > 10_000) {
            sessionStorage.setItem('rc_chunk_reload_at', String(Date.now()));
            window.location.reload();
            return new Promise<never>(() => {});
          }
        } catch {}
      }
      throw error;
    }
  });
}

const HomePage = lazyWithRetry(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const ExplorePage = lazyWithRetry(() => import('./pages/ExploreAndSearchPage').then((m) => ({ default: m.ExplorePage })));
const SearchPage = lazyWithRetry(() => import('./pages/ExploreAndSearchPage').then((m) => ({ default: m.SearchPage })));
const BookDetailsPage = lazyWithRetry(() => import('./pages/BookDetailsAndReaderPage').then((m) => ({ default: m.BookDetailsPage })));
const ReaderPage = lazyWithRetry(() => import('./pages/BookDetailsAndReaderPage').then((m) => ({ default: m.ReaderPage })));
const GraphicNovelReaderPage = lazyWithRetry(() => import('./pages/GraphicNovelReaderPage').then((m) => ({ default: m.GraphicNovelReaderPage })));
const GraphicNovelSeriesPage = lazyWithRetry(() => import('./pages/GraphicNovelSeriesPage').then((m) => ({ default: m.GraphicNovelSeriesPage })));
const CoReadingRoomPage = lazyWithRetry(() => import('./pages/CoReadingRoomPage').then((m) => ({ default: m.CoReadingRoomPage })));
const HubPage = lazyWithRetry(() => import('./pages/HubPage').then((m) => ({ default: m.HubPage })));
const CreateBookPage = lazyWithRetry(() => import('./pages/CreateBookPage').then((m) => ({ default: m.CreateBookPage })));
const StudioPage = lazyWithRetry(() => import('./pages/StudioPage').then((m) => ({ default: m.StudioPage })));
const ProfilePage = lazyWithRetry(() => import('./pages/AccountAndAdminPages').then((m) => ({ default: m.ProfilePage })));
const NotificationsPage = lazyWithRetry(() => import('./pages/AccountAndAdminPages').then((m) => ({ default: m.NotificationsPage })));
const SettingsPage = lazyWithRetry(() => import('./pages/AccountAndAdminPages').then((m) => ({ default: m.SettingsPage })));
const AdminPage = lazyWithRetry(() => import('./pages/AccountAndAdminPages').then((m) => ({ default: m.AdminPage })));
const AuthPage = lazyWithRetry(() => import('./pages/AccountAndAdminPages').then((m) => ({ default: m.AuthPage })));
const AnalyticsPage = lazyWithRetry(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const AboutPage = lazyWithRetry(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const ContactPage = lazyWithRetry(() => import('./pages/ContactPage').then((m) => ({ default: m.ContactPage })));
const PrivacyPolicyPage = lazyWithRetry(() => import('./pages/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage })));
const TermsPage = lazyWithRetry(() => import('./pages/TermsPage').then((m) => ({ default: m.TermsPage })));
const CommunityGuidelinesPage = lazyWithRetry(() => import('./pages/CommunityGuidelinesPage').then((m) => ({ default: m.CommunityGuidelinesPage })));
const CopyrightPolicyPage = lazyWithRetry(() => import('./pages/CopyrightPolicyPage').then((m) => ({ default: m.CopyrightPolicyPage })));
const VerifyAgePage = lazyWithRetry(() => import('./pages/VerifyAgePage').then((m) => ({ default: m.VerifyAgePage })));

const AuthLoading: React.FC = () => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#FAFAFB] dark:bg-[#0B0B10]">
    <img
      src="/assets/aistudio/WhatsApp_Image_2026-10-24_at_6.29.36_PM_8a2e5d20.jpeg"
      alt="Redcover"
      className="w-16 h-16 rounded-2xl object-cover shadow-lg animate-pulse"
    />
  </div>
);

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { authInitialized, firebaseUser } = useRedcover();
  const location = useLocation();
  if (!authInitialized) return <AuthLoading />;
  if (!firebaseUser) {
    return (
      <Navigate
        to="/auth"
        replace
        state={{ signInRequired: true, from: `${location.pathname}${location.search}` }}
      />
    );
  }
  return <>{children}</>;
};

const InitialHomeRoute: React.FC = () => <HomePage />;

const RouteContent: React.FC = () => {
  const location = useLocation();
  return (
    <Routes key={location.pathname}>
      <Route path="/" element={<InitialHomeRoute />} />
      <Route path="/explore" element={<ExplorePage />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/privacy" element={<PrivacyPolicyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/community-guidelines" element={<CommunityGuidelinesPage />} />
      <Route path="/copyright" element={<CopyrightPolicyPage />} />
      <Route path="/book/:bookId" element={<BookDetailsPage />} />
      <Route path="/read/:bookId" element={<ReaderPage />} />
      <Route path="/graphic-novel-series/:bookId" element={<GraphicNovelSeriesPage />} />
      <Route path="/graphic-novel/:bookId" element={<GraphicNovelReaderPage />} />
      <Route
        path="/co-reading/:sessionId"
        element={
          <RequireAuth>
            <CoReadingRoomPage />
          </RequireAuth>
        }
      />
      <Route path="/rooms/*" element={<Navigate to="/hub/for-you" replace />} />
      <Route path="/hub/group-rooms" element={<Navigate to="/hub/for-you" replace />} />
      <Route path="/hub" element={<Navigate to="/hub/for-you" replace />} />
      <Route
        path="/hub/servers/*"
        element={
          TOGETHER_SERVERS_ENABLED ? (
            <RequireAuth>
              <HubPage />
            </RequireAuth>
          ) : (
            <Navigate to="/hub/chats" replace />
          )
        }
      />
      <Route
        path="/hub/*"
        element={
          <RequireAuth>
            <HubPage />
          </RequireAuth>
        }
      />
      <Route
        path="/create"
        element={
          <RequireAuth>
            <CreateBookPage />
          </RequireAuth>
        }
      />
      <Route path="/profile/:userId" element={<ProfilePage />} />
      <Route
        path="/notifications"
        element={
          <RequireAuth>
            <NotificationsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/analytics"
        element={
          <RequireAuth>
            <AnalyticsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/settings"
        element={
          <RequireAuth>
            <SettingsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/admin"
        element={
          <RequireAuth>
            <AdminPage />
          </RequireAuth>
        }
      />
      <Route path="/auth" element={<AuthPage />} />
      <Route path="/verify-age" element={<VerifyAgePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

const AppRouter: React.FC = () => {
  const location = useLocation();
  useCapacitorNativeLifecycle();
  const studioRoute = isStudioHost() || isStudioPathname(location.pathname);

  if (studioRoute) {
    return (
      <Suspense fallback={<div className="min-h-[100dvh] flex items-center justify-center bg-[#F9F9FB] dark:bg-[#0D0D11] text-sm text-[#6E6E77]">Loading Redcover Studio…</div>}>
        <StudioPage />
      </Suspense>
    );
  }

  return (
    <AppLayout>
      <Suspense fallback={<div className="min-h-[40vh] flex items-center justify-center text-sm text-[#6E6E77]">Loading Redcover…</div>}>
        <RouteContent />
      </Suspense>
    </AppLayout>
  );
};

export default function App() {
  return (
    <RedcoverProvider>
      <BrowserRouter>
        <AppRouter />
      </BrowserRouter>
    </RedcoverProvider>
  );
}
