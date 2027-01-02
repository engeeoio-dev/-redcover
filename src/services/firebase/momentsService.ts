import {
  Timestamp,
  collection,
  doc,
  deleteDoc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { Moment, UserProfile } from '../../models/types';
import { db, storage } from './firebaseConfig';
import { compressImageFile } from '../../utils/mediaCompression';

const MOMENT_LIFETIME_MS = 24 * 60 * 60 * 1000;
export const MAX_MOMENT_PHOTOS = 3;
export const MAX_MOMENT_LENGTH = 1000;

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  return typeof value === 'string' ? value : new Date(0).toISOString();
}

function parseSavedAt(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  const result: Record<string, string> = {};
  Object.entries(value as Record<string, unknown>).forEach(([uid, stamp]) => {
    if (stamp instanceof Timestamp) result[uid] = stamp.toDate().toISOString();
    else if (typeof stamp === 'string') result[uid] = stamp;
  });
  return result;
}

function momentFromDoc(momentId: string, data: Record<string, any>): Moment {
  return {
    id: momentId,
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || 'Reader'),
    authorAvatar: String(data.authorAvatar || ''),
    text: String(data.text || ''),
    photos: Array.isArray(data.photos) ? data.photos.filter((p: unknown): p is string => typeof p === 'string') : [],
    createdAt: timestampToIso(data.createdAt),
    expiresAt: timestampToIso(data.expiresAt),
    audienceUids: Array.isArray(data.audienceUids) ? data.audienceUids : [],
    savedBy: Array.isArray(data.savedBy) ? data.savedBy : [],
    savedAt: parseSavedAt(data.savedAt),
    highlightedBy: Array.isArray(data.highlightedBy)
      ? data.highlightedBy.filter((id: unknown): id is string => typeof id === 'string')
      : [],
    viewedBy: Array.isArray(data.viewedBy)
      ? data.viewedBy.filter((id: unknown): id is string => typeof id === 'string')
      : [],
    likedBy: Array.isArray(data.likedBy)
      ? data.likedBy.filter((id: unknown): id is string => typeof id === 'string')
      : [],
  };
}

export function subscribeVisibleMoments(
  userId: string,
  onChange: (moments: Moment[]) => void,
  onError: (error: Error) => void
): () => void {
  const momentsQuery = query(
    collection(db, 'moments'),
    where('audienceUids', 'array-contains', userId)
  );

  return onSnapshot(
    momentsQuery,
    (snapshot) => {
      const now = Date.now();
      const moments: Moment[] = [];

      snapshot.docs.forEach((momentDoc) => {
        const data = momentDoc.data();
        const moment = momentFromDoc(momentDoc.id, data);
        const expiresAtMs = Date.parse(moment.expiresAt);
        const isExpired = expiresAtMs <= now;

        if (isExpired && moment.savedBy.length === 0) {
          deleteExpiredMoment(moment.id, moment.photos).catch(() => {});
          return;
        }

        moments.push(moment);
      });

      onChange(moments.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
    },
    (error) => onError(error)
  );
}

export function subscribeProfileHighlights(
  ownerUid: string,
  onChange: (moments: Moment[]) => void,
  onError: (error: Error) => void
): () => void {
  const highlightsQuery = query(
    collection(db, 'moments'),
    where('highlightedBy', 'array-contains', ownerUid)
  );

  return onSnapshot(
    highlightsQuery,
    (snapshot) => {
      const highlights = snapshot.docs.map((momentDoc) => momentFromDoc(momentDoc.id, momentDoc.data()));
      onChange(highlights.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
    },
    (error) => onError(error)
  );
}

export async function createMoment(
  author: UserProfile,
  audienceUids: string[],
  text: string,
  photoFiles: File[]
): Promise<void> {
  const cleanText = text.trim();
  if (photoFiles.length > MAX_MOMENT_PHOTOS) {
    throw new Error(`You can upload up to ${MAX_MOMENT_PHOTOS} photos.`);
  }

  const momentId = doc(collection(db, 'moments')).id;
  const photoUrls: string[] = [];

  for (let i = 0; i < photoFiles.length; i++) {
    const file = photoFiles[i];
    if (!file.type.startsWith('image/')) {
      throw new Error('Only image files are allowed in moments.');
    }
    if (file.size > 8 * 1024 * 1024) {
      throw new Error('Each moment photo must be under 8MB.');
    }
    const compressed = await compressImageFile(file);
    const fileRef = storageRef(storage, `moments/${author.uid}/${momentId}_${i}_${Date.now()}`);
    await uploadBytes(fileRef, compressed);
    const url = await getDownloadURL(fileRef);
    photoUrls.push(url);
  }

  const uniqueAudience = Array.from(new Set([author.uid, ...audienceUids]));

  await setDoc(doc(db, 'moments', momentId), {
    id: momentId,
    authorId: author.uid,
    authorName: author.displayName.slice(0, 100),
    authorAvatar: (author.photoURL || '').slice(0, 5000),
    text: cleanText.slice(0, MAX_MOMENT_LENGTH),
    photos: photoUrls,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + MOMENT_LIFETIME_MS),
    audienceUids: uniqueAudience,
    savedBy: [],
    savedAt: {},
    highlightedBy: [],
    viewedBy: [],
    likedBy: [],
  });
}

export async function createPinnedMoment(
  author: UserProfile,
  text: string,
  photoFiles: File[]
): Promise<Moment> {
  const cleanText = text.trim();
  if (!cleanText && photoFiles.length === 0) {
    throw new Error('Add a photo or write something to pin.');
  }
  if (photoFiles.length > MAX_MOMENT_PHOTOS) {
    throw new Error(`You can upload up to ${MAX_MOMENT_PHOTOS} photos.`);
  }

  const momentId = doc(collection(db, 'moments')).id;
  const photoUrls: string[] = [];

  for (let i = 0; i < photoFiles.length; i++) {
    const file = photoFiles[i];
    if (!file.type.startsWith('image/')) {
      throw new Error('Only image files are allowed in moments.');
    }
    if (file.size > 8 * 1024 * 1024) {
      throw new Error('Each moment photo must be under 8MB.');
    }
    const compressed = await compressImageFile(file);
    const fileRef = storageRef(storage, `moments/${author.uid}/${momentId}_${i}_${Date.now()}`);
    await uploadBytes(fileRef, compressed);
    photoUrls.push(await getDownloadURL(fileRef));
  }

  const momentRef = doc(db, 'moments', momentId);
  await setDoc(momentRef, {
    id: momentId,
    authorId: author.uid,
    authorName: author.displayName.slice(0, 100),
    authorAvatar: (author.photoURL || '').slice(0, 5000),
    text: cleanText.slice(0, MAX_MOMENT_LENGTH),
    photos: photoUrls,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + MOMENT_LIFETIME_MS),
    audienceUids: [author.uid],
    savedBy: [],
    savedAt: {},
    highlightedBy: [],
    viewedBy: [],
    likedBy: [],
  });

  // Separate update to satisfy Firestore create rule (savedBy/highlightedBy must start empty)
  await updateDoc(momentRef, {
    savedBy: arrayUnion(author.uid),
    [`savedAt.${author.uid}`]: serverTimestamp(),
    highlightedBy: arrayUnion(author.uid),
  });

  const nowIso = new Date().toISOString();
  return {
    id: momentId,
    authorId: author.uid,
    authorName: author.displayName,
    authorAvatar: author.photoURL || '',
    text: cleanText,
    photos: photoUrls,
    createdAt: nowIso,
    expiresAt: new Date(Date.now() + MOMENT_LIFETIME_MS).toISOString(),
    audienceUids: [author.uid],
    savedBy: [author.uid],
    savedAt: { [author.uid]: nowIso },
    highlightedBy: [author.uid],
  };
}

