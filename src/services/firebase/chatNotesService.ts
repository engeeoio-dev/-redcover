import {
  Timestamp,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { ChatNote, ChatNoteReply, UserProfile } from '../../models/types';
import { db } from './firebaseConfig';

const NOTE_LIFETIME_MS = 24 * 60 * 60 * 1000;
export const MAX_CHAT_NOTE_WORDS = 80;
export const MAX_CHAT_NOTE_LENGTH = 2000;
const MAX_REPLY_LENGTH = 280;
export const CHAT_NOTE_COLORS = ['rose', 'peach', 'amber', 'mint', 'sky', 'lilac'] as const;

export function normalizeChatNoteText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

export function countChatNoteWords(text: string): number {
  const normalized = normalizeChatNoteText(text);
  return normalized ? normalized.split(' ').length : 0;
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  return typeof value === 'string' ? value : new Date(0).toISOString();
}

export function subscribeVisibleChatNotes(
  userId: string,
  onChange: (notes: ChatNote[]) => void,
  onError: (error: Error) => void
): () => void {
  const notesQuery = query(
    collection(db, 'chatNotes'),
    where('audienceUids', 'array-contains', userId),
    // Rules compare expiry with the server's request.time. A client timestamp
    // taken immediately before the request can already be in the past.
    where('expiresAt', '>', Timestamp.fromMillis(Date.now() + 60_000))
  );

  return onSnapshot(
    notesQuery,
    (snapshot) => {
      const notes = snapshot.docs.map((noteDoc) => {
        const data = noteDoc.data();
        return {
          id: noteDoc.id,
          authorId: String(data.authorId || ''),
          authorName: String(data.authorName || 'Reader'),
          authorAvatar: String(data.authorAvatar || ''),
          text: String(data.text || ''),
          color: CHAT_NOTE_COLORS.includes(data.color) ? data.color : 'rose',
          audienceUids: Array.isArray(data.audienceUids)
            ? data.audienceUids.filter((uid: unknown): uid is string => typeof uid === 'string')
            : [],
          createdAt: timestampToIso(data.createdAt),
          expiresAt: timestampToIso(data.expiresAt),
        };
      });
      onChange(notes.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
    },
    (error) => onError(error)
  );
}

export function subscribeOwnChatNoteReplies(
  noteAuthorId: string,
  onChange: (replies: ChatNoteReply[]) => void,
  onError: (error: Error) => void
): () => void {
  const repliesQuery = query(
    collection(db, 'chatNotes', noteAuthorId, 'replies'),
    orderBy('createdAt', 'desc')
  );

  return onSnapshot(
    repliesQuery,
    (snapshot) => {
      onChange(snapshot.docs.map((replyDoc) => {
        const data = replyDoc.data();
        return {
          id: replyDoc.id,
          noteId: String(data.noteId || noteAuthorId),
          noteAuthorId: String(data.noteAuthorId || noteAuthorId),
          senderId: String(data.senderId || ''),
          senderName: String(data.senderName || 'Reader'),
          senderAvatar: String(data.senderAvatar || ''),
          text: String(data.text || ''),
          createdAt: timestampToIso(data.createdAt),
        };
      }));
    },
    (error) => onError(error)
  );
}

export async function saveChatNote(
  author: UserProfile,
  audienceUids: string[],
  text: string,
  color: string = 'rose'
): Promise<void> {
  const cleanText = normalizeChatNoteText(text);
  if (!cleanText || cleanText.length > MAX_CHAT_NOTE_LENGTH || countChatNoteWords(cleanText) > MAX_CHAT_NOTE_WORDS) {
    throw new Error(`Notes can be up to ${MAX_CHAT_NOTE_WORDS} words.`);
  }

  const uniqueAudience = Array.from(new Set([author.uid, ...audienceUids]));
  if (uniqueAudience.length > 1000) {
    throw new Error('Your note audience is too large to publish.');
  }

  await setDoc(doc(db, 'chatNotes', author.uid), {
    id: author.uid,
    authorId: author.uid,
    authorName: author.displayName.slice(0, 100),
    authorAvatar: (author.photoURL || '').slice(0, 5000),
    text: cleanText,
    color: CHAT_NOTE_COLORS.includes(color as typeof CHAT_NOTE_COLORS[number]) ? color : 'rose',
    audienceUids: uniqueAudience,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + NOTE_LIFETIME_MS),
  });
}

export async function sendChatNoteReply(
  noteAuthorId: string,
  sender: UserProfile,
  text: string
): Promise<void> {
  const cleanText = text.trim();
  if (!cleanText || cleanText.length > MAX_REPLY_LENGTH) {
    throw new Error(`Replies must be between 1 and ${MAX_REPLY_LENGTH} characters.`);
  }

  const replyRef = doc(collection(db, 'chatNotes', noteAuthorId, 'replies'));
  await setDoc(replyRef, {
    id: replyRef.id,
    noteId: noteAuthorId,
    noteAuthorId,
    senderId: sender.uid,
    senderName: sender.displayName.slice(0, 100),
    senderAvatar: (sender.photoURL || '').slice(0, 5000),
    text: cleanText,
    createdAt: serverTimestamp(),
  });
}
