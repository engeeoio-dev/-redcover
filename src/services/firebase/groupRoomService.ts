import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebaseConfig';
import { ChatMessageBookAttachment, ChatMessageReply, RedBowlRoomInvite, UserProfile } from '../../models/types';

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
  visibility?: 'public' | 'private' | 'password';
  rules?: string;
  isOfficial?: boolean;
  officialOrder?: number;
  category?: string;
  joinPolicy?: 'open' | 'approval';
  allowBookSharing?: boolean;
  slowModeSeconds?: number;
  isArchived?: boolean;
  pinnedMessageId?: string;
  pinnedMessageText?: string;
  lastMessage: string;
  lastSenderId: string;
  lastMessageAt?: string;
  createdAt: string;
  updatedAt: string;
  kind?: 'room' | 'direct';
}

export interface GroupRoomMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  mentions?: { uid: string; username: string }[];
  createdAt: string;
  replyTo?: ChatMessageReply;
  bookAttachment?: ChatMessageBookAttachment;
  roomAttachment?: RedBowlRoomInvite;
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
  readBy?: Record<string, string>;
  kind?: 'room' | 'direct';
}

export interface GroupRoomDMMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  createdAt: string;
  editedAt?: string;
  isDeletedForEveryone?: boolean;
  replyTo?: { id: string; senderName: string; text: string };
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
  imageUrl?: string;
  inviteUrl?: string;
  promotionRoom?: {
    id: string;
    name: string;
    description: string;
    logoDataUrl?: string;
    memberCount: number;
    category: string;
    ownerUsername: string;
    ownerUid?: string;
    visibility: 'public' | 'password';
    joinPolicy: 'open' | 'approval';
    isMember?: boolean;
    inviteUrl: string;
  };
  likesCount: number;
  commentsCount: number;
  isDeleted: boolean;
  createdAt: string;
  editedAt?: string;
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

export async function createGroupRoom(name: string, topic: string, category: string, options: { visibility: 'public' | 'private' | 'password'; joinPolicy?: 'open' | 'approval'; password?: string; rules?: string } = { visibility: 'public' }): Promise<string> {
  const create = httpsCallable<{ name: string; topic: string; category: string; visibility: 'public' | 'private' | 'password'; joinPolicy?: 'open' | 'approval'; password?: string; rules?: string }, { id: string }>(functions, 'createRedBowlRoom');
  const result = await create({ name, topic, category, visibility: options.visibility, password: options.password, rules: options.rules });
  return result.data.id;
}

