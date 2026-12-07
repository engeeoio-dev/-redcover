import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebaseConfig';
import {
  TogetherServer,
  TogetherServerCapacity,
  TogetherServerInvite,
  TogetherServerMessage,
  TogetherServerProfile,
  TogetherServerRemotePolicy,
  UserProfile,
} from '../../models/types';
import { toIsoString } from './storageService';

const PROFILE_COLLECTION = 'togetherServerProfiles';
const KEY_COLLECTION = 'togetherServerKeys';
const SERVER_COLLECTION = 'togetherServers';
const INVITE_COLLECTION = 'togetherServerInvites';
const PERSONAL_KEY_PATTERN = /^RC-(?:[A-Z0-9][A-Z0-9_-]{1,23}-[A-Z0-9]{6}|[A-Z0-9]{8})$/i;

export async function resolveTogetherServerKey(
  rawKey: string
): Promise<{
  userId: string;
  requiresApprovalForAdds: boolean;
  user: Pick<UserProfile, 'uid' | 'username' | 'displayName' | 'photoURL'>;
}> {
  const keyMatch = rawKey.trim().match(PERSONAL_KEY_PATTERN);
  if (!keyMatch) throw new Error('Enter a complete personal server key.');
  const snapshot = await getDoc(doc(db, KEY_COLLECTION, keyMatch[0].toUpperCase()));
  if (!snapshot.exists()) throw new Error('No user was found for this server key.');
  const userId = String(snapshot.data().userId || '');
  if (!userId) throw new Error('This server key is not linked to a user.');
  const userSnapshot = await getDoc(doc(db, 'users', userId));
  if (!userSnapshot.exists()) throw new Error('The user profile for this server key could not be found.');
  const userData = userSnapshot.data();
  return {
    userId,
    requiresApprovalForAdds: snapshot.data().requireApprovalForAdds === true,
    user: {
      uid: userId,
      username: String(userData.username || ''),
      displayName: String(userData.displayName || 'Redcover user'),
      photoURL: String(userData.photoURL || ''),
    },
  };
}

function randomKey(seed = ''): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
  const cleanSeed = seed
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 18)
    .toUpperCase();
  if (cleanSeed.length >= 2) return `RC-${cleanSeed}-${suffix}`;
  const fallbackBytes = new Uint8Array(8);
  crypto.getRandomValues(fallbackBytes);
  return `RC-${Array.from(fallbackBytes, (byte) => alphabet[byte % alphabet.length]).join('')}`;
}

function mapServer(id: string, value: Record<string, any>): TogetherServer {
  return {
    id,
    name: String(value.name || 'Together Server'),
    ownerId: String(value.ownerId || ''),
    memberIds: Array.isArray(value.memberIds) ? value.memberIds : [],
    pendingInviteeIds: Array.isArray(value.pendingInviteeIds) ? value.pendingInviteeIds : [],
    coAdminIds: Array.isArray(value.coAdminIds) ? value.coAdminIds : [],
    capacity: ([2, 4, 10].includes(value.capacity) ? value.capacity : 2) as TogetherServerCapacity,
    lastMessage: value.lastMessage ? String(value.lastMessage) : undefined,
    lastMessageAt: value.lastMessageAt ? toIsoString(value.lastMessageAt) : undefined,
    currentBookId: value.currentBookId ? String(value.currentBookId) : undefined,
    currentBookCode: value.currentBookCode ? String(value.currentBookCode) : undefined,
    currentBookTitle: value.currentBookTitle ? String(value.currentBookTitle) : undefined,
    currentChapter: Number(value.currentChapter || 1),
    currentPage: Number(value.currentPage || 1),
    remotePolicy: (value.remotePolicy as TogetherServerRemotePolicy) || 'admins',
    remoteHolderId: value.remoteHolderId ? String(value.remoteHolderId) : undefined,
    activeReaderIds: Array.isArray(value.activeReaderIds) ? value.activeReaderIds : [],
    lastMembershipInviteId: value.lastMembershipInviteId
      ? String(value.lastMembershipInviteId)
      : undefined,
    createdAt: toIsoString(value.createdAt),
    updatedAt: toIsoString(value.updatedAt),
  };
}

