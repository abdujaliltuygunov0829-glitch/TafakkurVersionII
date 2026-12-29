import { motion, useReducedMotion } from 'motion/react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell.js';
import {
  clearApiCache,
  prefetchHomeData,
  setAuthExpiredHandler,
} from './lib/api/client.js';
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
import { JournalPage } from './pages/JournalPage.js';
import { ProfilePage } from './pages/ProfilePage.js';
import { SettingsPage } from './pages/SettingsPage.js';
import { ThinkingReportPage } from './pages/ThinkingReportPage.js';
import { HollowPurpleIntro } from './visuals/HollowPurpleIntro.js';

export const App: React.FC = () => {
  const prefersReduced = useReducedMotion();
  const isLocalBypass = IS_DEV_MOCK_MODE || IS_DEV_NO_DB_MODE;
  const [authenticated, setAuthenticated] = useState<boolean>(false);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(!isLocalBypass);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(
    null,
  );
  const [introReplay, setIntroReplay] = useState<number>(0);
  const [introCovering, setIntroCovering] = useState<boolean>(false);
  const lastUserIdRef = useRef<string | null>(null);

  const handleRevealChange = useCallback((covering: boolean) => {
    setIntroCovering(covering);
  }, []);

  useEffect(() => {
    setAuthExpiredHandler(() => {
      clearApiCache();
      lastUserIdRef.current = null;
      setSessionExpiredNotice('Your session expired. Please sign in again.');
      setAuthenticated(false);
      void signOut().catch(() => undefined);
    });
    return () => setAuthExpiredHandler(null);
  }, []);

  useEffect(() => {
    if (isLocalBypass) {
      setCheckingAuth(false);
      return;
    }

    let active = true;
    void getCurrentSession().then((session) => {
      if (!active) return;
      const nextUserId = session?.user?.id ?? null;
      if (lastUserIdRef.current && lastUserIdRef.current !== nextUserId) {
        clearApiCache();
      }
      lastUserIdRef.current = nextUserId;
      setAuthenticated(Boolean(session));
      if (session) {
        setSessionExpiredNotice(null);
        prefetchHomeData();
      }
      setCheckingAuth(false);
    });

    const client = getSupabaseAuthClient();
    const subscription = client?.auth.onAuthStateChange((_event, session) => {
      const nextUserId = session?.user?.id ?? null;
      if (lastUserIdRef.current !== nextUserId) {
        clearApiCache();
        lastUserIdRef.current = nextUserId;
      }
      setAuthenticated(Boolean(session));
      if (session) {
        setSessionExpiredNotice(null);
        prefetchHomeData();
      }
    });

    return () => {
      active = false;
      subscription?.data.subscription.unsubscribe();
    };
  }, [isLocalBypass]);

  // Also prefetch in dev bypass modes once authenticated
  useEffect(() => {
    if (authenticated) {
      prefetchHomeData();
    }
  }, [authenticated]);

  const handleSignOut = async () => {
    clearApiCache();
    lastUserIdRef.current = null;
    setSessionExpiredNotice(null);
    await signOut();
    setAuthenticated(false);
  };

  const appContent = checkingAuth ? (
    <div className="flex min-h-screen items-center justify-center bg-[#1d0857] text-sm text-[#cdc5e8]">
      Entering tafakkur…
    </div>
  ) : !authenticated ? (
    <AuthPage
      sessionExpiredNotice={sessionExpiredNotice}
      onEnterDemoMode={() => {
        setSessionExpiredNotice(null);
        setAuthenticated(true);
      }}
    />
  ) : (
    <BrowserRouter>
      <AppShell
        onSignOut={() => void handleSignOut()}
        onReplayIntro={() => setIntroReplay((n) => n + 1)}
      >
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/journal" element={<JournalPage />} />
          <Route path="/debates/:id" element={<DebateArenaPage />} />
          <Route path="/debates/:id/report" element={<ThinkingReportPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route
            path="/settings"
            element={
              <SettingsPage
                onAccountDeleted={() => setAuthenticated(false)}
                onSignOut={() => void handleSignOut()}
              />
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
    </BrowserRouter>
  );

  return (
    <>
      <HollowPurpleIntro
        replayToken={introReplay}
        onRevealChange={handleRevealChange}
      />
      <motion.div
        animate={
          prefersReduced || !introCovering
            ? { scale: 1, opacity: 1 }
            : { scale: 1.018, opacity: 0.9 }
        }
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        className="min-h-screen origin-center"
      >
        {appContent}
      </motion.div>
    </>
  );
};
