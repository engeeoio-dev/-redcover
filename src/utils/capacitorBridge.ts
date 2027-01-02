import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useRedcover } from '../contexts/RedcoverContext';
import { initCapacitorPushNotifications } from '../services/firebase/pushNotificationService';
import { auth } from '../services/firebase/firebaseConfig';

interface SystemBarsPlugin {
  setTheme(options: {
    isDark: boolean;
    statusBarColor: string;
    navigationBarColor: string;
  }): Promise<void>;
  openExternalUrl(options: { url: string }): Promise<void>;
  consumePendingPushRoute(): Promise<{ route?: string }>;
}

const SystemBars = Capacitor.isNativePlatform()
  ? registerPlugin<SystemBarsPlugin>('SystemBars')
  : null;

export async function openUrlInChrome(url: string): Promise<boolean> {
  if (Capacitor.isNativePlatform() && SystemBars) {
    try {
      await SystemBars.openExternalUrl({ url });
      return true;
    } catch {
      // Fall through to window.open if native plugin call fails
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
  return false;
}

/**
 * Syncs native Android/iOS status bar, splash screen, push notifications, and
 * native-grade hardware back button when running inside Capacitor.
 */
export function useCapacitorNativeLifecycle(): void {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, firebaseUser, authInitialized, addToast } = useRedcover();
  const splashHiddenRef = useRef(false);

  // Hold native splash screen until Firebase auth state is resolved so user lands
  // straight on Home (or Auth) with no intermediate "verifying/loading" screens.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (!authInitialized || splashHiddenRef.current) return;
    splashHiddenRef.current = true;
    const timer = setTimeout(() => {
      void SplashScreen.hide({ fadeOutDuration: 180 }).catch(() => {});
    }, 80);
    return () => clearTimeout(timer);
  }, [authInitialized]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !firebaseUser?.uid) return;
    void initCapacitorPushNotifications(
      firebaseUser.uid,
      (path) => navigate(path),
      addToast
    );
    if (SystemBars) {
      void SystemBars.consumePendingPushRoute()
        .then((res) => {
          const route = typeof res?.route === 'string' ? res.route.trim() : '';
          if (route.startsWith('/')) {
            navigate(route);
          }
        })
        .catch(() => {});
    }
    const handlePushRoute = (event: Event) => {
      const custom = event as CustomEvent<{ route?: string }>;
      const route = typeof custom.detail?.route === 'string' ? custom.detail.route.trim() : '';
      if (route.startsWith('/')) {
        navigate(route);
      }
    };
    window.addEventListener('redcover:push-route', handlePushRoute);
    return () => {
      window.removeEventListener('redcover:push-route', handlePushRoute);
    };
  }, [firebaseUser?.uid, navigate, addToast]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const isDark =
      theme === 'aurora-dark' ||
      theme === 'dark' ||
      theme === 'aurora' ||
      document.documentElement.classList.contains('dark');
    const barColor = isDark ? '#0A0A0D' : '#FFFFFF';
    void StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }).catch(() => {});
    void StatusBar.setBackgroundColor({ color: barColor }).catch(() => {});
    if (SystemBars) {
      void SystemBars.setTheme({
        isDark,
        statusBarColor: barColor,
        navigationBarColor: barColor,
      }).catch(() => {});
    }
  }, [theme]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    let disposed = false;

    void CapApp.addListener('backButton', ({ canGoBack }) => {
      // 1. Give open chats, modals, viewers, and dropdowns first chance to close.
      const backEvent = new CustomEvent('redcover:hardware-back', { cancelable: true });
      window.dispatchEvent(backEvent);
      if (backEvent.defaultPrevented) {
        return;
      }

      // 2. If not on Home or Auth, navigate back (or return to Home tab when replace:true was used).
      if (location.pathname !== '/' && location.pathname !== '/auth') {
        if (canGoBack && window.history.length > 1) {
          navigate(-1);
        } else {
          navigate('/', { replace: true });
        }
        return;
      }

      // 3. Already at root Home/Auth with no overlays open -> minimize app cleanly.
      void CapApp.minimizeApp().catch(() => {});
    }).then((handle) => {
      if (disposed) {
        void handle.remove().catch(() => {});
      } else {
        listenerHandle = handle;
      }
    });

    return () => {
      disposed = true;
      if (listenerHandle) {
        void listenerHandle.remove().catch(() => {});
      }
    };
  }, [location.pathname, navigate]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let urlHandle: { remove: () => Promise<void> } | null = null;
    let stateHandle: { remove: () => Promise<void> } | null = null;
    let disposed = false;

    void CapApp.addListener('appUrlOpen', ({ url }) => {
      if (!url || !url.startsWith('redcover://age-verified')) return;
      try {
        const parsed = new URL(url);
        const status = parsed.searchParams.get('status') || '';
        const band = parsed.searchParams.get('band') || '';
        const refreshPromise = auth.currentUser
          ? auth.currentUser.getIdToken(true).catch(() => {})
          : Promise.resolve();
        void refreshPromise.finally(() => {
          window.dispatchEvent(
            new CustomEvent('redcover:age-verified', { detail: { status, band } })
          );
          if (status === 'success' && band) {
            addToast(`Age verified (${band.replace('plus', '+')})!`, 'success');
          }
        });
      } catch {
        window.dispatchEvent(new CustomEvent('redcover:age-verified'));
      }
    }).then((handle) => {
      if (disposed) void handle.remove().catch(() => {});
      else urlHandle = handle;
    });

    void CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      window.dispatchEvent(new CustomEvent('redcover:app-resumed'));
    }).then((handle) => {
      if (disposed) void handle.remove().catch(() => {});
      else stateHandle = handle;
    });

    return () => {
      disposed = true;
      if (urlHandle) void urlHandle.remove().catch(() => {});
      if (stateHandle) void stateHandle.remove().catch(() => {});
    };
  }, [addToast]);
}