function mapProfile(uid: string, value: Record<string, any>): TogetherServerProfile {
  return {
    uid,
    inviteKey: String(value.inviteKey || ''),
    requireApprovalForAdds: value.requireApprovalForAdds === true,
    ownedServerIds: Array.isArray(value.ownedServerIds) ? value.ownedServerIds : [],
    lastKeyRotatedAt: value.lastKeyRotatedAt ? toIsoString(value.lastKeyRotatedAt) : '',
  };
}

function mapInvite(id: string, value: Record<string, any>): TogetherServerInvite {
  return {
    id,
    serverId: String(value.serverId || ''),
    serverName: String(value.serverName || 'Together Server'),
    inviterId: String(value.inviterId || ''),
    inviterName: String(value.inviterName || 'Reader'),
    inviteeId: String(value.inviteeId || ''),
    status: value.status || 'pending',
    createdAt: toIsoString(value.createdAt),
    updatedAt: toIsoString(value.updatedAt),
  };
}

export function subscribeTogetherServers(
  uid: string,
  onUpdate: (servers: TogetherServer[]) => void
): () => void {
  let memberServers: TogetherServer[] = [];
  const ownedServers = new Map<string, TogetherServer>();
  const ownedServerUnsubscribers = new Map<string, () => void>();

  const emitMergedServers = () => {
    const merged = new Map<string, TogetherServer>();
    memberServers.forEach((server) => merged.set(server.id, server));
    ownedServers.forEach((server, id) => merged.set(id, server));
    onUpdate(Array.from(merged.values()));
  };

  // Keep owned servers visible even if Firestore rejects the collection list
  // query. Owners can read their own profile and member server documents by ID.
  const unsubscribeProfile = subscribeTogetherServerProfile(uid, (profile) => {
    const ownedIds = new Set(profile?.ownedServerIds || []);
    ownedServerUnsubscribers.forEach((unsubscribe, id) => {
      if (ownedIds.has(id)) return;
      unsubscribe();
      ownedServerUnsubscribers.delete(id);
      ownedServers.delete(id);
    });

    ownedIds.forEach((serverId) => {
      if (ownedServerUnsubscribers.has(serverId)) return;
      const unsubscribe = onSnapshot(
        doc(db, SERVER_COLLECTION, serverId),
        (snapshot) => {
          if (snapshot.exists() && snapshot.data().memberIds?.includes(uid)) {
            ownedServers.set(serverId, mapServer(serverId, snapshot.data()));
          } else {
            ownedServers.delete(serverId);
          }
          emitMergedServers();
        },
        (error) => {
          console.warn(`Could not read owned Together Server ${serverId}:`, error);
          ownedServers.delete(serverId);
          emitMergedServers();
        }
      );
      ownedServerUnsubscribers.set(serverId, unsubscribe);
    });
    emitMergedServers();
  });

  const q = query(collection(db, SERVER_COLLECTION), where('memberIds', 'array-contains', uid));
  const unsubscribeMemberQuery = onSnapshot(q, (snapshot) => {
    memberServers = snapshot.docs.map((serverDoc) => mapServer(serverDoc.id, serverDoc.data()));
    emitMergedServers();
  }, (error) => {
    // Don't erase owned servers when the broader membership query is denied.
    console.error('Together Servers membership query failed; retaining owned servers:', error);
    memberServers = [];
    emitMergedServers();
  });

  return () => {
    unsubscribeMemberQuery();
    unsubscribeProfile();
    ownedServerUnsubscribers.forEach((unsubscribe) => unsubscribe());
    ownedServerUnsubscribers.clear();
  };
}

export function subscribeTogetherServerProfile(
  uid: string,
  onUpdate: (profile: TogetherServerProfile | null) => void
): () => void {
  return onSnapshot(doc(db, PROFILE_COLLECTION, uid), (snapshot) => {
    onUpdate(snapshot.exists() ? mapProfile(uid, snapshot.data()) : null);
  }, (error) => {
    console.error('Together Server profile subscription failed:', error);
    onUpdate(null);
  });
}

