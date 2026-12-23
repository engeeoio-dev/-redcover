import {
  Timestamp,
  collection,
  doc,
  deleteDoc,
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

const MOMENT_LIFETIME_MS = 24 * 60 * 60 * 1000;
export const MAX_MOMENT_PHOTOS = 3;
export const MAX_MOMENT_LENGTH = 1000;

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  return typeof value === 'string' ? value : new Date(0).toISOString();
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
        const expiresAtIso = timestampToIso(data.expiresAt);
        const expiresAtMs = Date.parse(expiresAtIso);
        const savedBy = Array.isArray(data.savedBy) ? data.savedBy : [];
        const isExpired = expiresAtMs <= now;

        // If expired and no one saved it, we can trigger background cleanup or skip display
        if (isExpired && savedBy.length === 0) {
          // Clean up expired moment and its photos from storage
          deleteExpiredMoment(momentDoc.id, data.photos || []).catch(() => {});
          return;
        }

        // If active (not expired) OR saved by someone (will show in For You / Saved)
        moments.push({
          id: momentDoc.id,
          authorId: String(data.authorId || ''),
          authorName: String(data.authorName || 'Reader'),
          authorAvatar: String(data.authorAvatar || ''),
          text: String(data.text || ''),
          photos: Array.isArray(data.photos) ? data.photos.filter((p): p is string => typeof p === 'string') : [],
          createdAt: timestampToIso(data.createdAt),
          expiresAt: expiresAtIso,
          audienceUids: Array.isArray(data.audienceUids) ? data.audienceUids : [],
          savedBy,
        });
      });

      onChange(moments.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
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
  if (!cleanText && photoFiles.length === 0) {
    throw new Error('Please add text or at least one photo to your moment.');
  }
  if (photoFiles.length > MAX_MOMENT_PHOTOS) {
    throw new Error(`You can upload up to ${MAX_MOMENT_PHOTOS} photos.`);
  }

  const momentId = doc(collection(db, 'moments')).id;
  const photoUrls: string[] = [];

  for (let i = 0; i < photoFiles.length; i++) {
    const file = photoFiles[i];
    const fileRef = storageRef(storage, `moments/${author.uid}/${momentId}_${i}_${Date.now()}`);
    await uploadBytes(fileRef, file);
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
  });
}

export async function saveMomentToForYou(momentId: string, userId: string): Promise<void> {
  const momentRef = doc(db, 'moments', momentId);
  await updateDoc(momentRef, {
    savedBy: arrayUnion(userId),
  });
}

export async function removeSavedMoment(momentId: string, userId: string): Promise<void> {
  const momentRef = doc(db, 'moments', momentId);
  await updateDoc(momentRef, {
    savedBy: arrayRemove(userId),
  });
}

export async function deleteExpiredMoment(momentId: string, photos: string[]): Promise<void> {
  try {
    // Delete photos from Firebase Storage
    for (const photoUrl of photos) {
      try {
        const fileRef = storageRef(storage, photoUrl);
        await deleteObject(fileRef);
      } catch {
        // Ignore if already deleted or invalid url
      }
    }
    // Delete document
    await deleteDoc(doc(db, 'moments', momentId));
  } catch (err) {
    console.error('Failed to cleanup expired moment:', err);
  }
}

export async function fetchSavedMoments(userId: string): Promise<Moment[]> {
  const q = query(collection(db, 'moments'), where('savedBy', 'array-contains', userId));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      authorId: String(data.authorId || ''),
      authorName: String(data.authorName || 'Reader'),
      authorAvatar: String(data.authorAvatar || ''),
      text: String(data.text || ''),
      photos: Array.isArray(data.photos) ? data.photos : [],
      createdAt: timestampToIso(data.createdAt),
      expiresAt: timestampToIso(data.expiresAt),
      audienceUids: Array.isArray(data.audienceUids) ? data.audienceUids : [],
      savedBy: Array.isArray(data.savedBy) ? data.savedBy : [],
    };
  });
}
