import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Send,
  ChevronLeft,
  ChevronRight,
  Radio,
  Lock,
  ArrowLeft,
  Sparkles,
  ArrowRightLeft,
  Trash2,
  BookOpen,
  Phone,
} from 'lucide-react';
import {
  ReadingSession,
  ReadingRemoteRequest,
  Book,
  Chapter,
  UserProfile,
} from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import {
  updateReadingPosition,
  requestRemoteControl,
  respondToRemoteRequest,
  passRemoteDirectly,
  claimAbandonedRemote,
  switchSessionBook,
  deleteCoReadingServer,
  sendReadingSessionChatMessage,
  subscribeReadingSessionChat,
  trackReadingSessionPresence,
  ReadingSessionChatMessage,
} from '../../services/firebase/readingSessionService';
import { PdfCanvasReader } from '../reader/PdfCanvasReader';
import { ComicFlipReader } from '../reader/ComicFlipReader';
import {
  formatCallDuration,
  useCoReadingVoiceCall,
  VoiceCallChatBanner,
} from './CoReadingVoiceCall';
import { doc, onSnapshot, collection, query, where, limit } from 'firebase/firestore';
import { db } from '../../services/firebase/firebaseConfig';

interface SharedReadingSessionViewProps {
  session: ReadingSession;
  book: Book | null;
  allBooks?: Book[];
  chapters: Chapter[];
  currentUser: UserProfile;
  remoteUser?: UserProfile;
  onExitSession: () => void;
}

