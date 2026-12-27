import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell.js';
import {
  getCurrentSession,
  getSupabaseAuthClient,
  IS_DEV_MOCK_MODE,
  IS_DEV_NO_DB_MODE,
  signOut,
} from './lib/auth.js';
import { AuthPage } from './pages/AuthPage.js';
import { DebateArenaPage } from './pages/DebateArenaPage.js';
import { HomePage } from './pages/HomePage.js';
import { ProfilePage } from './pages/ProfilePage.js';
import { ThinkingReportPage } from './pages/ThinkingReportPage.js';

export const App: React.FC = () => {
  const isLocalBypass = IS_DEV_MOCK_MODE || IS_DEV_NO_DB_MODE;
  const [authenticated, setAuthenticated] = useState<boolean>(false);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(!isLocalBypass);

  useEffect(() => {
    if (isLocalBypass) {
      setCheckingAuth(false);
      return;
    }

    let active = true;
    void getCurrentSession().then((session) => {
      if (!active) return;
      setAuthenticated(Boolean(session));
      setCheckingAuth(false);
    });

    const client = getSupabaseAuthClient();
    const subscription = client?.auth.onAuthStateChange((_event, session) => {
      setAuthenticated(Boolean(session));
    });

    return () => {
      active = false;
      subscription?.data.subscription.unsubscribe();
    };
  }, []);

  const handleSignOut = async () => {
    await signOut();
    setAuthenticated(false);
  };

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#07090e] text-sm text-[#878279]">
        Entering TAFAKKUR…
      </div>
    );
  }

  if (!authenticated) {
    return <AuthPage onEnterDemoMode={() => setAuthenticated(true)} />;
  }

  return (
    <BrowserRouter>
      <AppShell onSignOut={() => void handleSignOut()}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/debates/:id" element={<DebateArenaPage />} />
          <Route path="/debates/:id/report" element={<ThinkingReportPage />} />
          <Route
            path="/profile"
            element={<ProfilePage onAccountDeleted={() => setAuthenticated(false)} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );
};
