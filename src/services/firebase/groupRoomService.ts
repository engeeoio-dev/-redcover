import {
  arrayUnion,
  arrayRemove,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebaseConfig';
import { ChatMessageBookAttachment, ChatMessageReply, UserProfile } from '../../models/types';

export interface GroupRoom {
  id: string;
  name: string;
  topic: string;
  creatorId: string;
  creatorName: string;
  memberIds: string[];
  adminIds?: string[];
  moderatorIds?: string[];
  pendingUserIds?: string[];
  bannedUserIds?: string[];
  isPublic: boolean;
  isOfficial?: boolean;
  officialOrder?: number;
  category?: string;
  joinPolicy?: 'open' | 'approval';
  allowBookSharing?: boolean;
  memberLimit?: number;
  slowModeSeconds?: number;
  isArchived?: boolean;
  pinnedMessageId?: string;
  pinnedMessageText?: string;
  lastMessage: string;
  lastSenderId: string;
  lastMessageAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GroupRoomMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  createdAt: string;
  replyTo?: ChatMessageReply;
  bookAttachment?: ChatMessageBookAttachment;
  isDeletedForEveryone?: boolean;
  deletedAt?: string;
}

export async function createGroupRoom(name: string, topic: string, category: string, creator: UserProfile): Promise<string> {
  const cleanName = name.trim().slice(0, 60);
  if (!cleanName) throw new Error('Enter a room name first.');
  const roomRef = doc(collection(db, 'groupRooms'));
  await setDoc(roomRef, {
    id: roomRef.id,
    name: cleanName,
    topic: topic.trim().slice(0, 180),
    category: ['general', 'book-club', 'new-releases', 'fantasy-sci-fi', 'graphic-novels', 'writers', 'language', 'other'].includes(category)
      ? category
      : 'general',
    creatorId: creator.uid,
    creatorName: (creator.displayName || 'Reader').slice(0, 100),
    memberIds: [creator.uid],
    adminIds: [creator.uid],
    moderatorIds: [],
    pendingUserIds: [],
    bannedUserIds: [],
    isPublic: true,
    isOfficial: false,
    joinPolicy: 'open',
    allowBookSharing: true,
    memberLimit: 1000,
    slowModeSeconds: 0,
    lastMessage: 'Room created',
    lastSenderId: creator.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return roomRef.id;
}

export async function joinGroupRoom(roomId: string, uid: string): Promise<'joined' | 'requested'> {
  const roomRef = doc(db, 'groupRooms', roomId);
  const roomSnap = await getDoc(roomRef);
  if (!roomSnap.exists()) throw new Error('Room no longer exists.');
  const room = roomSnap.data();
  if (Array.isArray(room.bannedUserIds) && room.bannedUserIds.includes(uid)) {
    throw new Error('You are not allowed to join this room.');
  }
  if ((room.joinPolicy || 'open') === 'approval') {
    await updateDoc(roomRef, {
      pendingUserIds: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
    return 'requested';
  }
  if (Array.isArray(room.memberIds) && room.memberIds.length >= Number(room.memberLimit || 1000)) {
    throw new Error('This room is full.');
  }
  await updateDoc(roomRef, {
    memberIds: arrayUnion(uid),
    updatedAt: serverTimestamp(),
  });
  return 'joined';
}

export async function leaveGroupRoom(roomId: string, uid: string): Promise<void> {
  await updateDoc(doc(db, 'groupRooms', roomId), {
    memberIds: arrayRemove(uid),
    updatedAt: serverTimestamp(),
  });
}

export async function sendGroupRoomMessage(
  room: GroupRoom,
  sender: UserProfile,
  text: string,
  options?: { replyTo?: ChatMessageReply; bookAttachment?: ChatMessageBookAttachment }
): Promise<void> {
  const cleanText = (text || '').trim().slice(0, 3000);
  if (!cleanText && !options?.bookAttachment) return;
  const send = httpsCallable(functions, 'sendGroupRoomMessage');
  await send({ roomId: room.id, text: cleanText, options });
}

export async function manageGroupRoom(roomId: string, action: string, payload: Record<string, unknown> = {}): Promise<void> {
  const manage = httpsCallable(functions, 'manageGroupRoom');
  await manage({ roomId, action, payload });
}

export async function seedOfficialGroupRooms(): Promise<{ created: string[]; existing: string[] }> {
  const seed = httpsCallable<Record<string, never>, { created: string[]; existing: string[] }>(functions, 'seedOfficialGroupRooms');
  const result = await seed({});
  return result.data;
}