function extractRedCodeCandidate(raw: string): string | null {
  const trimmed = raw.trim();
  const cmdMatch = trimmed.match(/^\/(?:read|book|code)\s+([a-z0-9]{4,12})$/i);
  if (cmdMatch) return cmdMatch[1].toUpperCase();
  const hashMatch = trimmed.match(/^#?([a-z0-9]{4,12})$/i);
  if (hashMatch) return hashMatch[1].toUpperCase();
  return null;
}

export const SharedReadingSessionView: React.FC<SharedReadingSessionViewProps> = ({
  session,
  book,
  allBooks = [],
  chapters,
  currentUser,
  remoteUser,
  onExitSession,
}) => {
  const navigate = useNavigate();
  const [currentSession, setCurrentSession] = useState<ReadingSession>(session);
  const [pendingRequests, setPendingRequests] = useState<ReadingRemoteRequest[]>([]);
  const [chatMessages, setChatMessages] = useState<ReadingSessionChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  const [requestCooldown, setRequestCooldown] = useState(false);
  const [passingRemote, setPassingRemote] = useState(false);
  const [takingRemote, setTakingRemote] = useState(false);
  const [onlineUids, setOnlineUids] = useState<Set<string>>(() => new Set([currentUser.uid]));
  const [partnerEverJoined, setPartnerEverJoined] = useState(false);
  const [deletedBanner, setDeletedBanner] = useState(false);
  const [chatNotice, setChatNotice] = useState('');

  const textScrollRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const scrollSyncTimerRef = useRef<number | null>(null);

  // Sync session document live
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'readingSessions', session.id), (snap) => {
      if (snap.exists()) {
        setCurrentSession(snap.data() as ReadingSession);
      } else {
        setDeletedBanner(true);
      }
    });
    return () => unsub();
  }, [session.id]);

  // Sync remote requests live
  useEffect(() => {
    const unsub = onSnapshot(
      query(
        collection(db, 'readingRemoteRequests'),
        where('sessionId', '==', session.id),
        limit(50)
      ),
      (snap) => {
        const reqs: ReadingRemoteRequest[] = [];
        snap.forEach((d) => {
          const r = d.data() as ReadingRemoteRequest;
          if (r.status === 'pending') reqs.push(r);
        });
        setPendingRequests(reqs);
      }
    );
    return () => unsub();
  }, [session.id]);

  // Sync RTDB live chat
  useEffect(() => {
    return subscribeReadingSessionChat(session.id, (msgs) => {
      setChatMessages(msgs);
      setTimeout(() => {
        chatScrollRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    });
  }, [session.id]);

  const isHost = currentSession.hostId === currentUser.uid;
  const partnerId = isHost ? currentSession.participantId : currentSession.hostId;
  const partnerName =
    remoteUser?.displayName ||
    (isHost ? currentSession.participantName : currentSession.hostName) ||
    'Reader';
  const partnerAvatar =
    remoteUser?.photoURL ||
    (isHost ? currentSession.participantAvatar : currentSession.hostAvatar) ||
    '';
  const isController = currentSession.activeControllerId === currentUser.uid;
  const isEnded = currentSession.status === 'ended' || deletedBanner;
  const isWaiting = currentSession.status === 'waiting';
  const isGraphicNovel = book?.contentType === 'graphic_novel';
  const partnerOnline = Boolean(partnerId && onlineUids.has(partnerId));
  const soloPath = book ? (isGraphicNovel ? `/graphic-novel/${book.id}` : `/read/${book.id}`) : '/explore';

  const voiceCall = useCoReadingVoiceCall({
    sessionId: currentSession.id,
    currentUser,
    partnerName,
    disabled: isEnded,
    onLogCallEvent: async (message) => {
      await sendReadingSessionChatMessage(currentSession.id, currentUser, message);
    },
  });

  // Track real-time RTDB presence
  useEffect(() => {
    if (isEnded) return;
    return trackReadingSessionPresence(session.id, currentUser.uid, (uids) => {
      setOnlineUids(uids);
      if (partnerId && uids.has(partnerId)) {
        setPartnerEverJoined(true);
      }
    });
  }, [session.id, currentUser.uid, partnerId, isEnded]);

  const handleTakeRemote = async () => {
    if (isController || takingRemote || isEnded) return;
    setTakingRemote(true);
    try {
      await claimAbandonedRemote(currentSession.id, currentUser.uid, currentUser.displayName);
    } catch (err) {
      console.error(err);
    } finally {
      setTakingRemote(false);
    }
  };

  const currentChapterObj =
    chapters.find((c) => c.chapterNumber === currentSession.currentChapter) || chapters[0];

  // Apply synced text scroll for non-controller
  useEffect(() => {
    if (!book || isController || book.format === 'pdf' || isGraphicNovel) return;
    const el = textScrollRef.current;
    if (!el) return;
    const pct = Math.max(0, Math.min(100, Number(currentSession.scrollPosition) || 0));
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollTo({ top: Math.round((pct / 100) * maxScroll), behavior: 'smooth' });
  }, [isController, book, isGraphicNovel, currentSession.scrollPosition, currentSession.currentChapter]);

  const handleTextScroll = useCallback(() => {
    if (!isController || isEnded || !book) return;
    const el = textScrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 0) return;
    const pct = Math.max(0, Math.min(100, Math.round((el.scrollTop / maxScroll) * 100)));
    if (scrollSyncTimerRef.current) window.clearTimeout(scrollSyncTimerRef.current);
    scrollSyncTimerRef.current = window.setTimeout(() => {
      void updateReadingPosition(
        currentSession.id,
        currentUser.uid,
        currentSession.currentChapter,
        currentSession.currentPage,
        pct
      ).catch(() => {});
    }, 500);
  }, [
    isController,
    isEnded,
    book,
    currentSession.id,
    currentSession.currentChapter,
    currentSession.currentPage,
    currentUser.uid,
  ]);

  const handleChapterChange = async (newChapter: number) => {
    if (!isController || isEnded || !book) return;
    try {
      await updateReadingPosition(currentSession.id, currentUser.uid, newChapter, 1, 0);
    } catch (err) {
      console.error(err);
    }
  };

  const handlePageChange = async (newPage: number) => {
    if (!isController || isEnded || !book) return;
    try {
      await updateReadingPosition(
        currentSession.id,
        currentUser.uid,
        currentSession.currentChapter,
        newPage,
        0
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleRequestRemote = async () => {
    if (isController || requestCooldown || isEnded) return;
    setRequestCooldown(true);
    try {
      await requestRemoteControl(currentSession.id, currentUser);
      setRequestSent(true);
      setTimeout(() => setRequestSent(false), 4000);
      setTimeout(() => setRequestCooldown(false), 15000);
    } catch (err) {
      console.error(err);
      setRequestCooldown(false);
    }
  };

  const handlePassRemote = async () => {
    if (!isController || !partnerId || passingRemote || isEnded) return;
    setPassingRemote(true);
    try {
      await passRemoteDirectly(currentSession.id, currentUser.uid, partnerId, partnerName);
    } catch (err) {
      console.error(err);
    } finally {
      setPassingRemote(false);
    }
  };

  const handleRespondToRequest = async (req: ReadingRemoteRequest, approve: boolean) => {
    try {
      await respondToRemoteRequest(
        currentSession.id,
        req.id,
        approve,
        req.requesterId,
        req.requesterName
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteServer = async () => {
    if (!isHost) return;
    if (!window.confirm('Delete this server? All chats inside this server will also be permanently deleted.')) {
      return;
    }
    try {
      await deleteCoReadingServer(currentSession.id);
      onExitSession();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || sendingChat || isEnded) return;
    setSendingChat(true);
    setInputText('');
    setChatNotice('');
    try {
      await sendReadingSessionChatMessage(currentSession.id, currentUser, text);

      // Check if the message is a RedCode to load/switch the book on the big screen
      const codeCandidate = extractRedCodeCandidate(text);
      if (codeCandidate) {
        const matched = allBooks.find(
          (b) => (b.redCode || '').trim().toUpperCase() === codeCandidate
        );
        if (matched) {
          await switchSessionBook(currentSession.id, matched);
          await sendReadingSessionChatMessage(
            currentSession.id,
            currentUser,
            `📖 Loaded "${matched.title}" (RedCode: ${codeCandidate})`
          );
          setChatNotice(`Loaded "${matched.title}"`);
          setTimeout(() => setChatNotice(''), 3000);
        }
      }
    } catch (err) {
      console.error(err);
      setInputText(text);
      setChatNotice('Could not send message.');
    } finally {
      setSendingChat(false);
    }
  };

  const headerTitle = book ? book.title : currentSession.bookTitle || 'Co-Reading Server';

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#0A0A0D] text-[#F4F4F6] overflow-hidden relative">
      <audio
        ref={voiceCall.remoteAudioRef}
        autoPlay
        playsInline
        style={{ position: 'fixed', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
      />
      {/* Ended / Deleted Server Overlay */}
      {isEnded && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="max-w-sm w-full rounded-2xl border border-[#2C2C35] bg-[#14141A] p-6 text-center text-white space-y-3 shadow-2xl">
            <h3 className="font-display text-lg font-bold">Server Closed</h3>
            <p className="text-xs text-white/65">
              This co-reading server and its temporary chats have been deleted.
            </p>
            <div className="flex flex-col gap-2">
              {book && (
                <button
                  type="button"
                  onClick={() => navigate(soloPath)}
                  className="w-full rounded-xl bg-[#E43136] py-2.5 text-xs font-semibold text-white hover:bg-[#C9272D] cursor-pointer"
                >
                  Read Solo
                </button>
              )}
              <button
                type="button"
                onClick={onExitSession}
                className="w-full rounded-xl border border-white/15 py-2.5 text-xs font-semibold text-white/85 hover:bg-white/5 cursor-pointer"
              >
                Back to Servers
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slim Top Control Header */}
      <header className="h-12 shrink-0 px-3 bg-[#121218] border-b border-[#24242E] flex items-center justify-between gap-2 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onExitSession}
            className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
            title="Back to Servers"
            aria-label="Back to Servers"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
              <h3 className="font-semibold text-xs sm:text-sm truncate text-white">{headerTitle}</h3>
            </div>
            <p className="text-[10px] text-white/55 truncate">
              with {partnerName} · {partnerOnline ? 'Online' : 'Offline'}
            </p>
          </div>
        </div>

        {/* Live Remote Controls + Voice Call + Host Delete */}
        <div className="flex items-center gap-1.5 shrink-0">
          {voiceCall.status === 'idle' ? (
            <button
              type="button"
              onClick={() => void voiceCall.startCall()}
              className="p-1.5 rounded-lg border border-[#343442] bg-[#1C1C26] text-emerald-400 hover:border-emerald-500 hover:bg-emerald-950/50 cursor-pointer"
              title="Start free voice call"
              aria-label="Start voice call"
            >
              <Phone className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void voiceCall.endCall()}
              className="px-2 py-1 rounded-lg bg-emerald-600/20 border border-emerald-500/60 text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              title="End voice call"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-mono tabular-nums">
                {voiceCall.status === 'connected' ? formatCallDuration(voiceCall.durationSec) : voiceCall.status}
              </span>
            </button>
          )}

          <div
            className={`hidden sm:flex px-2.5 py-1 rounded-lg border items-center gap-1.5 text-[11px] font-semibold ${
              isController
                ? 'bg-emerald-950/50 text-emerald-300 border-emerald-700/70'
                : 'bg-amber-950/50 text-amber-300 border-amber-700/70'
            }`}
          >
            <Radio className={`w-3 h-3 ${isController ? 'text-emerald-400 animate-pulse' : 'text-amber-400'}`} />
            <span>{isController ? 'You hold remote' : `${currentSession.activeControllerName} controls`}</span>
          </div>

          {isController ? (
            <button
              type="button"
              onClick={() => void handlePassRemote()}
              disabled={passingRemote}
              className="px-2.5 py-1.5 rounded-lg border border-[#343442] bg-[#1C1C26] text-[11px] font-semibold text-white hover:border-[#E43136] cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
              title={`Pass remote to ${partnerName}`}
            >
              <ArrowRightLeft className="w-3 h-3 text-[#E43136]" />
              <span className="hidden sm:inline">Pass Remote</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleRequestRemote()}
              disabled={requestCooldown}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-white bg-[#E43136] hover:bg-[#C9272D] disabled:opacity-50 cursor-pointer inline-flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" />
              <span>{requestSent ? 'Sent!' : 'Request'}</span>
            </button>
          )}

          {isHost && (
            <button
              type="button"
              onClick={() => void handleDeleteServer()}
              className="p-1.5 rounded-lg border border-[#343442] bg-[#1C1C26] text-white/70 hover:border-red-500 hover:text-red-400 cursor-pointer"
              title="Delete server & chats"
              aria-label="Delete server"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Subtle status strip */}
      {!isEnded && isWaiting && isHost && (
        <div className="shrink-0 flex items-center justify-between gap-2 bg-sky-950/60 border-b border-sky-800/70 px-3 py-1.5 text-[11px] text-sky-200">
          <span>Waiting for <strong>{partnerName}</strong> to accept your invite…</span>
        </div>
      )}

      {!isEnded && !partnerOnline && partnerEverJoined && (
        <div className="shrink-0 flex items-center justify-between gap-2 bg-amber-950/60 border-b border-amber-800/70 px-3 py-1.5 text-[11px] text-amber-200">
          <span><strong>{partnerName}</strong> disconnected.</span>
          {!isController && (
            <button
              type="button"
              disabled={takingRemote}
              onClick={() => void handleTakeRemote()}
              className="rounded bg-[#E43136] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#C9272D] cursor-pointer disabled:opacity-50"
            >
              {takingRemote ? 'Taking…' : 'Take Remote'}
            </button>
          )}
        </div>
      )}

      {/* Main Split: Mobile = Big Screen Top + Compact Chat Bottom | Desktop = Big Screen Left + Chat Right */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
        {/* ================= BIG BOOK / COMIC MONITOR ================= */}
        <div className="flex-[2] md:flex-none md:w-[72%] min-h-0 flex flex-col bg-[#08080B] border-b md:border-b-0 md:border-r border-[#24242E] overflow-hidden relative">
          {/* Reader Control Strip (visible only when a book is loaded) */}
          {book && (
            <div className="h-9 px-3 bg-[#14141C] border-b border-[#24242E] flex items-center justify-between text-[11px] shrink-0">
              <span className="font-semibold text-white/85 truncate">
                {book.format === 'pdf' || isGraphicNovel
                  ? `Page ${currentSession.currentPage}`
                  : currentChapterObj?.title || `Chapter ${currentSession.currentChapter}`}
              </span>

              {isController ? (
                <div className="flex items-center gap-1.5">
                  {book.format === 'pdf' || isGraphicNovel ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handlePageChange(Math.max(1, currentSession.currentPage - 1))}
                        disabled={currentSession.currentPage <= 1}
                        className="p-1 rounded bg-[#23232F] border border-[#38384A] text-white hover:border-[#E43136] cursor-pointer disabled:opacity-40"
                        aria-label="Previous page"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-white px-1">{currentSession.currentPage}</span>
                      <button
                        type="button"
                        onClick={() => handlePageChange(currentSession.currentPage + 1)}
                        className="p-1 rounded bg-[#23232F] border border-[#38384A] text-white hover:border-[#E43136] cursor-pointer"
                        aria-label="Next page"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleChapterChange(Math.max(1, currentSession.currentChapter - 1))}
                        disabled={currentSession.currentChapter <= 1}
                        className="p-1 rounded bg-[#23232F] border border-[#38384A] text-white hover:border-[#E43136] cursor-pointer disabled:opacity-40"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-white px-1">Ch. {currentSession.currentChapter}</span>
                      <button
                        type="button"
                        onClick={() =>
                          handleChapterChange(
                            Math.min(chapters.length || 1, currentSession.currentChapter + 1)
                          )
                        }
                        disabled={currentSession.currentChapter >= Math.max(1, chapters.length)}
                        className="p-1 rounded bg-[#23232F] border border-[#38384A] text-white hover:border-[#E43136] cursor-pointer disabled:opacity-40"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1 text-[10px] text-amber-300/90">
                  <Lock className="w-3 h-3" />
                  <span>Synced with {currentSession.activeControllerName}</span>
                </div>
              )}
            </div>
          )}

          {/* Screen Content */}
          {!book ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#120D14] via-[#0A0A0D] to-[#0D111A]">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E43136]/15 text-[#E43136] border border-[#E43136]/30">
                <BookOpen className="h-7 w-7" />
              </div>
              <h2 className="font-display text-base sm:text-lg font-bold text-white">
                Ready to Read Together
              </h2>
              <p className="mt-1.5 max-w-xs text-xs text-white/60 leading-relaxed">
                Send any book’s <strong className="text-white">RedCode</strong> in chat (example:{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">
                  LSZGNU
                </code>
                ) to load it live on this screen.
              </p>
            </div>
          ) : isGraphicNovel && book.fileURL ? (
            <div className="flex-1 min-h-0 overflow-hidden bg-[#08080B]">
              <ComicFlipReader
                key={`${book.id}-${isController ? 'ctrl' : currentSession.currentPage}`}
                bookId={book.id}
                fileURL={book.fileURL}
                initialPage={currentSession.currentPage || 1}
                onPageChange={(page) => {
                  if (isController) void handlePageChange(page);
                }}
              />
            </div>
          ) : book.format === 'pdf' && book.fileURL ? (
            <div className="flex-1 min-h-0 overflow-y-auto bg-[#0E0E12] p-2 sm:p-4">
              <PdfCanvasReader
                key={book.id}
                bookId={book.id}
                bookTitle={book.title}
                authorName={book.authorName}
                fileURL={book.fileURL}
                chapters={chapters}
                initialPage={currentSession.currentPage || 1}
                readerTheme="dark"
                bookmarkedPages={[]}
                onPageChange={(page) => {
                  if (isController) void handlePageChange(page);
                }}
                onTogglePageBookmark={() => {}}
                onSwitchToTextMode={() => {}}
              />
            </div>
          ) : (
            <div
              ref={textScrollRef}
              onScroll={handleTextScroll}
              className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-8 bg-[#0E0E12]"
            >
              <div className="max-w-2xl mx-auto py-2">
                <h2 className="text-lg sm:text-2xl font-serif font-bold text-white mb-4">
                  {currentChapterObj?.title || `Chapter ${currentSession.currentChapter}`}
                </h2>
                <div className="font-serif text-sm sm:text-base leading-relaxed text-white/90 whitespace-pre-wrap">
                  {currentChapterObj?.content || 'Loading chapter content...'}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ================= LIVE CHAT PANEL (compact bottom on mobile, right side on desktop) ================= */}
        <div className="flex-[1] min-h-[180px] max-h-[38vh] md:max-h-none md:min-h-0 md:flex-none md:w-[28%] flex flex-col bg-[#101016] overflow-hidden">
          {/* Desktop participants bar */}
          <div className="hidden md:flex p-2.5 bg-[#14141C] border-b border-[#24242E] items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <UserAvatar photoURL={currentUser.photoURL} name={currentUser.displayName} size="xs" />
              <span className="text-[11px] font-semibold text-white truncate">
                You {isController ? '· Remote' : ''}
              </span>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className={`text-[11px] font-semibold truncate ${partnerOnline ? 'text-emerald-400' : 'text-white/50'}`}>
                {partnerName}
              </span>
              <UserAvatar photoURL={partnerAvatar} name={partnerName} size="xs" />
            </div>
          </div>

          {/* Live Voice Call Banner (Incoming / Calling / Ongoing with timer + End Call) */}
          <VoiceCallChatBanner
            status={voiceCall.status}
            callerName={voiceCall.callerName}
            durationSec={voiceCall.durationSec}
            muted={voiceCall.muted}
            speakerMuted={voiceCall.speakerMuted}
            audioBlocked={voiceCall.audioBlocked}
            iceState={voiceCall.iceState}
            errorMsg={voiceCall.errorMsg}
            onAccept={() => void voiceCall.acceptCall()}
            onDecline={() => void voiceCall.declineCall()}
            onToggleMute={voiceCall.toggleMute}
            onToggleSpeaker={voiceCall.toggleSpeaker}
            onTapAudio={() => void voiceCall.playRemoteAudio()}
            onEnd={() => void voiceCall.endCall()}
          />

          {/* Pending Remote Request Banner */}
          {isController && pendingRequests.length > 0 && (
            <div className="px-2.5 py-2 bg-amber-950/70 border-b border-amber-700/70 flex items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] text-amber-100 truncate">
                <strong>{pendingRequests[0].requesterName}</strong> wants remote
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleRespondToRequest(pendingRequests[0], true)}
                  className="px-2 py-0.5 rounded bg-emerald-600 text-[10px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  Pass
                </button>
                <button
                  type="button"
                  onClick={() => void handleRespondToRequest(pendingRequests[0], false)}
                  className="px-2 py-0.5 rounded bg-white/10 text-[10px] text-white/80 hover:bg-white/20 cursor-pointer"
                >
                  No
                </button>
              </div>
            </div>
          )}

          {/* Chat messages */}
          <div className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 space-y-1.5">
            {chatMessages.length === 0 ? (
              <p className="py-3 text-center text-[11px] text-white/45">
                Type a message or drop a RedCode (e.g. LSZGNU) to load a book.
              </p>
            ) : (
              chatMessages.map((msg) => {
                const isMine = msg.senderId === currentUser.uid;
                const isSystem = msg.text.startsWith('📖 ');
                const isCallEvent = msg.text.startsWith('📞 ');
                if (isSystem || isCallEvent) {
                  return (
                    <div
                      key={msg.id}
                      className={`rounded-lg px-2.5 py-1 text-center text-[10px] font-medium border ${
                        isCallEvent
                          ? 'bg-sky-500/10 border-sky-500/30 text-sky-200'
                          : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                      }`}
                    >
                      {msg.text}
                    </div>
                  );
                }
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    {!isMine && (
                      <span className="text-[9px] font-semibold text-white/50 ml-1">
                        {msg.senderName}
                      </span>
                    )}
                    <div
                      className={`px-2.5 py-1 rounded-2xl text-[11px] sm:text-xs max-w-[88%] break-words ${
                        isMine
                          ? 'bg-[#E43136] text-white rounded-tr-xs'
                          : 'bg-[#1E1E2A] text-white/95 border border-[#2C2C3C] rounded-tl-xs'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatScrollRef} />
          </div>

          {chatNotice && (
            <div className="px-2.5 py-1 text-[10px] font-medium text-emerald-300 bg-emerald-950/50 border-t border-emerald-800/50">
              {chatNotice}
            </div>
          )}

          {/* Chat Composer */}
          <form
            onSubmit={(e) => void handleSendChat(e)}
            className="p-2 bg-[#14141C] border-t border-[#24242E] flex items-center gap-1.5 shrink-0"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Chat or paste RedCode..."
              maxLength={500}
              className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-full bg-[#1E1E2A] border border-[#303040] text-white placeholder-white/40 outline-none focus:border-[#E43136]"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || sendingChat}
              aria-label="Send message"
              className="p-2 rounded-full bg-[#E43136] text-white hover:bg-[#C9272D] disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