export function subscribeTogetherServerInvites(
  uid: string,
  onUpdate: (invites: TogetherServerInvite[]) => void
): () => void {
  const q = query(collection(db, INVITE_COLLECTION), where('inviteeId', '==', uid));
  return onSnapshot(q, (snapshot) => {
    onUpdate(snapshot.docs.map((inviteDoc) => mapInvite(inviteDoc.id, inviteDoc.data())));
  }, (error) => {
    console.error('Together Server invite subscription failed:', error);
    onUpdate([]);
  });
}

export function subscribeServerInvites(
  serverId: string,
  onUpdate: (invites: TogetherServerInvite[]) => void
): () => void {
  const q = query(collection(db, INVITE_COLLECTION), where('serverId', '==', serverId));
  return onSnapshot(q, (snapshot) => {
    onUpdate(
      snapshot.docs
        .map((inviteDoc) => mapInvite(inviteDoc.id, inviteDoc.data()))
        .filter((invite) => invite.status === 'pending')
    );
  }, (error) => {
    console.error('Server invite list subscription failed:', error);
    onUpdate([]);
  });
}

export function subscribeTogetherServerMessages(
  serverId: string,
  onUpdate: (messages: TogetherServerMessage[]) => void
): () => void {
  const q = query(
    collection(db, SERVER_COLLECTION, serverId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  return onSnapshot(q, (snapshot) => {
    const messages = snapshot.docs.map((messageDoc) => {
      const value = messageDoc.data();
      return {
        id: messageDoc.id,
        serverId,
        senderId: String(value.senderId || ''),
        senderName: String(value.senderName || 'Reader'),
        senderAvatar: String(value.senderAvatar || ''),
        text: String(value.text || ''),
        mentionIds: Array.isArray(value.mentionIds) ? value.mentionIds : [],
        createdAt: toIsoString(value.createdAt),
      };
    });
    messages.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    onUpdate(messages.slice(-100));
  }, (error) => {
    console.error('Together Server messages subscription failed:', error);
    onUpdate([]);
  });
}

export async function ensureTogetherServerProfile(uid: string, username = ''): Promise<TogetherServerProfile> {
  const profileRef = doc(db, PROFILE_COLLECTION, uid);
  return runTransaction(db, async (transaction) => {
    const profileSnapshot = await transaction.get(profileRef);
    if (profileSnapshot.exists()) {
      const profile = mapProfile(uid, profileSnapshot.data());
      const currentKeyRef = profile.inviteKey
        ? doc(db, KEY_COLLECTION, profile.inviteKey)
        : null;
      if (currentKeyRef) {
        const keySnapshot = await transaction.get(currentKeyRef);
        if (keySnapshot.exists()) return profile;
      }

      let inviteKey = randomKey(username);
      let keyRef = doc(db, KEY_COLLECTION, inviteKey);
      let keySnapshot = await transaction.get(keyRef);
      while (keySnapshot.exists()) {
        inviteKey = randomKey();
        keyRef = doc(db, KEY_COLLECTION, inviteKey);
        keySnapshot = await transaction.get(keyRef);
      }
      transaction.set(keyRef, {
        userId: uid,
        requireApprovalForAdds: profile.requireApprovalForAdds,
        createdAt: serverTimestamp(),
      });
      transaction.update(profileRef, {
        inviteKey,
        lastKeyRotatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { ...profile, inviteKey, lastKeyRotatedAt: new Date().toISOString() };
    }

    let inviteKey = randomKey(username);
    let keyRef = doc(db, KEY_COLLECTION, inviteKey);
    let keySnapshot = await transaction.get(keyRef);
    while (keySnapshot.exists()) {
      inviteKey = randomKey();
      keyRef = doc(db, KEY_COLLECTION, inviteKey);
      keySnapshot = await transaction.get(keyRef);
    }
    transaction.set(profileRef, {
      uid,
      inviteKey,
      requireApprovalForAdds: false,
      ownedServerIds: [],
      lastKeyRotatedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    transaction.set(keyRef, {
      userId: uid,
      requireApprovalForAdds: false,
      createdAt: serverTimestamp(),
    });
    return {
      uid,
      inviteKey,
      requireApprovalForAdds: false,
      ownedServerIds: [],
      lastKeyRotatedAt: '',
    };
  });
}

export async function createTogetherServer(
  owner: UserProfile,
  name: string,
  capacity: TogetherServerCapacity
): Promise<string> {
  if (![2, 4, 10].includes(capacity)) throw new Error('Choose a server size of 2, 4, or 10.');
  const cleanName = name.trim().slice(0, 60);
  if (!cleanName) throw new Error('Enter a server name.');

  const serverId = `tsrv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const profileRef = doc(db, PROFILE_COLLECTION, owner.uid);
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  await runTransaction(db, async (transaction) => {
    const profileSnapshot = await transaction.get(profileRef);
    if (!profileSnapshot.exists()) throw new Error('Your server key is still being prepared. Try again.');
    const profile = mapProfile(owner.uid, profileSnapshot.data());
    if (profile.ownedServerIds.length >= 3) {
      throw new Error('You can own up to 3 Together Servers.');
    }
    transaction.set(serverRef, {
      id: serverId,
      name: cleanName,
      ownerId: owner.uid,
      memberIds: [owner.uid],
      coAdminIds: [],
      pendingInviteeIds: [],
      capacity,
      lastMessage: 'Server created',
      lastMessageAt: serverTimestamp(),
      currentChapter: 1,
      currentPage: 1,
      remotePolicy: 'admins',
      activeReaderIds: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    transaction.update(profileRef, {
      ownedServerIds: [...profile.ownedServerIds, serverId],
      updatedAt: serverTimestamp(),
    });
  });
  return serverId;
}

export async function setTogetherServerAddApproval(
  uid: string,
  requireApprovalForAdds: boolean
): Promise<void> {
  const profileRef = doc(db, PROFILE_COLLECTION, uid);
  await runTransaction(db, async (transaction) => {
    const profileSnapshot = await transaction.get(profileRef);
    if (!profileSnapshot.exists()) throw new Error('Together Server profile not found.');
    const profile = mapProfile(uid, profileSnapshot.data());
    transaction.update(profileRef, { requireApprovalForAdds, updatedAt: serverTimestamp() });
    transaction.update(doc(db, KEY_COLLECTION, profile.inviteKey), { requireApprovalForAdds });
  });
}

export async function rotateTogetherServerKey(uid: string, username = ''): Promise<TogetherServerProfile> {
  const profileRef = doc(db, PROFILE_COLLECTION, uid);
  return runTransaction(db, async (transaction) => {
    const profileSnapshot = await transaction.get(profileRef);
    if (!profileSnapshot.exists()) throw new Error('Together Server profile not found.');
    const profile = mapProfile(uid, profileSnapshot.data());
    const now = Date.now();
    const waitMs = 14 * 24 * 60 * 60 * 1000;
    const lastRotationMs = Date.parse(profile.lastKeyRotatedAt);
    if (Number.isFinite(lastRotationMs) && now - lastRotationMs < waitMs) {
      const daysLeft = Math.ceil((waitMs - (now - lastRotationMs)) / 86400000);
      throw new Error(`Your key can be changed again in ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`);
    }

    let inviteKey = randomKey(username);
    let newKeyRef = doc(db, KEY_COLLECTION, inviteKey);
    let keySnapshot = await transaction.get(newKeyRef);
    while (keySnapshot.exists()) {
      inviteKey = randomKey();
      newKeyRef = doc(db, KEY_COLLECTION, inviteKey);
      keySnapshot = await transaction.get(newKeyRef);
    }

    transaction.delete(doc(db, KEY_COLLECTION, profile.inviteKey));
    transaction.set(newKeyRef, {
      userId: uid,
      requireApprovalForAdds: profile.requireApprovalForAdds,
      createdAt: serverTimestamp(),
    });
    transaction.update(profileRef, {
      inviteKey,
      lastKeyRotatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ...profile, inviteKey, lastKeyRotatedAt: new Date(now).toISOString() };
  });
}

export async function addMemberByTogetherKey(
  serverId: string,
  actor: UserProfile,
  rawKey: string
): Promise<{ outcome: 'added' | 'requested'; userId: string }> {
  const keyMatch = rawKey.trim().match(PERSONAL_KEY_PATTERN);
  if (!keyMatch) throw new Error('That does not look like a Together Server key.');
  const inviteKey = keyMatch[0].toUpperCase();
  const inviteRef = doc(db, INVITE_COLLECTION, `tsinv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  const profileRef = doc(db, KEY_COLLECTION, inviteKey);
  const result = await runTransaction(db, async (transaction) => {
    const [serverSnapshot, keySnapshot] = await Promise.all([
      transaction.get(serverRef),
      transaction.get(profileRef),
    ]);
    if (!serverSnapshot.exists()) throw new Error('Server not found.');
    if (!keySnapshot.exists()) throw new Error('That server key is invalid or expired.');
    const server = mapServer(serverId, serverSnapshot.data());
    if (server.ownerId !== actor.uid && !server.coAdminIds.includes(actor.uid)) {
      throw new Error('Only the server owner or co-admin can add members.');
    }
    const targetUid = String(keySnapshot.data().userId || '');
    if (!targetUid || targetUid === server.ownerId || server.memberIds.includes(targetUid)) {
      throw new Error('This person is already a member of the server.');
    }
    if (server.pendingInviteeIds.includes(targetUid)) {
      throw new Error('A request for this person is already pending.');
    }
    if (server.memberIds.length >= server.capacity) {
      throw new Error(`This server is full. Remove a member before adding anyone else.`);
    }

    const requiresApproval = keySnapshot.data().requireApprovalForAdds === true;
    const invitation: TogetherServerInvite = {
      id: inviteRef.id,
      serverId,
      serverName: server.name,
      inviterId: actor.uid,
      inviterName: actor.displayName.slice(0, 100),
      inviteeId: targetUid,
      status: requiresApproval ? 'pending' : 'accepted',
      inviteKey,
      requiresApprovalForAdds: requiresApproval,
      createdAt: '',
      updatedAt: '',
    };
    transaction.set(inviteRef, {
      ...invitation,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (requiresApproval) {
      transaction.update(serverRef, {
        pendingInviteeIds: [...server.pendingInviteeIds, targetUid],
        lastMembershipInviteId: inviteRef.id,
        updatedAt: serverTimestamp(),
      });
      const notificationId = `notif_${inviteRef.id}`;
      transaction.set(doc(db, 'notifications', notificationId), {
        id: notificationId,
        recipientId: targetUid,
        actorId: actor.uid,
        actorName: actor.displayName.slice(0, 100),
        actorAvatar: (actor.photoURL || '').slice(0, 5000),
        category: 'groups',
        type: 'together_server_invite',
        title: `Join ${server.name}`,
        body: `${actor.displayName} wants to add you to "${server.name}".`.slice(0, 600),
        link: `/hub/servers?inviteId=${inviteRef.id}`,
        targetId: inviteRef.id,
        actionState: 'pending',
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { outcome: 'requested' as const, userId: targetUid, server };
    }

    transaction.update(serverRef, {
      memberIds: [...server.memberIds, targetUid],
      lastMembershipInviteId: inviteRef.id,
      lastMessage: `${actor.displayName} added a reader`.slice(0, 120),
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { outcome: 'added' as const, userId: targetUid, server };
  });

  return { outcome: result.outcome, userId: result.userId };
}

export async function respondToTogetherServerInvite(
  inviteId: string,
  user: UserProfile,
  accept: boolean
): Promise<void> {
  const inviteRef = doc(db, INVITE_COLLECTION, inviteId);
  await runTransaction(db, async (transaction) => {
    const inviteSnapshot = await transaction.get(inviteRef);
    if (!inviteSnapshot.exists()) throw new Error('This server request is no longer available.');
    const invite = mapInvite(inviteId, inviteSnapshot.data());
    if (invite.inviteeId !== user.uid || invite.status !== 'pending') {
      throw new Error('You cannot respond to this server request.');
    }
    const serverRef = doc(db, SERVER_COLLECTION, invite.serverId);
    const serverSnapshot = await transaction.get(serverRef);
    if (!serverSnapshot.exists()) throw new Error('This server no longer exists.');
    const server = mapServer(invite.serverId, serverSnapshot.data());
    if (accept) {
      if (!server.memberIds.includes(user.uid) && server.memberIds.length >= server.capacity) {
        throw new Error('This server is now full. Ask its admin to make room first.');
      }
      transaction.update(serverRef, {
        memberIds: server.memberIds.includes(user.uid)
          ? server.memberIds
          : [...server.memberIds, user.uid],
        pendingInviteeIds: server.pendingInviteeIds.filter((uid) => uid !== user.uid),
        lastMembershipInviteId: inviteId,
        lastMessage: `${user.displayName} joined the server`.slice(0, 120),
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      transaction.update(serverRef, {
        pendingInviteeIds: server.pendingInviteeIds.filter((uid) => uid !== user.uid),
        lastMembershipInviteId: inviteId,
        updatedAt: serverTimestamp(),
      });
    }
    transaction.update(inviteRef, {
      status: accept ? 'accepted' : 'rejected',
      updatedAt: serverTimestamp(),
    });
  });
}

export async function cancelTogetherServerInvite(
  serverId: string,
  inviteId: string,
  actorId: string
): Promise<void> {
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  const inviteRef = doc(db, INVITE_COLLECTION, inviteId);
  await runTransaction(db, async (transaction) => {
    const [serverSnapshot, inviteSnapshot] = await Promise.all([
      transaction.get(serverRef),
      transaction.get(inviteRef),
    ]);
    if (!serverSnapshot.exists() || !inviteSnapshot.exists()) return;
    const server = mapServer(serverId, serverSnapshot.data());
    const invite = mapInvite(inviteId, inviteSnapshot.data());
    if (
      (server.ownerId !== actorId && !server.coAdminIds.includes(actorId)) ||
      invite.serverId !== serverId ||
      invite.status !== 'pending'
    ) {
      throw new Error('You cannot cancel this server request.');
    }
    transaction.update(inviteRef, { status: 'cancelled', updatedAt: serverTimestamp() });
    transaction.update(serverRef, {
      pendingInviteeIds: server.pendingInviteeIds.filter((uid) => uid !== invite.inviteeId),
      lastMembershipInviteId: inviteId,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function removeTogetherServerMember(
  serverId: string,
  actorId: string,
  memberId: string
): Promise<void> {
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(serverRef);
    if (!snapshot.exists()) throw new Error('Server not found.');
    const server = mapServer(serverId, snapshot.data());
    const isOwner = server.ownerId === actorId;
    const isCoAdmin = server.coAdminIds.includes(actorId);
    if (!isOwner && !isCoAdmin) throw new Error('Only server admins can remove members.');
    if (memberId === server.ownerId) throw new Error('The server owner cannot be removed.');
    if (!isOwner && server.coAdminIds.includes(memberId)) {
      throw new Error('A co-admin cannot remove another co-admin.');
    }
    if (!server.memberIds.includes(memberId)) return;
    transaction.update(serverRef, {
      memberIds: server.memberIds.filter((uid) => uid !== memberId),
      coAdminIds: server.coAdminIds.filter((uid) => uid !== memberId),
      activeReaderIds: server.activeReaderIds.filter((uid) => uid !== memberId),
      ...(server.remoteHolderId === memberId ? { remoteHolderId: '' } : {}),
      updatedAt: serverTimestamp(),
    });
  });
}

export async function leaveTogetherServer(serverId: string, userId: string): Promise<void> {
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(serverRef);
    if (!snapshot.exists()) return;
    const server = mapServer(serverId, snapshot.data());
    if (server.ownerId === userId) {
      throw new Error('The owner must delete or transfer the server before leaving.');
    }
    transaction.update(serverRef, {
      memberIds: arrayRemove(userId),
      coAdminIds: arrayRemove(userId),
      activeReaderIds: arrayRemove(userId),
      ...(server.remoteHolderId === userId ? { remoteHolderId: '' } : {}),
      updatedAt: serverTimestamp(),
    });
  });
}

export async function promoteTogetherServerCoAdmin(
  serverId: string,
  ownerId: string,
  memberId: string
): Promise<void> {
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(serverRef);
    if (!snapshot.exists()) throw new Error('Server not found.');
    const server = mapServer(serverId, snapshot.data());
    if (server.ownerId !== ownerId) throw new Error('Only the server owner can appoint co-admins.');
    if (!server.memberIds.includes(memberId)) throw new Error('Only server members can become co-admins.');
    if (memberId !== ownerId && !server.coAdminIds.includes(memberId)) {
      transaction.update(serverRef, {
        coAdminIds: [...server.coAdminIds, memberId],
        updatedAt: serverTimestamp(),
      });
    }
  });
}

export async function updateTogetherServerSettings(
  serverId: string,
  actorId: string,
  updates: { name?: string; capacity?: TogetherServerCapacity; remotePolicy?: TogetherServerRemotePolicy; remoteHolderId?: string }
): Promise<void> {
  const safeUpdates = { ...updates };
  if (safeUpdates.name !== undefined) {
    safeUpdates.name = safeUpdates.name.trim().slice(0, 60);
    if (!safeUpdates.name) throw new Error('Enter a server name.');
  }
  if (safeUpdates.capacity !== undefined && ![2, 4, 10].includes(safeUpdates.capacity)) {
    throw new Error('Choose a server size of 2, 4, or 10.');
  }
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(serverRef);
    if (!snapshot.exists()) throw new Error('Server not found.');
    const server = mapServer(serverId, snapshot.data());
    const isOwner = server.ownerId === actorId;
    if (!isOwner && !server.coAdminIds.includes(actorId)) {
      throw new Error('Only server admins can change these settings.');
    }
    if (!isOwner && (safeUpdates.name !== undefined || safeUpdates.capacity !== undefined)) {
      throw new Error('Only the server owner can change its name or capacity.');
    }
    if (safeUpdates.capacity && server.memberIds.length > safeUpdates.capacity) {
      throw new Error('Remove members before lowering the server capacity.');
    }
    if (safeUpdates.remoteHolderId && !server.memberIds.includes(safeUpdates.remoteHolderId)) {
      throw new Error('The remote can only be assigned to a server member.');
    }
    transaction.update(serverRef, { ...safeUpdates, updatedAt: serverTimestamp() });
  });
}

export async function setTogetherServerBook(
  serverId: string,
  book: { id: string; redCode: string; title: string },
  actorId: string
): Promise<void> {
  const title = book.title.trim().slice(0, 200);
  if (!title) throw new Error('The selected book needs a title.');
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(serverRef);
    if (!snapshot.exists()) throw new Error('Server not found.');
    const server = mapServer(serverId, snapshot.data());
    const canControl =
      server.ownerId === actorId ||
      server.coAdminIds.includes(actorId) ||
      server.remotePolicy === 'all' ||
      (server.remotePolicy === 'assigned' && server.remoteHolderId === actorId);
    if (!server.memberIds.includes(actorId) || !canControl) {
      throw new Error('Only a member with the reading remote can open a book for this server.');
    }
    transaction.update(serverRef, {
      currentBookId: book.id,
      currentBookCode: book.redCode,
      currentBookTitle: title,
      currentChapter: 1,
      currentPage: 1,
      activeReaderIds: [actorId],
      lastMessage: `Started reading "${title}"`.slice(0, 120),
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
}

export async function updateTogetherServerReadingPosition(
  serverId: string,
  userId: string,
  currentChapter: number,
  currentPage: number
): Promise<void> {
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(serverRef);
    if (!snapshot.exists()) throw new Error('Server not found.');
    const server = mapServer(serverId, snapshot.data());
    const canControl =
      server.ownerId === userId ||
      server.coAdminIds.includes(userId) ||
      server.remotePolicy === 'all' ||
      (server.remotePolicy === 'assigned' && server.remoteHolderId === userId);
    if (!server.memberIds.includes(userId) || !canControl) {
      throw new Error('You do not currently have the reading remote.');
    }
    transaction.update(serverRef, {
      currentChapter: Math.max(1, currentChapter),
      currentPage: Math.max(1, currentPage),
      activeReaderIds: arrayUnion(userId),
      updatedAt: serverTimestamp(),
    });
  });
}

export async function setTogetherServerReaderPresence(
  serverId: string,
  userId: string,
  isReading: boolean
): Promise<void> {
  await updateDoc(doc(db, SERVER_COLLECTION, serverId), {
    activeReaderIds: isReading ? arrayUnion(userId) : arrayRemove(userId),
    updatedAt: serverTimestamp(),
  });
}

export async function sendTogetherServerMessage(
  serverId: string,
  sender: UserProfile,
  text: string,
  mentionIds: string[]
): Promise<void> {
  const cleanText = text.trim().slice(0, 2000);
  if (!cleanText) return;
  const messageId = `tsmsg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  const batch = writeBatch(db);
  batch.set(doc(db, SERVER_COLLECTION, serverId, 'messages', messageId), {
    id: messageId,
    serverId,
    senderId: sender.uid,
    senderName: sender.displayName.slice(0, 100),
    senderAvatar: (sender.photoURL || '').slice(0, 5000),
    text: cleanText,
    mentionIds: mentionIds.filter((uid) => uid !== sender.uid),
    createdAt: serverTimestamp(),
  });
  batch.update(serverRef, {
    lastMessage: cleanText.slice(0, 120),
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const recipientId of new Set(mentionIds)) {
    if (recipientId === sender.uid) continue;
    const notificationId = `notif_tsmention_${messageId}_${recipientId}`;
    batch.set(doc(db, 'notifications', notificationId), {
      id: notificationId,
      recipientId,
      actorId: sender.uid,
      actorName: sender.displayName.slice(0, 100),
      actorAvatar: (sender.photoURL || '').slice(0, 5000),
      category: 'groups',
      type: 'together_server_mention',
      title: 'You were tagged in a Together Server',
      body: `${sender.displayName} tagged you: ${cleanText.slice(0, 250)}`.slice(0, 600),
      link: `/hub/servers?serverId=${serverId}`,
      targetId: serverId,
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function getTogetherServerById(serverId: string): Promise<TogetherServer | null> {
  const snapshot = await getDoc(doc(db, SERVER_COLLECTION, serverId));
  return snapshot.exists() ? mapServer(snapshot.id, snapshot.data()) : null;
}

export async function deleteTogetherServer(serverId: string, ownerId: string): Promise<void> {
  const serverRef = doc(db, SERVER_COLLECTION, serverId);
  const ownerProfileRef = doc(db, PROFILE_COLLECTION, ownerId);
  await runTransaction(db, async (transaction) => {
    const [serverSnapshot, profileSnapshot] = await Promise.all([
      transaction.get(serverRef),
      transaction.get(ownerProfileRef),
    ]);
    if (!serverSnapshot.exists()) return;
    const server = mapServer(serverId, serverSnapshot.data());
    if (server.ownerId !== ownerId) throw new Error('Only the server owner can delete it.');
    if (profileSnapshot.exists()) {
      const profile = mapProfile(ownerId, profileSnapshot.data());
      transaction.update(ownerProfileRef, {
        ownedServerIds: profile.ownedServerIds.filter((id) => id !== serverId),
        updatedAt: serverTimestamp(),
      });
    }
    transaction.delete(serverRef);
  });
}
