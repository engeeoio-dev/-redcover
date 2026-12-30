import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../services/firebase/firebaseConfig';
import { useRedcover } from '../contexts/RedcoverContext';
import { Chapter, ReadingSession } from '../models/types';
import { SharedReadingSessionView } from '../components/reading/SharedReadingSessionView';

export const CoReadingRoomPage: React.FC = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { currentUser, books, users } = useRedcover();
  const [session, setSession] = useState<ReadingSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [chapters, setChapters] = useState<Chapter[]>([]);

  useEffect(() => {
    if (!sessionId) {
      setLoading(false);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'readingSessions', sessionId),
      (snap) => {
        if (snap.exists()) {
          setSession(snap.data() as ReadingSession);
        } else {
          setSession(null);
        }
        setLoading(false);
      },
      () => {
        setSession(null);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [sessionId]);

  const activeBookId = session?.bookId || '';

  useEffect(() => {
    if (!activeBookId) {
      setChapters([]);
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'books', activeBookId, 'chapters'),
      (snap) => {
        const list: Chapter[] = snap.docs
          .map((d) => ({
            id: d.id,
            bookId: activeBookId,
            authorId: String(d.data().authorId || ''),
            bookStatus: (d.data().bookStatus || 'published') as Chapter['bookStatus'],
            title: String(d.data().title || `Chapter ${d.data().chapterNumber || 1}`),
            chapterNumber: Number(d.data().chapterNumber || 1),
            content: String(d.data().content || ''),
            wordCount: Number(d.data().wordCount || 0),
            createdAt: '',
            updatedAt: '',
          }))
          .sort((a, b) => a.chapterNumber - b.chapterNumber);
        setChapters(list);
      },
      () => setChapters([])
    );
    return () => unsub();
  }, [activeBookId]);

  if (!currentUser || loading) {
    return (
      <div className="flex h-[100dvh] w-full items-center justify-center bg-[#0A0A0D] text-white/70 text-sm">
        <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-[#E43136] border-t-transparent" />
        Loading co-reading server...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex h-[100dvh] w-full flex-col items-center justify-center gap-3 bg-[#0A0A0D] p-6 text-center text-white">
        <h2 className="font-display text-lg font-bold">Server not found</h2>
        <p className="max-w-xs text-xs text-white/60">
          This co-reading server may have been deleted by the host.
        </p>
        <button
          type="button"
          onClick={() => navigate('/hub/reading', { replace: true })}
          className="rounded-xl bg-[#E43136] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C9272D] cursor-pointer"
        >
          Back to Servers
        </button>
      </div>
    );
  }

  const activeBook = activeBookId ? books.find((b) => b.id === activeBookId) || null : null;
  const partnerUid = session.hostId === currentUser.uid ? session.participantId : session.hostId;
  const remoteUser = users.find((u) => u.uid === partnerUid);

  return (
    <SharedReadingSessionView
      session={session}
      book={activeBook}
      allBooks={books}
      chapters={chapters}
      currentUser={currentUser}
      remoteUser={remoteUser}
      onExitSession={() => navigate('/hub/reading', { replace: true })}
    />
  );
};
