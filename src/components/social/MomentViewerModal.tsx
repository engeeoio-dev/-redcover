import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Bookmark, BookmarkCheck, Pin, Trash2, Send, ChevronLeft, ChevronRight, Heart, Eye } from 'lucide-react';
import { useRedcover } from '../../contexts/RedcoverContext';
import { Moment } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import {
  deleteExpiredMoment,
  recordMomentView,
  toggleMomentLike,
} from '../../services/firebase/momentsService';
import { MOMENT_BACKGROUNDS, MOMENT_FONTS, parseMomentTextStyle } from './momentStyles';

interface MomentViewerModalProps {
  moment: Moment;
  momentsQueue?: Moment[];
  initialQueueIndex?: number;
  onClose: () => void;
  currentUserId: string;
  onMarkViewed?: (momentId: string) => void;
  viewerMode?: 'feed' | 'saved' | 'pinned';
}

type MomentCard =
  | { key: string; kind: 'photo'; url: string }
  | { key: string; kind: 'text'; text: string };

const QUICK_REACTIONS = ['❤️', '🔥', '😂', '👏', '📚', '✨'];

function formatRelative(iso: string): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return 'Just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return new Date(iso).toLocaleDateString();
}

export const MomentViewerModal: React.FC<MomentViewerModalProps> = ({
  moment: initialMoment,
  momentsQueue,
  initialQueueIndex = 0,
  onClose,
  currentUserId,
  onMarkViewed,
  viewerMode = 'feed',
}) => {
  const {
    users,
    savedMoments,
    saveMomentToForYou,
    unsaveMoment,
    toggleMomentHighlight,
    replyToMoment,
    addToast,
  } = useRedcover();
  const navigate = useNavigate();
  const queue = useMemo(
    () => (momentsQueue && momentsQueue.length > 0 ? momentsQueue : [initialMoment]),
    [momentsQueue, initialMoment]
  );
  const [queueIndex, setQueueIndex] = useState(
    Math.max(0, Math.min(queue.length - 1, initialQueueIndex))
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);
  const [paused, setPaused] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [viewersSheetOpen, setViewersSheetOpen] = useState(false);
  const [likedOverride, setLikedOverride] = useState<Record<string, boolean>>({});
  const recordedViewsRef = useRef<Set<string>>(new Set());
  const [progress, setProgress] = useState(0);
  const elapsedRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);

  const moment = queue[queueIndex] || initialMoment;
  const isAuthor = moment.authorId === currentUserId;
  const isSavedInContext =
    moment.savedBy.includes(currentUserId) || savedMoments.some((m) => m.id === moment.id);
  const isHighlightedInContext =
    (moment.highlightedBy || []).includes(currentUserId) ||
    savedMoments.some((m) => m.id === moment.id && (m.highlightedBy || []).includes(currentUserId));
  const [savedOverride, setSavedOverride] = useState<Record<string, boolean>>({});
  const [highlightOverride, setHighlightOverride] = useState<Record<string, boolean>>({});
  const isSaved = savedOverride[moment.id] ?? isSavedInContext;
  const isHighlighted = highlightOverride[moment.id] ?? isHighlightedInContext;
  const isLiked = likedOverride[moment.id] ?? (moment.likedBy || []).includes(currentUserId);

  const viewerIds = useMemo(() => {
    const set = new Set<string>([
      ...(moment.viewedBy || []),
      ...(moment.likedBy || []),
    ]);
    set.delete(moment.authorId);
    return Array.from(set);
  }, [moment.viewedBy, moment.likedBy, moment.authorId]);

  const likedIdsSet = useMemo(() => new Set(moment.likedBy || []), [moment.likedBy]);

  useEffect(() => {
    if (moment?.id && onMarkViewed) {
      onMarkViewed(moment.id);
    }
    if (
      moment?.id &&
      currentUserId &&
      moment.authorId !== currentUserId &&
      !recordedViewsRef.current.has(moment.id)
    ) {
      recordedViewsRef.current.add(moment.id);
      void recordMomentView(moment.id, currentUserId).catch(() => {});
    }
  }, [moment?.id, moment?.authorId, currentUserId, onMarkViewed]);

  useEffect(() => {
    const onHardwareBack = (event: Event) => {
      event.preventDefault();
      if (viewersSheetOpen) setViewersSheetOpen(false);
      else if (zoomOpen) setZoomOpen(false);
      else onClose();
    };
    window.addEventListener('redcover:hardware-back', onHardwareBack);
    return () => window.removeEventListener('redcover:hardware-back', onHardwareBack);
  }, [viewersSheetOpen, zoomOpen, onClose]);

  const handleToggleLike = async () => {
    if (!currentUserId || isAuthor) return;
    const nextLiked = !isLiked;
    setLikedOverride((prev) => ({ ...prev, [moment.id]: nextLiked }));
    try {
      await toggleMomentLike(moment.id, currentUserId, nextLiked);
    } catch {
      setLikedOverride((prev) => ({ ...prev, [moment.id]: !nextLiked }));
      addToast('Could not update like right now.', 'error');
    }
  };

  const cards: MomentCard[] = useMemo(() => {
    const list: MomentCard[] = moment.photos.map((url, i) => ({
      key: `${moment.id}-photo-${i}`,
      kind: 'photo',
      url,
    }));
    if (moment.text.trim()) {
      list.push({ key: `${moment.id}-text`, kind: 'text', text: moment.text });
    }
    if (list.length === 0) {
      list.push({ key: `${moment.id}-empty`, kind: 'text', text: moment.authorName });
    }
    return list;
  }, [moment.id, moment.photos, moment.text, moment.authorName]);

  const activeCard = cards[currentIndex] || cards[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomOpen) setZoomOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomOpen, onClose]);

  useEffect(() => {
    elapsedRef.current = 0;
    lastTickRef.current = null;
    setProgress(0);
  }, [currentIndex, queueIndex]);

  const goNext = () => {
    if (currentIndex < cards.length - 1) {
      setCurrentIndex((i) => i + 1);
    } else if (queueIndex < queue.length - 1) {
      setQueueIndex((q) => q + 1);
      setCurrentIndex(0);
    } else {
      onClose();
    }
  };

  const goPrev = () => {
    if (currentIndex > 0) {
      setCurrentIndex((i) => i - 1);
    } else if (queueIndex > 0) {
      setQueueIndex((q) => q - 1);
      setCurrentIndex(0);
    }
  };

  useEffect(() => {
    if (paused || zoomOpen || viewersSheetOpen) {
      lastTickRef.current = null;
      return;
    }
    const duration = activeCard?.kind === 'text' ? 7000 : 5000;
    let raf = 0;
    const tick = (now: number) => {
      if (lastTickRef.current === null) lastTickRef.current = now;
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;
      elapsedRef.current = Math.min(duration, elapsedRef.current + delta);
      const ratio = elapsedRef.current / duration;
      setProgress(ratio);
      if (ratio >= 1) {
        goNext();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      lastTickRef.current = null;
    };
  }, [currentIndex, queueIndex, cards.length, queue.length, paused, zoomOpen, viewersSheetOpen, activeCard]);

  const handleSaveToggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (isSaved) {
        await unsaveMoment(moment.id);
        setSavedOverride((prev) => ({ ...prev, [moment.id]: false }));
        setHighlightOverride((prev) => ({ ...prev, [moment.id]: false }));
        if (viewerMode === 'saved') {
          if (queue.length > 1) {
            if (queueIndex < queue.length - 1) setQueueIndex((q) => q + 1);
            else setQueueIndex((q) => Math.max(0, q - 1));
            setCurrentIndex(0);
          } else {
            onClose();
          }
        }
      } else {
        await saveMomentToForYou(moment.id);
        setSavedOverride((prev) => ({ ...prev, [moment.id]: true }));
      }
    } catch {
      addToast('Failed to update saved moment.', 'error');
    }
  };

  const handleHighlightToggle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !isHighlighted;
    try {
      if (next && !isSaved) {
        await saveMomentToForYou(moment.id);
        setSavedOverride((prev) => ({ ...prev, [moment.id]: true }));
      }
      await toggleMomentHighlight(moment.id, next);
      setHighlightOverride((prev) => ({ ...prev, [moment.id]: next }));
      if (viewerMode === 'pinned' && !next) {
        if (queue.length > 1) {
          if (queueIndex < queue.length - 1) setQueueIndex((q) => q + 1);
          else setQueueIndex((q) => Math.max(0, q - 1));
          setCurrentIndex(0);
        } else {
          onClose();
        }
      }
    } catch {
      addToast('Failed to update pinned moment.', 'error');
    }
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Delete this moment?')) return;
    try {
      await deleteExpiredMoment(moment.id, moment.photos);
      addToast('Moment deleted.', 'success');
      if (queue.length > 1) {
        if (queueIndex < queue.length - 1) setQueueIndex((q) => q + 1);
        else setQueueIndex((q) => Math.max(0, q - 1));
        setCurrentIndex(0);
      } else {
        onClose();
      }
    } catch {
      addToast('Failed to delete moment.', 'error');
    }
  };

  const sendQuickOrTextReply = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || submittingReply) return;
    setSubmittingReply(true);
    try {
      await replyToMoment(moment, clean);
      setReplyText('');
      addToast('Sent to chat!', 'success');
    } catch {
      addToast('Could not send reply.', 'error');
    } finally {
      setSubmittingReply(false);
    }
  };

  const canGoPrev = currentIndex > 0 || queueIndex > 0;
  const canGoNext = currentIndex < cards.length - 1 || queueIndex < queue.length - 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-0 sm:p-4">
      <div
        className="rc-chat-appearance relative w-full max-w-md h-full sm:h-[85vh] bg-[#0A0A0D] sm:rounded-3xl overflow-hidden flex flex-col shadow-2xl border border-white/10"
        onMouseDown={() => setPaused(true)}
        onMouseUp={() => setPaused(false)}
        onTouchStart={() => setPaused(true)}
        onTouchEnd={() => setPaused(false)}
      >
        {/* Progress bars */}
        <div className="absolute top-0 inset-x-0 z-30 flex gap-1.5 p-3 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
          {cards.map((card, idx) => {
            const fillWidth =
              idx < currentIndex ? 100 : idx === currentIndex ? Math.round(progress * 100) : 0;
            return (
              <div key={card.key} className="h-1 flex-1 bg-white/30 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#E43136] via-[#F06A5A] to-[#F5B14C]"
                  style={{ width: `${fillWidth}%` }}
                />
              </div>
            );
          })}
        </div>

        {/* Header */}
        <div className="absolute top-4 inset-x-0 z-30 flex items-center justify-between px-4 pt-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <UserAvatar photoURL={moment.authorAvatar} name={moment.authorName} size="sm" />
            <div className="min-w-0">
              <h4 className="text-xs font-semibold text-white truncate">
                {moment.authorName}
                {queue.length > 1 && (
                  <span className="ml-1.5 text-[10px] font-normal text-white/65">
                    {queueIndex + 1}/{queue.length}
                  </span>
                )}
              </h4>
              <p className="text-[10px] text-white/70">{formatRelative(moment.createdAt)}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isAuthor && viewerMode !== 'pinned' && (
              <button
                type="button"
                onClick={(e) => void handleSaveToggle(e)}
                className="p-2 rounded-full bg-black/45 text-white hover:bg-black/65 transition-colors cursor-pointer"
                title={isSaved ? 'Saved (click to unsave)' : 'Save moment'}
                aria-label={isSaved ? 'Unsave moment' : 'Save moment'}
              >
                {isSaved ? (
                  <BookmarkCheck className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Bookmark className="w-4 h-4 text-white" />
                )}
              </button>
            )}
            {isAuthor && (
              <button
                type="button"
                onClick={(e) => void handleHighlightToggle(e)}
                className={`rounded-full bg-black/45 text-white hover:bg-black/65 transition-colors cursor-pointer ${
                  viewerMode === 'pinned' ? 'px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1' : 'p-2'
                }`}
                title={isHighlighted ? 'Unpin from profile' : 'Pin to profile'}
                aria-label={isHighlighted ? 'Unpin from profile' : 'Pin to profile'}
              >
                <Pin
                  className={`w-4 h-4 ${isHighlighted ? 'text-amber-400' : 'text-white'}`}
                />
                {viewerMode === 'pinned' && <span>Unpin</span>}
              </button>
            )}
            {isAuthor && viewerMode === 'feed' && (
              <button
                type="button"
                onClick={(e) => void handleDelete(e)}
                className="p-2 rounded-full bg-black/45 text-white hover:bg-red-600 transition-colors cursor-pointer"
                title="Delete moment"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="Close"
              className="p-2 rounded-full bg-black/45 text-white hover:bg-black/65 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content area */}
        <div
          className="relative flex-1 flex items-center justify-center bg-black overflow-hidden select-none"
          onClick={() => goNext()}
        >
          {canGoPrev && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              aria-label="Previous"
              className="absolute left-3 z-20 p-2 rounded-full bg-black/45 text-white hover:bg-black/70 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {canGoNext && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              aria-label="Next"
              className="absolute right-3 z-20 p-2 rounded-full bg-black/45 text-white hover:bg-black/70 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}

          {activeCard.kind === 'photo' ? (
            <div
              className="relative w-full h-full flex items-center justify-center cursor-zoom-in"
              onClick={(e) => {
                e.stopPropagation();
                setZoomOpen(true);
              }}
            >
              <img src={activeCard.url} alt="Moment photo" className="w-full h-full object-contain" />
            </div>
          ) : (() => {
            const styled = parseMomentTextStyle(activeCard.text);
            const fontObj = MOMENT_FONTS.find((f) => f.id === styled.fontId) || MOMENT_FONTS[0];
            const bgObj = MOMENT_BACKGROUNDS.find((b) => b.id === styled.bgId) || MOMENT_BACKGROUNDS[0];
            return (
              <div
                className="w-full h-full flex items-center justify-center p-8 text-center"
                style={{ background: bgObj.css }}
              >
                <p
                  className={`text-lg sm:text-xl leading-relaxed whitespace-pre-wrap break-words ${fontObj.className}`}
                  style={{ color: styled.textColor, fontFamily: fontObj.fontFamily }}
                >
                  {styled.cleanText}
                </p>
              </div>
            );
          })()}
        </div>

        {/* Footer: Author Views & Likes Bar OR Viewer Like + Reactions + Reply */}
        {isAuthor ? (
          <div
            className="px-4 py-3 bg-black/85 backdrop-blur-md border-t border-white/10 flex items-center justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setViewersSheetOpen(true)}
              className="inline-flex items-center gap-3 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-white/90" />
                <span>{viewerIds.length} {viewerIds.length === 1 ? 'view' : 'views'}</span>
              </span>
              <span className="text-white/30">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Heart className={`w-4 h-4 ${likedIdsSet.size > 0 ? 'text-[#E43136] fill-[#E43136]' : 'text-white/80'}`} />
                <span>{likedIdsSet.size} {likedIdsSet.size === 1 ? 'like' : 'likes'}</span>
              </span>
            </button>
            <span className="text-[11px] text-white/60">Tap to see viewers</span>
          </div>
        ) : (
          <div
            className="p-3 bg-black/85 backdrop-blur-md border-t border-white/10 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-1 px-1">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  disabled={submittingReply}
                  onClick={() => void sendQuickOrTextReply(emoji)}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-base transition-transform hover:scale-125 hover:bg-white/20 disabled:opacity-40 cursor-pointer"
                  aria-label={`React with ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendQuickOrTextReply(replyText);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onFocus={() => setPaused(true)}
                onBlur={() => setPaused(false)}
                placeholder="Reply to this moment..."
                className="flex-1 px-4 py-2.5 rounded-full bg-white/10 border border-white/20 text-xs text-white placeholder-white/50 focus:outline-none focus:border-white"
              />
              <button
                type="button"
                onClick={() => void handleToggleLike()}
                aria-label={isLiked ? 'Unlike moment' : 'Like moment'}
                className={`p-2.5 rounded-full border transition-all cursor-pointer active:scale-90 ${
                  isLiked
                    ? 'bg-[#E43136]/20 border-[#E43136] text-[#E43136]'
                    : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                }`}
              >
                <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#E43136]' : ''}`} />
              </button>
              <button
                type="submit"
                disabled={submittingReply || !replyText.trim()}
                aria-label="Send reply"
                className="p-2.5 rounded-full bg-[#E43136] text-white hover:bg-[#B9272D] transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* Author Viewers & Likes Drawer */}
        {isAuthor && viewersSheetOpen && (
          <div
            className="fixed inset-0 z-[75] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={(e) => {
              e.stopPropagation();
              setViewersSheetOpen(false);
            }}
          >
            <div
              className="w-full sm:max-w-md max-h-[75vh] bg-[#16161A] border border-white/15 rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col text-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Eye className="w-4 h-4 text-[#E43136]" />
                  <span>
                    Story Activity ({viewerIds.length} {viewerIds.length === 1 ? 'view' : 'views'} · {likedIdsSet.size} {likedIdsSet.size === 1 ? 'like' : 'likes'})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setViewersSheetOpen(false)}
                  aria-label="Close viewers"
                  className="p-1.5 rounded-full hover:bg-white/10 text-white/70 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-white/5 p-2">
                {viewerIds.length === 0 ? (
                  <div className="py-10 text-center text-xs text-white/60">
                    No viewers yet. Share your moment with friends!
                  </div>
                ) : (
                  viewerIds.map((uid) => {
                    const viewer = users.find((u) => u.uid === uid);
                    const hasLiked = likedIdsSet.has(uid);
                    return (
                      <button
                        key={uid}
                        type="button"
                        onClick={() => {
                          setViewersSheetOpen(false);
                          onClose();
                          navigate(`/profile/${uid}`);
                        }}
                        className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl hover:bg-white/10 transition-colors text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <UserAvatar
                            photoURL={viewer?.photoURL || ''}
                            name={viewer?.displayName || 'Reader'}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {viewer?.displayName || 'Redcover Reader'}
                            </p>
                            {viewer?.username && (
                              <p className="text-[11px] text-white/60 truncate">
                                @{viewer.username}
                              </p>
                            )}
                          </div>
                        </div>
                        {hasLiked && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E43136]/20 text-[#E43136] text-[10px] font-semibold shrink-0">
                            <Heart className="w-3 h-3 fill-[#E43136]" />
                            Liked
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {zoomOpen && activeCard.kind === 'photo' && (
          <div
            className="fixed inset-0 z-[70] bg-black/95 flex items-center justify-center p-4"
            onClick={() => setZoomOpen(false)}
          >
            <button
              type="button"
              onClick={() => setZoomOpen(false)}
              className="absolute top-4 right-4 p-2 text-white bg-white/10 rounded-full cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={activeCard.url}
              alt="Zoomed"
              className="max-w-full max-h-full object-contain rounded-xl"
            />
          </div>
        )}
      </div>
    </div>
  );
};