export async function joinGroupRoom(roomId: string, password?: string): Promise<'joined' | 'requested'> {
  const manage = httpsCallable<{ roomId: string; action: string; payload?: { password?: string } }, { status: 'joined' | 'requested' }>(functions, 'manageGroupRoom');
  const result = await manage({ roomId, action: 'member.join', payload: password ? { password } : {} });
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
  options?: { replyTo?: ChatMessageReply; bookAttachment?: ChatMessageBookAttachment; mentionUids?: string[] }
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

export async function openRedBowlDM(otherUid: string): Promise<string> {
  const open = httpsCallable<{ otherUid: string }, { id: string }>(functions, 'openRedBowlDM');
  const result = await open({ otherUid });
  return result.data.id;
}

export async function sendRedBowlDM(threadId: string, text: string, replyTo?: { id: string; senderName: string; text: string }): Promise<void> {
  const send = httpsCallable(functions, 'sendRedBowlDM');
  await send({ threadId, text: text.trim().slice(0, 3000), replyTo });
}

export async function markRedBowlDMRead(threadId: string): Promise<void> {
  const markRead = httpsCallable(functions, 'markRedBowlDMRead');
  await markRead({ threadId });
}

export async function manageRedBowlDMMessage(threadId: string, messageId: string, action: 'edit' | 'delete' | 'report', options: { text?: string; reason?: string } = {}): Promise<void> {
  const manage = httpsCallable(functions, 'manageRedBowlDMMessage');
  await manage({ threadId, messageId, action, ...options });
}

export async function sendRedBowlFriendRequest(targetUid: string): Promise<string> {
  const send = httpsCallable<{ targetUid: string }, { id: string }>(functions, 'sendRedBowlFriendRequest');
  const result = await send({ targetUid });
  return result.data.id;
}

export async function manageRedBowlFriendship(friendshipId: string, action: 'accept' | 'reject' | 'cancel' | 'block' | 'unblock' | 'remove'): Promise<void> {
  const manage = httpsCallable(functions, 'manageRedBowlFriendship');
  await manage({ friendshipId, action });
}

export async function blockRedBowlUser(targetUid: string): Promise<void> {
  const manage = httpsCallable(functions, 'manageRedBowlFriendship');
  await manage({ targetUid, action: 'block' });
}

export interface RedBowlProfile {
  uid: string;
  displayName: string;
  username: string;
  avatarDataUrl: string;
  bio?: string;
  country?: string;
  gender?: string;
  allowMessagesFromAnyone?: boolean;
  allowFriendRequestsFromAnyone?: boolean;
  visitorsLabel?: string;
  activeSeconds?: number;
  level?: number;
}

export async function saveRedBowlProfile(profile: Pick<RedBowlProfile, 'displayName' | 'username' | 'avatarDataUrl'> & Partial<Pick<RedBowlProfile, 'bio' | 'country' | 'gender' | 'allowMessagesFromAnyone' | 'allowFriendRequestsFromAnyone'>>): Promise<void> {
  const save = httpsCallable(functions, 'saveRedBowlProfile');
  await save(profile);
}

export async function getRedBowlProfiles(uids: string[]): Promise<RedBowlProfile[]> {
  const getProfiles = httpsCallable<{ uids: string[] }, { profiles: RedBowlProfile[] }>(functions, 'getRedBowlProfiles');
  const result = await getProfiles({ uids: [...new Set(uids)].slice(0, 100) });
  return result.data.profiles || [];
}

export async function recordRedBowlProfileView(targetUid: string): Promise<string> {
  const record = httpsCallable<{ targetUid: string }, { visitorsLabel: string }>(functions, 'recordRedBowlProfileView');
  const result = await record({ targetUid });
  return result.data.visitorsLabel || '0';
}

export async function recordRedBowlActiveTime(seconds: number): Promise<{ activeSeconds: number; level: number }> {
  const record = httpsCallable<{ seconds: number }, { activeSeconds: number; level: number }>(functions, 'recordRedBowlActiveTime');
  const result = await record({ seconds: Math.max(1, Math.min(90, Math.floor(seconds))) });
  return result.data;
}

export type RedBowlRoomPreview = NonNullable<GroupRoomPost['promotionRoom']>;

export async function previewRedBowlRoomLink(roomLink: string): Promise<RedBowlRoomPreview> {
  const preview = httpsCallable<{ roomLink: string }, RedBowlRoomPreview>(functions, 'previewRedBowlRoomLink');
  const result = await preview({ roomLink: roomLink.trim().slice(0, 2048) });
  return result.data;
}

export async function createGroupRoomPost(roomId: string | null, text: string, options: { imageUrl?: string; promotionRoomId?: string } = {}): Promise<void> {
  const create = httpsCallable(functions, 'createGroupRoomPost');
  await create({ roomId: roomId || '', text: text.trim().slice(0, 15000), ...options });
}

export async function manageGroupRoomPost(postId: string, action: 'edit' | 'delete', text?: string): Promise<void> {
  const manage = httpsCallable(functions, 'manageGroupRoomPost');
  await manage({ postId, action, text: text?.trim().slice(0, 15000) });
}

export async function reportGroupRoomPost(postId: string, reason: string): Promise<void> {
  const report = httpsCallable(functions, 'reportGroupRoomPost');
  await report({ postId, reason: reason.trim().slice(0, 240) });
}

export async function toggleGroupRoomPostLike(postId: string): Promise<void> {
  const toggle = httpsCallable(functions, 'toggleGroupRoomPostLike');
  await toggle({ postId });
}

export async function addGroupRoomPostComment(postId: string, text: string): Promise<void> {
  const create = httpsCallable(functions, 'addGroupRoomPostComment');
  await create({ postId, text: text.trim().slice(0, 1000) });
}
