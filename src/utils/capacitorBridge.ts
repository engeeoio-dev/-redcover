import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useRedcover } from '../contexts/RedcoverContext';
import { initCapacitorPushNotifications } from '../services/firebase/pushNotificationService';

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
  }, [firebaseUser?.uid, navigate, addToast]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const isDark = theme === 'aurora-dark' || theme === 'dark' || theme === 'aurora';
    void StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }).catch(() => {});
    void StatusBar.setBackgroundColor({ color: isDark ? '#0B0B10' : '#FFFFFF' }).catch(() => {});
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
}
