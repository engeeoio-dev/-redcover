import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useRedcover } from '../contexts/RedcoverContext';
import { initCapacitorPushNotifications } from '../services/firebase/pushNotificationService';

/**
 * Syncs native Android/iOS status bar, splash screen, and hardware back button
 * when running inside the Capacitor mobile shell. Safe no-op on regular web browsers.
 */
export function useCapacitorNativeLifecycle(): void {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, firebaseUser, addToast } = useRedcover();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void SplashScreen.hide().catch(() => {});
  }, []);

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
      if (canGoBack && location.pathname !== '/' && location.pathname !== '/auth') {
        navigate(-1);
      } else {
        void CapApp.minimizeApp().catch(() => {});
      }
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
