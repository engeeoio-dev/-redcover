import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebaseConfig';

export interface UserPresenceState {
  state: 'online' | 'offline';
  lastChanged: number;
}

const presenceCache = new Map<string, UserPresenceState>();
const listeners = new Map<string, Set<(presence: UserPresenceState) => void>>();
const presenceUnsubs = new Map<string, () => void>();
const staleTimers = new Map<string, number>();
const HEARTBEAT_MS = 25_000;
const STALE_AFTER_MS = 75_000;

function publish(uid: string, presence: UserPresenceState) {
  presenceCache.set(uid, presence);
  listeners.get(uid)?.forEach((callback) => callback(presence));
}

async function writePresence(uid: string, online: boolean) {
  try {
    await setDoc(doc(db, 'userPresence', uid), {
      uid,
      state: online ? 'online' : 'offline',
      updatedAt: serverTimestamp(),
    }, { merge: true });
  } catch (error) {
    console.warn('Live user presence write failed:', error);
  }
}

/** Keeps presence in a dedicated, rules-protected Firestore document. */
export function initUserPresence(uid: string, showOnlineStatus = true): () => void {
  if (!uid) return () => {};
  const update = () => void writePresence(uid, showOnlineStatus && document.visibilityState === 'visible');
  const markOffline = () => void writePresence(uid, false);
  update();
  const heartbeat = window.setInterval(update, HEARTBEAT_MS);
  document.addEventListener('visibilitychange', update);
  window.addEventListener('pagehide', markOffline);

  return () => {
    window.clearInterval(heartbeat);
    document.removeEventListener('visibilitychange', update);
    window.removeEventListener('pagehide', markOffline);
    markOffline();
  };
}

/** Subscribes to one user's live Firestore presence record. */
export function subscribeUserPresence(uid: string, callback: (presence: UserPresenceState) => void): () => void {
  if (!uid) return () => {};
  if (!listeners.has(uid)) listeners.set(uid, new Set());
  listeners.get(uid)!.add(callback);
  const cached = presenceCache.get(uid);
  if (cached) callback(cached);

  if (!presenceUnsubs.has(uid)) {
    const unsubscribe = onSnapshot(doc(db, 'userPresence', uid), (snapshot) => {
      const data = snapshot.data();
      const lastChanged = typeof data?.updatedAt?.toMillis === 'function' ? data.updatedAt.toMillis() : 0;
      const online = data?.state === 'online' && lastChanged > 0 && Date.now() - lastChanged < STALE_AFTER_MS;
      publish(uid, { state: online ? 'online' : 'offline', lastChanged });

      const existingTimer = staleTimers.get(uid);
      if (existingTimer) window.clearTimeout(existingTimer);
      if (online) {
        staleTimers.set(uid, window.setTimeout(() => {
          const latest = presenceCache.get(uid);
          if (latest?.state === 'online' && Date.now() - latest.lastChanged >= STALE_AFTER_MS) {
            publish(uid, { state: 'offline', lastChanged: latest.lastChanged });
          }
        }, STALE_AFTER_MS));
      }
    }, (error) => {
      console.warn('Live user presence subscription failed:', error);
      publish(uid, { state: 'offline', lastChanged: presenceCache.get(uid)?.lastChanged || 0 });
    });
    presenceUnsubs.set(uid, unsubscribe);
  }

  return () => {
    listeners.get(uid)?.delete(callback);
    if (listeners.get(uid)?.size === 0) {
      listeners.delete(uid);
      presenceUnsubs.get(uid)?.();
      presenceUnsubs.delete(uid);
      const timer = staleTimers.get(uid);
      if (timer) window.clearTimeout(timer);
      staleTimers.delete(uid);
    }
  };
}

export function formatPresenceStatus(
  presence: UserPresenceState | null | undefined,
  _fallbackIsOnline?: boolean,
  showOnlineStatus = true,
): { isOnline: boolean; text: string } {
  if (!showOnlineStatus) return { isOnline: false, text: '' };
  const isOnline = presence?.state === 'online';
  if (isOnline) return { isOnline: true, text: 'Active now' };
  if (!presence || !Number.isFinite(presence.lastChanged) || presence.lastChanged <= 0) {
    return { isOnline: false, text: 'Activity unavailable' };
  }

  const diffMinutes = Math.floor(Math.max(0, Date.now() - presence.lastChanged) / 60_000);
  if (diffMinutes < 1) return { isOnline: false, text: 'Active just now' };
  if (diffMinutes === 1) return { isOnline: false, text: 'Active 1 minute ago' };
  if (diffMinutes < 60) return { isOnline: false, text: `Active ${diffMinutes} minutes ago` };
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours === 1) return { isOnline: false, text: 'Active 1 hour ago' };
  if (diffHours < 24) return { isOnline: false, text: `Active ${diffHours} hours ago` };
  const diffDays = Math.floor(diffHours / 24);
  return { isOnline: false, text: diffDays === 1 ? 'Active yesterday' : `Active ${diffDays} days ago` };
}

export function canViewerSeeOnlineStatus(
  targetUser: {
    uid?: string;
    showOnlineStatus?: boolean;
    onlineStatusVisibility?: 'everyone' | 'following_friends' | 'friends' | 'nobody';
  } | null | undefined,
  viewerUid: string | null | undefined,
  follows: Array<{ followerId: string; followingId: string }> = [],
  friendships: Array<{ requesterId: string; receiverId: string; status: string }> = []
): boolean {
  if (!targetUser || targetUser.showOnlineStatus === false) return false;
  const targetUid = targetUser.uid || '';
  if (viewerUid && targetUid === viewerUid) return true;
  const vis = targetUser.onlineStatusVisibility || 'everyone';
  if (vis === 'everyone') return true;
  if (vis === 'nobody') return false;
  if (!viewerUid || !targetUid) return false;

  const isAcceptedFriend = friendships.some(
    (f) =>
      f.status === 'accepted' &&
      ((f.requesterId === viewerUid && f.receiverId === targetUid) ||
        (f.requesterId === targetUid && f.receiverId === viewerUid))
  );
  if (vis === 'friends') return isAcceptedFriend;
  const targetFollowsViewer = follows.some(
    (f) => f.followerId === targetUid && f.followingId === viewerUid
  );
  return isAcceptedFriend || targetFollowsViewer;
}
