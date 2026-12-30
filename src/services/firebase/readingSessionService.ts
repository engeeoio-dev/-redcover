import {
  collection,
  doc,
  addDoc,
  setDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query as fsQuery,
  limit as fsLimit,
  updateDoc,
  deleteDoc,
  runTransaction,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import {
  ref as rtdbRef,
  set as rtdbSet,
  remove as rtdbRemove,
  onDisconnect,
  onValue,
} from 'firebase/database';
import { db, rtdb } from './firebaseConfig';
import {
  Book,
  ReadingInvitation,
  ReadingRemoteRequest,
  ReadingSession,
  UserProfile,
} from '../../models/types';

/**
 * Creates a synchronized reading session and sends an invitation to the invitee.
 */
export async function createReadingSession(
  book: Pick<Book, 'id' | 'title' | 'coverURL' | 'format'>,
  host: UserProfile,
  invitee: UserProfile,
  personalMessage: string = ''
): Promise<{ sessionId: string; invitationId: string }> {
  const sessionId = `rsess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const invitationId = `rinv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const leaseTimeMs = 300000; // 5 minute initial remote lease

  const sessionData: ReadingSession = {
    id: sessionId,
    bookId: book.id,
    bookTitle: book.title,
    bookCover: book.coverURL || '',
    bookFormat: book.format || 'story',
    hostId: host.uid,
    hostName: host.displayName,
    hostAvatar: host.photoURL || '',
    participantId: invitee.uid,
    participantName: invitee.displayName,
    participantAvatar: invitee.photoURL || '',
    status: 'waiting',
    currentChapter: 1,
    currentPage: 1,
    scrollPosition: 0,
    activeControllerId: host.uid,
    activeControllerName: host.displayName,
    controllerLeaseUntil: Date.now() + leaseTimeMs,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const sessionRef = doc(db, 'readingSessions', sessionId);

  // Create reading invitation
  const inviteData: ReadingInvitation = {
    id: invitationId,
    bookId: book.id,
    bookTitle: book.title,
    bookCover: book.coverURL || '',
    inviterId: host.uid,
    inviterName: host.displayName,
    inviterAvatar: host.photoURL || '',
    inviteeId: invitee.uid,
    inviteeName: invitee.displayName,
    personalMessage: personalMessage.trim().slice(0, 300),
    sessionId,
    status: 'pending',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const invitationRef = doc(db, 'readingInvitations', invitationId);
  const batch = writeBatch(db);
  batch.set(sessionRef, { ...sessionData, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(invitationRef, { ...inviteData, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  await batch.commit();

  // Send in-app notification
  const notifId = `notif_${invitationId}`;
  await setDoc(doc(db, 'notifications', notifId), {
    id: notifId,
    recipientId: invitee.uid,
    actorId: host.uid,
    actorName: host.displayName,
    actorAvatar: host.photoURL || '',
    category: 'reading',
    type: 'reading_invite',
    title: 'Shared Reading Invitation',
    body: `${host.displayName} invited you to read "${book.title}" together!`,
    link: `/co-reading/${sessionId}`,
    read: false,
    targetId: invitationId,
    actionState: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  return { sessionId, invitationId };
}

/**
 * Accepts a reading invitation and activates the session.
 */
export async function acceptReadingInvitation(
  invitationId: string,
  sessionId: string,
  user: UserProfile
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'readingInvitations', invitationId), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'readingSessions', sessionId), {
    status: 'active',
    participantId: user.uid,
    participantName: user.displayName,
    participantAvatar: user.photoURL || '',
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

/**
 * Declines a reading invitation.
 */
export async function declineReadingInvitation(invitationId: string): Promise<void> {
  await updateDoc(doc(db, 'readingInvitations', invitationId), {
    status: 'declined',
    updatedAt: serverTimestamp(),
  });
}

/**
 * Updates reading position (pages, chapter, scroll).
 * Strictly enforces that only the current controller can change positions!
 */
export async function updateReadingPosition(
  sessionId: string,
  controllerId: string,
  currentChapter: number,
  currentPage: number,
  scrollPosition: number
): Promise<void> {
  const sessionRef = doc(db, 'readingSessions', sessionId);

  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(sessionRef);
    if (!snap.exists()) throw new Error('Session not found');

    const data = snap.data() as ReadingSession;
    if (data.activeControllerId !== controllerId) {
      throw new Error('Permission denied: You do not currently hold the remote control.');
    }

    transaction.update(sessionRef, {
      currentChapter,
      currentPage,
      scrollPosition,
      updatedAt: serverTimestamp(),
    });
  });
}

/**
 * Non-controller requests the remote control.
 */
export async function requestRemoteControl(
  sessionId: string,
  requester: UserProfile
): Promise<string> {
  const reqId = `rreq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const reqRef = doc(db, 'readingRemoteRequests', reqId);

  const expiresAt = new Date(Date.now() + 60000).toISOString(); // 60s expiration

  await setDoc(reqRef, {
    id: reqId,
    sessionId,
    requesterId: requester.uid,
    requesterName: requester.displayName,
    requesterAvatar: requester.photoURL || '',
    status: 'pending',
    createdAt: serverTimestamp(),
    expiresAt,
  });

  return reqId;
}

/**
 * Current controller approves or rejects a remote request.
 * If approved, transfers remote lease atomically!
 */
export async function respondToRemoteRequest(
  sessionId: string,
  requestId: string,
  approve: boolean,
  newControllerId?: string,
  newControllerName?: string
): Promise<void> {
  const reqRef = doc(db, 'readingRemoteRequests', requestId);
  const sessionRef = doc(db, 'readingSessions', sessionId);

  const batch = writeBatch(db);
  batch.update(reqRef, {
    status: approve ? 'approved' : 'rejected',
  });

  if (approve && newControllerId && newControllerName) {
    batch.update(sessionRef, {
      activeControllerId: newControllerId,
      activeControllerName: newControllerName,
      controllerLeaseUntil: Date.now() + 300000,
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

/**
 * Creates a Co-Reading Server (no book loaded yet — load any book anytime by dropping its RedCode in chat).
 */
export async function createCoReadingServer(
  serverName: string,
  host: UserProfile,
  invitee: UserProfile
): Promise<{ sessionId: string; invitationId: string }> {
  const cleanName = serverName.trim().slice(0, 120) || `${host.displayName}'s Room`;
  return createReadingSession(
    { id: '', title: cleanName, coverURL: '', format: 'story' },
    host,
    invitee,
    `Join my co-reading server "${cleanName}"!`
  );
}

/**
 * Loads / switches the active book inside a co-reading server (resets to Chapter 1 / Page 1).
 */
export async function switchSessionBook(sessionId: string, book: Book): Promise<void> {
  await updateDoc(doc(db, 'readingSessions', sessionId), {
    bookId: book.id,
    bookTitle: (book.title || 'Untitled Book').slice(0, 200),
    bookCover: (book.coverURL || '').slice(0, 5000),
    bookFormat: book.format === 'pdf' ? 'pdf' : 'story',
    currentChapter: 1,
    currentPage: 1,
    scrollPosition: 0,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Deletes all temporary chat messages in a reading session subcollection.
 */
async function deleteSessionMessages(sessionId: string): Promise<void> {
  try {
    const snap = await getDocs(collection(db, 'readingSessions', sessionId, 'messages'));
    if (snap.empty) return;
    const docs = snap.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db);
      docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    console.warn('Could not delete session messages:', err);
  }
}

/**
 * Deletes temporary WebRTC call signaling & ICE candidates for a reading session.
 */
export async function deleteSessionCallData(sessionId: string): Promise<void> {
  try {
    const subCols = ['callerCandidates', 'calleeCandidates'];
    for (const sub of subCols) {
      const snap = await getDocs(collection(db, 'readingSessions', sessionId, 'call', 'signal', sub));
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, 'readingSessions', sessionId, 'call', 'signal')).catch(() => {});
  } catch (err) {
    console.warn('Could not delete call signaling data:', err);
  }
}

/**
 * Deletes a co-reading server completely (Firestore messages + call + doc + RTDB presence/chats).
 */
export async function deleteCoReadingServer(sessionId: string): Promise<void> {
  await Promise.all([deleteSessionMessages(sessionId), deleteSessionCallData(sessionId)]);
  if (rtdb && sessionId) {
    await Promise.all([
      rtdbRemove(rtdbRef(rtdb, `readingSessionChats/${sessionId}`)).catch(() => {}),
      rtdbRemove(rtdbRef(rtdb, `readingSessionPresence/${sessionId}`)).catch(() => {}),
    ]);
  }
  await deleteDoc(doc(db, 'readingSessions', sessionId));
}

/**
 * Ends a shared reading session and cleans up temporary chat, call & presence data.
 */
export async function endReadingSession(sessionId: string): Promise<void> {
  await Promise.all([deleteSessionMessages(sessionId), deleteSessionCallData(sessionId)]);
  await updateDoc(doc(db, 'readingSessions', sessionId), {
    status: 'ended',
    updatedAt: serverTimestamp(),
  });
  if (rtdb && sessionId) {
    await Promise.all([
      rtdbRemove(rtdbRef(rtdb, `readingSessionChats/${sessionId}`)).catch(() => {}),
      rtdbRemove(rtdbRef(rtdb, `readingSessionPresence/${sessionId}`)).catch(() => {}),
    ]);
  }
}

/**
 * Hands off the remote directly to the other participant (host <-> participant).
 */
export async function passRemoteDirectly(
  sessionId: string,
  currentControllerId: string,
  newControllerId: string,
  newControllerName: string
): Promise<void> {
  const sessionRef = doc(db, 'readingSessions', sessionId);
  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(sessionRef);
    if (!snap.exists()) throw new Error('Session not found');
    const data = snap.data() as ReadingSession;
    if (data.activeControllerId !== currentControllerId) {
      throw new Error('You do not hold the remote control.');
    }
    transaction.update(sessionRef, {
      activeControllerId: newControllerId,
      activeControllerName: newControllerName,
      controllerLeaseUntil: Date.now() + 300000,
      updatedAt: serverTimestamp(),
    });
  });
}

export interface ReadingSessionChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt: number;
}

/**
 * Real-time in-session co-reading chat via Firestore subcollection (works on all devices without RTDB rules).
 * Deleted automatically when the server is ended or deleted.
 */
export async function sendReadingSessionChatMessage(
  sessionId: string,
  sender: UserProfile,
  text: string
): Promise<void> {
  const cleanText = text.trim().slice(0, 500);
  if (!cleanText || !sessionId) return;
  await addDoc(collection(db, 'readingSessions', sessionId, 'messages'), {
    senderId: sender.uid,
    senderName: (sender.displayName || 'Reader').slice(0, 80),
    text: cleanText,
    createdAt: Date.now(),
  });
}

export function subscribeReadingSessionChat(
  sessionId: string,
  callback: (messages: ReadingSessionChatMessage[]) => void
): () => void {
  if (!sessionId) {
    callback([]);
    return () => {};
  }
  const chatQuery = fsQuery(
    collection(db, 'readingSessions', sessionId, 'messages'),
    orderBy('createdAt', 'asc'),
    fsLimit(120)
  );
  return onSnapshot(
    chatQuery,
    (snap) => {
      const list: ReadingSessionChatMessage[] = snap.docs.map((d) => {
        const item = d.data();
        return {
          id: d.id,
          senderId: String(item?.senderId || ''),
          senderName: String(item?.senderName || 'Reader'),
          text: String(item?.text || ''),
          createdAt: Number(item?.createdAt || 0),
        };
      });
      callback(list);
    },
    (err) => {
      console.error('Co-reading chat subscription error:', err);
      callback([]);
    }
  );
}

/**
 * Claims remote control when the other participant goes offline / disconnects.
 */
export async function claimAbandonedRemote(
  sessionId: string,
  newControllerId: string,
  newControllerName: string
): Promise<void> {
  const sessionRef = doc(db, 'readingSessions', sessionId);
  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(sessionRef);
    if (!snap.exists()) throw new Error('Session not found');
    const data = snap.data() as ReadingSession;
    if (data.status !== 'active') throw new Error('Session is not active.');
    transaction.update(sessionRef, {
      activeControllerId: newControllerId,
      activeControllerName: newControllerName,
      controllerLeaseUntil: Date.now() + 300000,
      updatedAt: serverTimestamp(),
    });
  });
}

/**
 * Tracks real-time presence inside a co-reading session using RTDB `onDisconnect`.
 * Reports which participant UIDs are currently connected.
 */
export function trackReadingSessionPresence(
  sessionId: string,
  myUid: string,
  onOnlineUidsChange: (onlineUids: Set<string>) => void
): () => void {
  if (!rtdb || !sessionId || !myUid) {
    onOnlineUidsChange(new Set([myUid]));
    return () => {};
  }
  const myPresenceRef = rtdbRef(rtdb, `readingSessionPresence/${sessionId}/${myUid}`);
  const roomPresenceRef = rtdbRef(rtdb, `readingSessionPresence/${sessionId}`);

  // Register automatic cleanup on tab close, crash, or network drop
  void onDisconnect(myPresenceRef)
    .remove()
    .catch(() => {});
  void rtdbSet(myPresenceRef, { online: true, ts: Date.now() }).catch(() => {});

  const unsub = onValue(
    roomPresenceRef,
    (snap) => {
      const online = new Set<string>();
      if (snap.exists() && typeof snap.val() === 'object') {
        Object.keys(snap.val() as Record<string, unknown>).forEach((uid) => online.add(uid));
      }
      onOnlineUidsChange(online);
    },
    () => onOnlineUidsChange(new Set([myUid]))
  );

  return () => {
    unsub();
    void rtdbRemove(myPresenceRef).catch(() => {});
  };
}
