import { Capacitor } from '@capacitor/core';
import { PushNotifications, Token, ActionPerformed, PushNotificationSchema } from '@capacitor/push-notifications';
import { httpsCallable } from 'firebase/functions';
import { functions } from './firebaseConfig';

const TOKEN_STORAGE_KEY = 'rc_fcm_token';
const PENDING_ROUTE_KEY = 'rc_pending_push_route';

export interface InAppPushBanner {
  id: string;
  title: string;
  body: string;
  avatar: string;
  link: string;
  type: string;
}

type BannerListener = (banner: InAppPushBanner) => void;
const bannerListeners = new Set<BannerListener>();

let listenersBound = false;
let currentNavigate: ((path: string) => void) | null = null;

function sanitizeRoute(rawLink: unknown): string | null {
  if (typeof rawLink !== 'string') return null;
  const trimmed = rawLink.trim();
  if (!trimmed.startsWith('/')) return null;
  return trimmed;
}

export function subscribeInAppBanner(listener: BannerListener): () => void {
  bannerListeners.add(listener);
  return () => {
    bannerListeners.delete(listener);
  };
}

export function consumePendingPushRoute(): string | null {
  try {
    const route = sessionStorage.getItem(PENDING_ROUTE_KEY);
    if (route) {
      sessionStorage.removeItem(PENDING_ROUTE_KEY);
      return sanitizeRoute(route);
    }
  } catch {}
  return null;
}

export async function initCapacitorPushNotifications(
  uid: string,
  navigate: (path: string) => void,
  _addToast?: (msg: string, type?: 'success' | 'error' | 'info') => void
): Promise<void> {
  if (!Capacitor.isNativePlatform() || !uid) return;

  currentNavigate = navigate;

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
        const data = (notification.data || {}) as Record<string, unknown>;
        const title = notification.title || (typeof data.title === 'string' ? data.title : 'Redcover');
        const body = notification.body || (typeof data.body === 'string' ? data.body : '');
        const avatar = typeof data.avatar === 'string' ? data.avatar : '';
        const chatIdParam = typeof data.chatId === 'string' && data.chatId.trim() ? data.chatId.trim() : '';
        const groupIdParam = typeof data.groupId === 'string' && data.groupId.trim() ? data.groupId.trim() : '';
        const link =
          sanitizeRoute(data.link || data.route) ||
          (chatIdParam ? `/hub/chats?chatId=${encodeURIComponent(chatIdParam)}` : '') ||
          (groupIdParam ? `/hub/groups?groupId=${encodeURIComponent(groupIdParam)}` : '') ||
          '/hub/chats';
        const type = typeof data.type === 'string' ? data.type : 'notification';

        const banner: InAppPushBanner = {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          title,
          body,
          avatar,
          link,
          type,
        };
        bannerListeners.forEach((cb) => cb(banner));
      });

      await PushNotifications.addListener('pushNotificationActionPerformed', (action: ActionPerformed) => {
        const data = (action.notification?.data || {}) as Record<string, unknown>;
        const chatIdParam = typeof data.chatId === 'string' && data.chatId.trim() ? data.chatId.trim() : '';
        const groupIdParam = typeof data.groupId === 'string' && data.groupId.trim() ? data.groupId.trim() : '';
        const route =
          sanitizeRoute(data.link || data.route) ||
          (chatIdParam ? `/hub/chats?chatId=${encodeURIComponent(chatIdParam)}` : '') ||
          (groupIdParam ? `/hub/groups?groupId=${encodeURIComponent(groupIdParam)}` : '');
        if (!route) return;
        if (currentNavigate) {
          currentNavigate(route);
        } else {
          try {
            sessionStorage.setItem(PENDING_ROUTE_KEY, route);
          } catch {}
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
