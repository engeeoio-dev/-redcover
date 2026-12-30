import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Send,
  ChevronLeft,
  ChevronRight,
  Radio,
  Lock,
  LogOut,
  Sparkles,
  MessageCircle,
  BookOpen,
  ArrowRightLeft,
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
  endReadingSession,
  sendReadingSessionChatMessage,
  subscribeReadingSessionChat,
  trackReadingSessionPresence,
  ReadingSessionChatMessage,
} from '../../services/firebase/readingSessionService';
import { PdfCanvasReader } from '../reader/PdfCanvasReader';
import { ComicFlipReader } from '../reader/ComicFlipReader';
import { doc, onSnapshot, collection, query, where, limit } from 'firebase/firestore';
import { db } from '../../services/firebase/firebaseConfig';

interface SharedReadingSessionViewProps {
  session: ReadingSession;
  book: Book;
  chapters: Chapter[];
  currentUser: UserProfile;
  remoteUser?: UserProfile;
  onExitSession: () => void;
}

export const SharedReadingSessionView: React.FC<SharedReadingSessionViewProps> = ({
  session,
  book,
  chapters,
  currentUser,
  remoteUser,
  onExitSession,
}) => {
  const navigate = useNavigate();
  const [currentSession, setCurrentSession] = useState<ReadingSession>(session);
  const [waitExpired, setWaitExpired] = useState(false);
  const [waitSecondsLeft, setWaitSecondsLeft] = useState(600);
  const sessionMountTimeRef = useRef(Date.now());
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
  const [mobilePane, setMobilePane] = useState<'reader' | 'chat'>('reader');
  const [unreadChat, setUnreadChat] = useState(0);

  const textScrollRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const scrollSyncTimerRef = useRef<number | null>(null);
  const prevMsgCountRef = useRef(0);

  // Real-time synchronization of reading session document
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'readingSessions', session.id), (snap) => {
      if (snap.exists()) {
        setCurrentSession(snap.data() as ReadingSession);
      }
    });
    return () => unsub();
  }, [session.id]);

  // Real-time synchronization of remote requests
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

  // Real-time in-session live chat via Firebase RTDB
  useEffect(() => {
    return subscribeReadingSessionChat(session.id, (msgs) => {
      setChatMessages(msgs);
      if (msgs.length > prevMsgCountRef.current) {
        const last = msgs[msgs.length - 1];
        if (mobilePane !== 'chat' && last?.senderId !== currentUser.uid && prevMsgCountRef.current > 0) {
          setUnreadChat((c) => c + (msgs.length - prevMsgCountRef.current));
        }
        setTimeout(() => {
          chatScrollRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      }
      prevMsgCountRef.current = msgs.length;
    });
  }, [session.id, currentUser.uid, mobilePane]);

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
  const isEnded = currentSession.status === 'ended';
  const isWaiting = currentSession.status === 'waiting';
  const isGraphicNovel = book.contentType === 'graphic_novel';
  const partnerOnline = Boolean(partnerId && onlineUids.has(partnerId));
  const soloPath = isGraphicNovel ? `/graphic-novel/${book.id}` : `/read/${book.id}`;

  // 10-minute auto-expire countdown while waiting for partner to accept
  useEffect(() => {
    if (!isWaiting || !isHost) return;
    const rawCreated = (currentSession as { createdAt?: unknown }).createdAt;
    const createdMs =
      rawCreated && typeof rawCreated === 'object' && 'toMillis' in rawCreated && typeof (rawCreated as { toMillis: () => number }).toMillis === 'function'
        ? (rawCreated as { toMillis: () => number }).toMillis()
        : typeof rawCreated === 'string' && !Number.isNaN(Date.parse(rawCreated))
        ? Date.parse(rawCreated)
        : sessionMountTimeRef.current;
    const deadlineMs = createdMs + 10 * 60 * 1000;

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setWaitSecondsLeft(remaining);
      if (remaining === 0) {
        setWaitExpired(true);
        void endReadingSession(currentSession.id).catch(() => {});
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [isWaiting, isHost, currentSession.id, currentSession.createdAt]);

  const formatWaitTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  // Track real-time RTDB presence so unexpected disconnects / tab closes are detected immediately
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

  // Apply synced scroll position smoothly for non-controller in text mode
  useEffect(() => {
    if (isController || book.format === 'pdf' || isGraphicNovel) return;
    const el = textScrollRef.current;
    if (!el) return;
    const pct = Math.max(0, Math.min(100, Number(currentSession.scrollPosition) || 0));
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollTo({ top: Math.round((pct / 100) * maxScroll), behavior: 'smooth' });
  }, [isController, book.format, isGraphicNovel, currentSession.scrollPosition, currentSession.currentChapter]);

  // Controller action: sync text scroll percentage (debounced)
  const handleTextScroll = useCallback(() => {
    if (!isController || isEnded) return;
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
    currentSession.id,
    currentSession.currentChapter,
    currentSession.currentPage,
    currentUser.uid,
  ]);

  const handleChapterChange = async (newChapter: number) => {
    if (!isController || isEnded) return;
    try {
      await updateReadingPosition(currentSession.id, currentUser.uid, newChapter, 1, 0);
    } catch (err) {
      console.error(err);
    }
  };

  const handlePageChange = async (newPage: number) => {
    if (!isController || isEnded) return;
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

  const handleEndOrExit = async () => {
    if (!isEnded && window.confirm('End this co-reading session for both readers?')) {
      try {
        await endReadingSession(currentSession.id);
      } catch (err) {
        console.error(err);
      }
    }
    onExitSession();
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || sendingChat) return;
    setSendingChat(true);
    setInputText('');
    try {
      await sendReadingSessionChatMessage(currentSession.id, currentUser, text);
    } catch (err) {
      console.error(err);
      setInputText(text);
    } finally {
      setSendingChat(false);
    }
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#FAFAFB] dark:bg-[#0A0A0D] text-[#202020] dark:text-[#F4F4F6] overflow-hidden relative">
      {/* Ended / Timed-out Session Overlay */}
      {isEnded && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="max-w-sm w-full rounded-2xl border border-[#2C2C35] bg-[#14141A] p-6 text-center text-white space-y-3 shadow-2xl">
            <h3 className="font-display text-lg font-bold">
              {waitExpired ? "Partner Didn't Join" : 'Session Ended'}
            </h3>
            <p className="text-xs text-white/65">
              {waitExpired
                ? `${partnerName} did not join within 10 minutes. You can continue reading solo.`
                : <>This co-reading session for <strong>{book.title}</strong> has ended.</>}
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => navigate(soloPath)}
                className="w-full rounded-xl bg-[#E43136] py-2.5 text-xs font-semibold text-white hover:bg-[#C9272D] cursor-pointer"
              >
                Read Solo
              </button>
              <button
                type="button"
                onClick={onExitSession}
                className="w-full rounded-xl border border-white/15 py-2.5 text-xs font-semibold text-white/80 hover:bg-white/5 cursor-pointer"
              >
                Back to Hub
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Session Control Header */}
      <div className="h-14 shrink-0 px-3 sm:px-4 bg-white dark:bg-[#121217] border-b border-[#E5E5EB] dark:border-[#22222A] flex items-center justify-between gap-2 z-30 shadow-2xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => void handleEndOrExit()}
            className="p-1.5 rounded-lg text-[#6E6E77] hover:text-[#E43136] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer shrink-0"
            title="End & Exit Session"
            aria-label="End and exit session"
          >
            <LogOut className="w-4 h-4" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="flex h-2 w-2 relative shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <h3 className="font-bold text-xs sm:text-sm truncate">{book.title}</h3>
            </div>
            <p className="text-[10px] text-[#6E6E77] dark:text-[#9E9EA8] truncate">
              Co-Reading with {partnerName}
            </p>
          </div>
        </div>

        {/* Remote Controller Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className={`hidden sm:flex px-2.5 py-1.5 rounded-xl border items-center gap-1.5 text-[11px] font-semibold ${
              isController
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800'
                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400 border-amber-300 dark:border-amber-800'
            }`}
          >
            <Radio
              className={`w-3.5 h-3.5 ${isController ? 'text-emerald-600 animate-pulse' : 'text-amber-500'}`}
            />
            <span>{isController ? 'You have remote' : `${currentSession.activeControllerName} controls`}</span>
          </div>

          {isController ? (
            <button
              type="button"
              onClick={() => void handlePassRemote()}
              disabled={passingRemote}
              className="px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#DDDDE3] dark:border-[#333340] bg-white dark:bg-[#1B1B24] text-[11px] font-semibold hover:border-[#E43136] transition-colors cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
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
              className="px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] font-semibold text-white bg-[#E43136] hover:bg-[#D92D32] transition-colors disabled:opacity-50 cursor-pointer inline-flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" />
              <span>{requestSent ? 'Sent!' : 'Request'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Waiting for Partner Banner (10-min auto-expire countdown) */}
      {!isEnded && isWaiting && isHost && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-sky-300/60 bg-sky-50 px-3 sm:px-4 py-2 text-xs text-sky-900 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-200 z-20">
          <span>
            Waiting for <strong>{partnerName}</strong> to join…{' '}
            <strong className="font-mono tabular-nums">({formatWaitTime(waitSecondsLeft)})</strong>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate(soloPath)}
              className="rounded-lg bg-[#E43136] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#C9272D] cursor-pointer"
            >
              Read Solo
            </button>
            <button
              type="button"
              onClick={() => void handleEndOrExit()}
              className="rounded-lg border border-sky-400/50 px-2.5 py-1 text-[11px] font-semibold hover:bg-sky-500/15 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Partner Offline / Disconnect Banner */}
      {!isEnded && !partnerOnline && partnerEverJoined && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-amber-300/60 bg-amber-50 px-3 sm:px-4 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 z-20">
          <span>
            <strong>{partnerName}</strong> went offline or disconnected.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {!isController && (
              <button
                type="button"
                disabled={takingRemote}
                onClick={() => void handleTakeRemote()}
                className="rounded-lg bg-[#E43136] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#C9272D] disabled:opacity-50 cursor-pointer"
              >
                {takingRemote ? 'Taking…' : 'Take Remote'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleEndOrExit()}
              className="rounded-lg border border-amber-400/50 px-2.5 py-1 text-[11px] font-semibold hover:bg-amber-500/15 cursor-pointer"
            >
              End Session
            </button>
          </div>
        </div>
      )}

      {/* Mobile Reader / Chat Switcher */}
      <div className="flex md:hidden border-b border-[#E5E5EB] dark:border-[#22222A] bg-white dark:bg-[#121217] shrink-0">
        <button
          type="button"
          onClick={() => setMobilePane('reader')}
          className={`flex-1 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            mobilePane === 'reader'
              ? 'border-[#E43136] text-[#E43136]'
              : 'border-transparent text-[#6E6E77]'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          Reader
        </button>
        <button
          type="button"
          onClick={() => {
            setMobilePane('chat');
            setUnreadChat(0);
          }}
          className={`flex-1 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            mobilePane === 'chat'
              ? 'border-[#E43136] text-[#E43136]'
              : 'border-transparent text-[#6E6E77]'
          }`}
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>Chat</span>
          {unreadChat > 0 && (
            <span className="rounded-full bg-[#E43136] px-1.5 py-0.5 text-[9px] font-bold text-white leading-none">
              {unreadChat}
            </span>
          )}
        </button>
      </div>

      {/* Main Co-Reading Layout */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
        {/* ================= 62% BOOK / COMIC READER AREA ================= */}
        <div
          className={`${
            mobilePane === 'reader' ? 'flex' : 'hidden'
          } md:flex flex-1 md:flex-none md:w-[62%] min-h-0 flex-col bg-white dark:bg-[#0D0D12] md:border-r border-[#E5E5EB] dark:border-[#22222A] overflow-hidden relative`}
        >
          {/* Reader Sub-bar */}
          <div className="h-10 px-4 bg-[#F9F9FB] dark:bg-[#14141B] border-b border-[#E5E5EB] dark:border-[#22222A] flex items-center justify-between text-xs shrink-0">
            <span className="font-semibold text-[#6E6E77] dark:text-[#9E9EA8] truncate">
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
                      className="p-1 rounded bg-white dark:bg-[#1E1E28] border border-[#DDDDE3] dark:border-[#2E2E3A] hover:border-[#E43136] cursor-pointer disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[11px] font-mono px-1">{currentSession.currentPage}</span>
                    <button
                      type="button"
                      onClick={() => handlePageChange(currentSession.currentPage + 1)}
                      className="p-1 rounded bg-white dark:bg-[#1E1E28] border border-[#DDDDE3] dark:border-[#2E2E3A] hover:border-[#E43136] cursor-pointer"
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
                      className="p-1 rounded bg-white dark:bg-[#1E1E28] border border-[#DDDDE3] dark:border-[#2E2E3A] hover:border-[#E43136] cursor-pointer disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[11px] font-mono px-1">Ch. {currentSession.currentChapter}</span>
                    <button
                      type="button"
                      onClick={() =>
                        handleChapterChange(
                          Math.min(chapters.length || 1, currentSession.currentChapter + 1)
                        )
                      }
                      disabled={currentSession.currentChapter >= Math.max(1, chapters.length)}
                      className="p-1 rounded bg-white dark:bg-[#1E1E28] border border-[#DDDDE3] dark:border-[#2E2E3A] hover:border-[#E43136] cursor-pointer disabled:opacity-40"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1 text-[11px] text-[#8E8E98]">
                <Lock className="w-3 h-3 text-amber-500" />
                <span>Synced with {currentSession.activeControllerName}</span>
              </div>
            )}
          </div>

          {/* Reader Content */}
          {isGraphicNovel && book.fileURL ? (
            <div className="flex-1 min-h-0 overflow-hidden bg-[#09090D]">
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
            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6">
              <PdfCanvasReader
                bookId={book.id}
                bookTitle={book.title}
                authorName={book.authorName}
                fileURL={book.fileURL}
                chapters={chapters}
                initialPage={currentSession.currentPage || 1}
                readerTheme="light"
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
              className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-8"
            >
              <div className="max-w-2xl mx-auto py-4">
                <h2 className="text-xl sm:text-2xl font-serif font-bold text-[#202020] dark:text-[#F4F4F6] mb-6">
                  {currentChapterObj?.title || `Chapter ${currentSession.currentChapter}`}
                </h2>
                <div className="prose dark:prose-invert font-serif text-sm sm:text-base leading-relaxed whitespace-pre-wrap">
                  {currentChapterObj?.content || 'Loading chapter content...'}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ================= 38% LIVE CHAT & PARTICIPANTS AREA ================= */}
        <div
          className={`${
            mobilePane === 'chat' ? 'flex' : 'hidden'
          } md:flex flex-1 md:flex-none md:w-[38%] min-h-0 flex-col bg-[#F9F9FB] dark:bg-[#101016] overflow-hidden`}
        >
          {/* Participants Bar */}
          <div className="p-3 bg-white dark:bg-[#14141C] border-b border-[#E5E5EB] dark:border-[#22222A] flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="relative shrink-0">
                <UserAvatar photoURL={currentUser.photoURL} name={currentUser.displayName} size="sm" />
                <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-emerald-500 ring-1 ring-white" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#202020] dark:text-white truncate">
                  You
                </div>
                <div className="text-[10px] text-[#8E8E98]">
                  {isController ? 'Controller' : 'Reading'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <div className="min-w-0 text-right">
                <div className="text-xs font-semibold text-[#202020] dark:text-white truncate">
                  {partnerName}
                </div>
                <div className={`text-[10px] ${partnerOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#8E8E98]'}`}>
                  {partnerOnline ? (!isController ? 'Controller · Online' : 'Online') : 'Offline'}
                </div>
              </div>
              <div className="relative shrink-0">
                <UserAvatar photoURL={partnerAvatar} name={partnerName} size="sm" />
                <span
                  className={`absolute bottom-0 right-0 w-2 h-2 rounded-full ring-1 ring-white ${
                    partnerOnline ? 'bg-emerald-500' : 'bg-[#8E8E98]'
                  }`}
                />
              </div>
            </div>
          </div>

          {/* Pending Remote Request Alert (Controller view) */}
          {isController && pendingRequests.length > 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-300 dark:border-amber-800 flex items-center justify-between gap-2 shrink-0">
              <div className="text-xs text-amber-900 dark:text-amber-200">
                <strong>{pendingRequests[0].requesterName}</strong> wants the remote control.
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleRespondToRequest(pendingRequests[0], true)}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 cursor-pointer"
                >
                  Pass Remote
                </button>
                <button
                  type="button"
                  onClick={() => void handleRespondToRequest(pendingRequests[0], false)}
                  className="px-2 py-1 rounded-lg text-xs font-medium text-[#6E6E77] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  Decline
                </button>
              </div>
            </div>
          )}

          {/* Real-time Chat Messages */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
            {chatMessages.length === 0 ? (
              <div className="text-center py-8 text-xs text-[#8E8E98]">
                <p className="font-semibold text-xs text-[#202020] dark:text-white mb-0.5">
                  Live Co-Reading Chat
                </p>
                <p>Messages sync instantly between both readers.</p>
              </div>
            ) : (
              chatMessages.map((msg) => {
                const isMine = msg.senderId === currentUser.uid;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    {!isMine && (
                      <span className="text-[10px] font-semibold text-[#6E6E77] dark:text-[#9E9EA8] ml-1 mb-0.5">
                        {msg.senderName}
                      </span>
                    )}
                    <div
                      className={`px-3 py-1.5 rounded-2xl text-xs max-w-[85%] break-words shadow-2xs ${
                        isMine
                          ? 'bg-[#E43136] text-white rounded-tr-xs'
                          : 'bg-white dark:bg-[#1E1E28] text-[#202020] dark:text-[#F4F4F6] border border-[#E5E5EB] dark:border-[#2C2C3A] rounded-tl-xs'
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

          {/* Chat Composer */}
          <form
            onSubmit={(e) => void handleSendChat(e)}
            className="p-2.5 bg-white dark:bg-[#14141C] border-t border-[#E5E5EB] dark:border-[#22222A] flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Chat while reading..."
              maxLength={500}
              className="flex-1 px-3 py-2 text-xs rounded-full bg-[#F4F4F6] dark:bg-[#1B1B24] outline-none text-[#202020] dark:text-[#F4F4F6] focus:ring-1 focus:ring-[#E43136]"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || sendingChat}
              aria-label="Send message"
              className="p-2 rounded-full bg-[#E43136] text-white hover:bg-[#D92D32] transition-colors disabled:opacity-40 cursor-pointer shrink-0 shadow-2xs"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
