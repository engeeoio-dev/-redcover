import { Capacitor } from '@capacitor/core';
import { PushNotifications, Token, ActionPerformed, PushNotificationSchema } from '@capacitor/push-notifications';
import { httpsCallable } from 'firebase/functions';
import { functions } from './firebaseConfig';

const TOKEN_STORAGE_KEY = 'rc_fcm_token';

let listenersBound = false;
let currentNavigate: ((path: string) => void) | null = null;
let currentToast: ((msg: string, type?: 'success' | 'error' | 'info') => void) | null = null;

function sanitizeRoute(rawLink: unknown): string | null {
  if (typeof rawLink !== 'string') return null;
  const trimmed = rawLink.trim();
  if (!trimmed.startsWith('/')) return null;
  return trimmed;
}

export async function initCapacitorPushNotifications(
  uid: string,
  navigate: (path: string) => void,
  addToast: (msg: string, type?: 'success' | 'error' | 'info') => void
): Promise<void> {
  if (!Capacitor.isNativePlatform() || !uid) return;

  currentNavigate = navigate;
  currentToast = addToast;

  try {
    let permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive === 'prompt' || permStatus.receive === 'prompt-with-rationale') {
      permStatus = await PushNotifications.requestPermissions();
    }
    if (permStatus.receive !== 'granted') {
      return;
    }

    if (Capacitor.getPlatform() === 'android') {
      await PushNotifications.createChannel({
        id: 'redcover_alerts',
        name: 'Redcover Alerts',
        description: 'Messages, likes, comments and updates',
        importance: 5,
        visibility: 1,
        sound: 'default',
        vibration: true,
      }).catch(() => {});
    }

    if (!listenersBound) {
      listenersBound = true;

      await PushNotifications.addListener('registration', async (token: Token) => {
        if (!token?.value) return;
        try {
          localStorage.setItem(TOKEN_STORAGE_KEY, token.value);
        } catch {}
        try {
          const registerFn = httpsCallable(functions, 'registerFcmToken');
          await registerFn({ token: token.value, platform: Capacitor.getPlatform() });
        } catch (err) {
          console.warn('FCM token registration skipped:', err);
        }
      });

      await PushNotifications.addListener('registrationError', (err) => {
        console.warn('FCM registration error:', err);
      });

      await PushNotifications.addListener('pushNotificationReceived', (notification: PushNotificationSchema) => {
        const title = notification.title || 'Redcover';
        const body = notification.body || '';
        if (currentToast && (title || body)) {
          currentToast(body ? `${title}: ${body}` : title, 'info');
        }
      });

      await PushNotifications.addListener('pushNotificationActionPerformed', (action: ActionPerformed) => {
        const data = action.notification?.data as Record<string, unknown> | undefined;
        const route = sanitizeRoute(data?.link || data?.route);
        if (route && currentNavigate) {
          currentNavigate(route);
        }
      });
    }

    await PushNotifications.register();
  } catch (err) {
    console.warn('Capacitor push init skipped:', err);
  }
}

export async function unregisterCapacitorPushToken(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  let savedToken = '';
  try {
    savedToken = localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {}
  if (!savedToken) return;
  try {
    const unregisterFn = httpsCallable(functions, 'unregisterFcmToken');
    await unregisterFn({ token: savedToken });
  } catch (err) {
    console.warn('FCM token unregister skipped:', err);
  }
}
