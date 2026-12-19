import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { AuthProvider, useAuth } from '@/lib/auth';
import { AppShell } from '@/components/layout/AppShell';
import { Button, Card, ShaadiLogo } from '@/components/ui/primitives';

import { LandingPage } from '@/pages/public/LandingPage';
import { LoginPage } from '@/pages/public/LoginPage';
import { InvitePage } from '@/pages/public/InvitePage';
import { CoordinatorLivePage } from '@/pages/coordinator/CoordinatorLivePage';

import { OverviewPage } from '@/pages/app/OverviewPage';
import { GuestsPage } from '@/pages/app/GuestsPage';
import { InvitationsPage } from '@/pages/app/InvitationsPage';
import { RsvpsPage } from '@/pages/app/RsvpsPage';
import { SchedulePage } from '@/pages/app/SchedulePage';
import { SlotsPage } from '@/pages/app/SlotsPage';
import { VenueDesignerPage } from '@/pages/app/VenueDesignerPage';
import { SmartSeatingPage } from '@/pages/app/SmartSeatingPage';
import { CateringPage } from '@/pages/app/CateringPage';
import { CoordinatorsPage } from '@/pages/app/CoordinatorsPage';
import { ReportsPage } from '@/pages/app/ReportsPage';
import { SettingsPage } from '@/pages/app/SettingsPage';

function ProtectedRoute({ children, allowCoordinator = false }: { children: React.ReactNode; allowCoordinator?: boolean }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center">
        <ShaadiLogo />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!allowCoordinator && user.role !== 'organizer') {
    return <Navigate to="/coordinator" replace />;
  }
  return <>{children}</>;
}

function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-4">
      <Card className="max-w-md w-full p-8 text-center">
        <ShaadiLogo compact />
        <h1 className="heading-4 text-[#1C1917] mt-4">404</h1>
        <p className="body-6 text-[#7A7269] mt-2">The page you requested does not exist in ShaadiFlow.</p>
        <Link to="/" className="inline-block mt-6">
          <Button>Return home</Button>
        </Link>
      </Card>
    </div>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/invite/:token" element={<InvitePage />} />

          <Route
            path="/coordinator"
            element={
              <ProtectedRoute allowCoordinator>
                <CoordinatorLivePage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            <Route index element={<OverviewPage />} />
            <Route path="guests" element={<GuestsPage />} />
            <Route path="invitations" element={<InvitationsPage />} />
            <Route path="rsvps" element={<RsvpsPage />} />
            <Route path="schedule" element={<SchedulePage />} />
            <Route path="slots" element={<SlotsPage />} />
            <Route path="venue" element={<VenueDesignerPage />} />
            <Route path="seating" element={<SmartSeatingPage />} />
            <Route path="catering" element={<CateringPage />} />
            <Route path="coordinators" element={<CoordinatorsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </BrowserRouter>
      </AuthProvider>
    </MotionConfig>
  );
}
export default App;
