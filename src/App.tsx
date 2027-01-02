import { motion, useReducedMotion } from 'motion/react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { isSupportedLocale, type Locale } from '../shared/types/domain.js';
import { AppShell } from './components/AppShell.js';
import { SpatialMotionProvider } from './components/SpatialMotion.js';
import {
  I18nProvider,
  LOCALE_STORAGE_KEY,
  useI18n,
} from './i18n/I18nProvider.js';
import {
  apiClient,
  apiSwrCache,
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
import { CommunityPage } from './pages/CommunityPage.js';
import { DebateArenaPage } from './pages/DebateArenaPage.js';
import { DebatePage } from './pages/DebatePage.js';
import { HomePage } from './pages/HomePage.js';
import { JournalPage } from './pages/JournalPage.js';
import { ProfilePage } from './pages/ProfilePage.js';
import { SettingsPage } from './pages/SettingsPage.js';
import { ThinkingReportPage } from './pages/ThinkingReportPage.js';
import { HollowPurpleIntro } from './visuals/HollowPurpleIntro.js';

const AppInner: React.FC<{
  authenticated: boolean;
  checkingAuth: boolean;
  sessionExpiredNotice: string | null;
  introReplay: number;
  introCovering: boolean;
  onRevealChange: (covering: boolean) => void;
  onEnterDemoMode: () => void;
  onSignOut: () => void;
  onAccountDeleted: () => void;
  onReplayIntro: () => void;
}> = ({
  authenticated,
  checkingAuth,
  sessionExpiredNotice,
  introReplay,
  introCovering,
  onRevealChange,
  onEnterDemoMode,
  onSignOut,
  onAccountDeleted,
  onReplayIntro,
}) => {
  const prefersReduced = useReducedMotion();
  const { t } = useI18n();

  const appContent = checkingAuth ? (
    <div className="flex min-h-screen items-center justify-center bg-[#1d0857] text-sm text-[#cdc5e8]">
      {t.app.entering}
    </div>
  ) : !authenticated ? (
    <AuthPage
      sessionExpiredNotice={sessionExpiredNotice}
      onEnterDemoMode={onEnterDemoMode}
    />
  ) : (
    <BrowserRouter>
      <SpatialMotionProvider>
        <AppShell onSignOut={onSignOut} onReplayIntro={onReplayIntro}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/debate" element={<DebatePage />} />
            <Route path="/community" element={<CommunityPage />} />
            <Route path="/journal" element={<JournalPage />} />
            <Route path="/debates/:id" element={<DebateArenaPage />} />
            <Route path="/debates/:id/report" element={<ThinkingReportPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route
              path="/settings"
              element={
                <SettingsPage
                  onAccountDeleted={onAccountDeleted}
                  onSignOut={onSignOut}
                />
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>
      </SpatialMotionProvider>
    </BrowserRouter>
  );

  // CRITICAL position: fixed / Focus Desk Rule:
  // Never keep a persistent transform/scale on any ancestor of <ArgumentComposer />.
  // Only wrap in a scale reveal while HollowPurpleIntro is actively covering the viewport.
  return (
    <>
      <HollowPurpleIntro
        replayToken={introReplay}
        onRevealChange={onRevealChange}
      />
      {introCovering && !prefersReduced ? (
        <motion.div
          animate={{ scale: 1.018, opacity: 0.9 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          className="min-h-screen origin-center"
        >
          {appContent}
        </motion.div>
      ) : (
        <div className="min-h-screen">{appContent}</div>
      )}
    </>
  );
};

export const App: React.FC = () => {
  const isLocalBypass = IS_DEV_MOCK_MODE || IS_DEV_NO_DB_MODE;
  const [authenticated, setAuthenticated] = useState<boolean>(false);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(!isLocalBypass);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(
    null,
  );
  const [introReplay, setIntroReplay] = useState<number>(0);
  const [introCovering, setIntroCovering] = useState<boolean>(false);
  const [hydratedLocale, setHydratedLocale] = useState<Locale | null>(null);
  const lastUserIdRef = useRef<string | null>(null);
  const userPickedLocaleManuallyRef = useRef<boolean>(false);

  const handleRevealChange = useCallback((covering: boolean) => {
    setIntroCovering(covering);
  }, []);

  useEffect(() => {
    setAuthExpiredHandler(() => {
      clearApiCache();
      lastUserIdRef.current = null;
      setSessionExpiredNotice('session_expired');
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

  // Hydrate locale from /api/me on login (if user has not explicitly picked a local override)
  useEffect(() => {
    if (!authenticated) return;
    prefetchHomeData();

    let active = true;
    void apiClient
      .getMe()
      .then((me) => {
        if (!active) return;
        const remoteLocale = me.profile.locale;
        const hasLocalChoice = (() => {
          try {
            return Boolean(window.localStorage.getItem(LOCALE_STORAGE_KEY));
          } catch {
            return false;
          }
        })();
        if (
          remoteLocale &&
          isSupportedLocale(remoteLocale) &&
          !userPickedLocaleManuallyRef.current &&
          (!hasLocalChoice || remoteLocale !== 'en')
        ) {
          setHydratedLocale(remoteLocale);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [authenticated]);

  const handleLocaleChange = useCallback(
    (nextLocale: Locale, persistRemote: boolean) => {
      userPickedLocaleManuallyRef.current = true;
      // Invalidate locale-sensitive API caches immediately
      apiSwrCache.invalidate(['topics_catalog', 'daily_topic', 'debates:']);
      if (authenticated && persistRemote) {
        void apiClient
          .updatePreferences({ locale: nextLocale })
          .catch(() => undefined);
      }
    },
    [authenticated],
  );

  const handleSignOut = async () => {
    clearApiCache();
    lastUserIdRef.current = null;
    setSessionExpiredNotice(null);
    await signOut();
    setAuthenticated(false);
  };

  return (
    <I18nProvider
      onLocaleChange={handleLocaleChange}
      externalLocale={hydratedLocale}
    >
      <AppInner
        authenticated={authenticated}
        checkingAuth={checkingAuth}
        sessionExpiredNotice={sessionExpiredNotice}
        introReplay={introReplay}
        introCovering={introCovering}
        onRevealChange={handleRevealChange}
        onEnterDemoMode={() => {
          setSessionExpiredNotice(null);
          setAuthenticated(true);
        }}
        onSignOut={() => void handleSignOut()}
        onAccountDeleted={() => setAuthenticated(false)}
        onReplayIntro={() => setIntroReplay((n) => n + 1)}
      />
    </I18nProvider>
  );
};