export async function saveMomentToForYou(momentId: string, userId: string): Promise<void> {
  const momentRef = doc(db, 'moments', momentId);
  const snap = await getDoc(momentRef);
  if (!snap.exists()) throw new Error('Moment not found.');
  if (String(snap.data().authorId || '') !== userId) {
    throw new Error('You can only save your own moments.');
  }
  await updateDoc(momentRef, {
    savedBy: arrayUnion(userId),
    [`savedAt.${userId}`]: serverTimestamp(),
  });
}

export async function unsaveMomentForUser(momentId: string, userId: string): Promise<void> {
  const momentRef = doc(db, 'moments', momentId);
  await updateDoc(momentRef, {
    savedBy: arrayRemove(userId),
    highlightedBy: arrayRemove(userId),
  });
}

export async function toggleMomentHighlight(
  momentId: string,
  userId: string,
  makePublic: boolean
): Promise<void> {
  const momentRef = doc(db, 'moments', momentId);
  const snap = await getDoc(momentRef);
  if (!snap.exists()) throw new Error('Moment not found.');
  if (String(snap.data().authorId || '') !== userId) {
    throw new Error('You can only pin your own moments.');
  }
  await updateDoc(momentRef, {
    highlightedBy: makePublic ? arrayUnion(userId) : arrayRemove(userId),
  });
}

export async function removeSavedMoment(momentId: string, userId: string): Promise<void> {
  const momentRef = doc(db, 'moments', momentId);
  const snap = await getDoc(momentRef);
  if (!snap.exists()) return;

  const data = snap.data();
  const photos = Array.isArray(data.photos)
    ? data.photos.filter((p: unknown): p is string => typeof p === 'string')
    : [];
  const authorId = String(data.authorId || '');

  // Only the author can delete the moment for everyone; friends only unsave for themselves
  if (authorId === userId) {
    await deleteExpiredMoment(momentId, photos);
  } else {
    await updateDoc(momentRef, {
      savedBy: arrayRemove(userId),
      highlightedBy: arrayRemove(userId),
    });
  }
}

export async function deleteExpiredMoment(momentId: string, photos: string[]): Promise<void> {
  try {
    for (const photoUrl of photos) {
      try {
        const fileRef = storageRef(storage, photoUrl);
        await deleteObject(fileRef);
      } catch {}
    }
    await deleteDoc(doc(db, 'moments', momentId));
  } catch (err) {
    console.error('Failed to cleanup expired moment:', err);
  }
}

export async function fetchSavedMoments(userId: string): Promise<Moment[]> {
  const q = query(collection(db, 'moments'), where('savedBy', 'array-contains', userId));
  const snapshot = await getDocs(q);
  return snapshot.docs
    .map((docSnap) => momentFromDoc(docSnap.id, docSnap.data()))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function recordMomentView(momentId: string, uid: string): Promise<void> {
  if (!momentId || !uid) return;
  await updateDoc(doc(db, 'moments', momentId), {
    viewedBy: arrayUnion(uid),
  });
}

export async function toggleMomentLike(
  momentId: string,
  uid: string,
  shouldLike: boolean
): Promise<void> {
  if (!momentId || !uid) return;
  await updateDoc(doc(db, 'moments', momentId), {
    likedBy: shouldLike ? arrayUnion(uid) : arrayRemove(uid),
  });
}
