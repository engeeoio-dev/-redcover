import {
  collection,
  doc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebaseConfig';
import { ChatMessageBookAttachment, ChatMessageReply, UserProfile } from '../../models/types';

export interface GroupRoom {
  id: string;
  name: string;
  logoDataUrl?: string;
  topic: string;
  creatorId: string;
  creatorName: string;
  memberIds: string[];
  adminIds?: string[];
  coAdminIds?: string[];
  staffIds?: string[];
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

export interface GroupRoomDM {
  id: string;
  roomId: string;
  roomName: string;
  participantIds: string[];
  lastMessage: string;
  lastSenderId: string;
  createdAt: string;
  updatedAt: string;
}

export interface GroupRoomDMMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  createdAt: string;
}

export interface GroupRoomPost {
  id: string;
  roomId: string;
  roomName: string;
  isPublic: boolean;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  text: string;
  likesCount: number;
  commentsCount: number;
  isDeleted: boolean;
  createdAt: string;
}

export interface GroupRoomPostComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  text: string;
  createdAt: string;
}

export async function createGroupRoom(name: string, topic: string, category: string, creator: UserProfile): Promise<string> {
  const cleanName = name.trim().slice(0, 60);
  if (!cleanName) throw new Error('Enter a room name first.');
  const roomRef = doc(collection(db, 'groupRooms'));
  await setDoc(roomRef, {
    id: roomRef.id,
    name: cleanName,
    logoDataUrl: '',
    topic: topic.trim().slice(0, 180),
    category: ['general', 'book-club', 'new-releases', 'fantasy-sci-fi', 'graphic-novels', 'writers', 'language', 'other'].includes(category)
      ? category
      : 'general',
    creatorId: creator.uid,
    creatorName: (creator.displayName || 'Reader').slice(0, 100),
    memberIds: [creator.uid],
    adminIds: [creator.uid],
    coAdminIds: [],
    staffIds: [],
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

export async function joinGroupRoom(roomId: string): Promise<'joined' | 'requested'> {
  const manage = httpsCallable<unknown, { status: 'joined' | 'requested' }>(functions, 'manageGroupRoom');
  const result = await manage({ roomId, action: 'member.join' });
  return result.data.status;
}

export async function leaveGroupRoom(roomId: string): Promise<void> {
  const manage = httpsCallable(functions, 'manageGroupRoom');
  await manage({ roomId, action: 'member.leave' });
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

export async function openGroupRoomDM(roomId: string, otherUid: string): Promise<string> {
  const open = httpsCallable<unknown, { id: string }>(functions, 'openGroupRoomDM');
  const result = await open({ roomId, otherUid });
  return result.data.id;
}

export async function sendGroupRoomDM(threadId: string, text: string): Promise<void> {
  const send = httpsCallable(functions, 'sendGroupRoomDM');
  await send({ threadId, text: text.trim().slice(0, 3000) });
}

export async function createGroupRoomPost(roomId: string, text: string): Promise<void> {
  const create = httpsCallable(functions, 'createGroupRoomPost');
  await create({ roomId, text: text.trim().slice(0, 2000) });
}

export async function toggleGroupRoomPostLike(postId: string): Promise<void> {
  const toggle = httpsCallable(functions, 'toggleGroupRoomPostLike');
  await toggle({ postId });
}

export async function addGroupRoomPostComment(postId: string, text: string): Promise<void> {
  const create = httpsCallable(functions, 'addGroupRoomPostComment');
  await create({ postId, text: text.trim().slice(0, 1000) });
}
