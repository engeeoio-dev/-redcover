import {
  arrayUnion,
  arrayRemove,
  collection,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebaseConfig';
import { ChatMessageBookAttachment, ChatMessageReply, UserProfile } from '../../models/types';

export interface GroupRoom {
  id: string;
  name: string;
  topic: string;
  creatorId: string;
  creatorName: string;
  memberIds: string[];
  isPublic: boolean;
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
}

export async function createGroupRoom(name: string, topic: string, creator: UserProfile): Promise<string> {
  const cleanName = name.trim().slice(0, 60);
  if (!cleanName) throw new Error('Enter a room name first.');
  const roomRef = doc(collection(db, 'groupRooms'));
  await setDoc(roomRef, {
    id: roomRef.id,
    name: cleanName,
    topic: topic.trim().slice(0, 180),
    creatorId: creator.uid,
    creatorName: (creator.displayName || 'Reader').slice(0, 100),
    memberIds: [creator.uid],
    isPublic: true,
    lastMessage: 'Room created',
    lastSenderId: creator.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return roomRef.id;
}

export async function joinGroupRoom(roomId: string, uid: string): Promise<void> {
  await updateDoc(doc(db, 'groupRooms', roomId), {
    memberIds: arrayUnion(uid),
    updatedAt: serverTimestamp(),
  });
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
  const messageRef = doc(collection(db, 'groupRooms', room.id, 'messages'));
  const preview = options?.bookAttachment
    ? `📚 Shared book: ${options.bookAttachment.title}`
    : cleanText;
  const message: Record<string, unknown> = {
    id: messageRef.id,
    roomId: room.id,
    senderId: sender.uid,
    senderName: (sender.displayName || 'Reader').slice(0, 100),
    senderAvatar: sender.photoURL || '',
    text: cleanText,
    createdAt: serverTimestamp(),
  };
  if (options?.replyTo?.id) {
    message.replyTo = {
      id: String(options.replyTo.id).slice(0, 128),
      text: String(options.replyTo.text || 'Message').slice(0, 500),
      senderName: String(options.replyTo.senderName || 'Reader').slice(0, 100),
      senderId: String(options.replyTo.senderId || '').slice(0, 128),
    };
  }
  if (options?.bookAttachment) {
    const book = options.bookAttachment;
    message.bookAttachment = {
      id: String(book.id || book.bookId || '').slice(0, 128),
      title: String(book.title || 'Book').slice(0, 200),
      author: String(book.author || book.authorName || 'Author').slice(0, 120),
      coverURL: String(book.coverURL || '').slice(0, 5000),
      description: String(book.description || book.shortDescription || '').slice(0, 300),
      redCode: String(book.redCode || '').slice(0, 12),
    };
  }
  const batch = writeBatch(db);
  batch.set(messageRef, message);
  batch.update(doc(db, 'groupRooms', room.id), {
    lastMessage: preview.slice(0, 200),
    lastSenderId: sender.uid,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}
