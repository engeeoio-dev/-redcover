import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Bookmark, BookmarkCheck, Trash2, Send, ChevronLeft, ChevronRight } from 'lucide-react';
import { useRedcover } from '../../contexts/RedcoverContext';
import { Moment } from '../../models/types';
import { UserAvatar } from '../common/UIPrimitives';
import { deleteExpiredMoment } from '../../services/firebase/momentsService';

interface MomentViewerModalProps {
  moment: Moment;
  onClose: () => void;
  currentUserId: string;
}

type MomentCard = { key: string; kind: 'photo'; url: string } | { key: string; kind: 'text'; text: string };

export const MomentViewerModal: React.FC<MomentViewerModalProps> = ({
  moment,
  onClose,
  currentUserId,
}) => {
  const { savedMoments, saveMomentToForYou, removeSavedMoment, replyToMoment, addToast } = useRedcover();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [submittingReply, setSubmittingReply] = useState(false);
  const [paused, setPaused] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [progress, setProgress] = useState(0);
  const elapsedRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);

  const isAuthor = moment.authorId === currentUserId;
  const isSaved = savedMoments.some((m) => m.id === moment.id);

  const cards: MomentCard[] = useMemo(() => {
    const list: MomentCard[] = moment.photos.map((url, i) => ({
      key: `photo-${i}`,
      kind: 'photo',
      url,
    }));
    if (moment.text.trim()) {
      list.push({ key: 'text', kind: 'text', text: moment.text });
    }
    if (list.length === 0) {
      list.push({ key: 'empty', kind: 'text', text: moment.authorName });
    }
    return list;
  }, [moment.photos, moment.text, moment.authorName]);

  const activeCard = cards[currentIndex] || cards[0];

  useEffect(() => {
    elapsedRef.current = 0;
    lastTickRef.current = null;
    setProgress(0);
  }, [currentIndex]);

  useEffect(() => {
    if (paused || zoomOpen) {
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
        if (currentIndex < cards.length - 1) {
          setCurrentIndex((i) => i + 1);
        } else {
          onClose();
        }
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      lastTickRef.current = null;
    };
  }, [currentIndex, cards.length, paused, zoomOpen, activeCard, onClose]);

  const handleNext = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (currentIndex < cards.length - 1) {
      setCurrentIndex((i) => i + 1);
    } else {
      onClose();
    }
  };

  const handlePrev = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (currentIndex > 0) {
      setCurrentIndex((i) => i - 1);
    }
  };

  const handleSaveToggle = async () => {
    try {
      if (isSaved) {
        await removeSavedMoment(moment.id);
      } else {
        await saveMomentToForYou(moment.id);
      }
    } catch {
      addToast('Failed to update saved moment.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this moment?')) return;
    try {
      await deleteExpiredMoment(moment.id, moment.photos);
      addToast('Moment deleted.', 'success');
      onClose();
    } catch {
      addToast('Failed to delete moment.', 'error');
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = replyText.trim();
    if (!clean) return;
    setSubmittingReply(true);
    try {
      await replyToMoment(moment, clean);
      setReplyText('');
      addToast('Reply sent to chat!', 'success');
    } catch {
      // handled
    } finally {
      setSubmittingReply(false);
    }
  };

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
            const fillWidth = idx < currentIndex ? 100 : idx === currentIndex ? Math.round(progress * 100) : 0;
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
          <div className="flex items-center gap-2.5">
            <UserAvatar photoURL={moment.authorAvatar} name={moment.authorName} size="sm" />
            <div>
              <h4 className="text-xs font-semibold text-white truncate">{moment.authorName}</h4>
              <p className="text-[10px] text-white/70">
                {new Date(moment.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!isAuthor && (
              <button
                type="button"
                onClick={handleSaveToggle}
                className="p-2 rounded-full bg-black/40 text-white hover:bg-black/60 transition-colors cursor-pointer"
                title={isSaved ? 'Saved to For You' : 'Save to For You'}
              >
                {isSaved ? <BookmarkCheck className="w-4 h-4 text-emerald-400" /> : <Bookmark className="w-4 h-4 text-white" />}
              </button>
            )}
            {isAuthor && (
              <button
                type="button"
                onClick={handleDelete}
                className="p-2 rounded-full bg-black/40 text-white hover:bg-red-600 transition-colors cursor-pointer"
                title="Delete moment"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-black/40 text-white hover:bg-black/60 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content area */}
        <div className="relative flex-1 flex items-center justify-center bg-black overflow-hidden select-none" onClick={handleNext}>
          {currentIndex > 0 && (
            <button
              type="button"
              onClick={handlePrev}
              className="absolute left-3 z-20 p-2 rounded-full bg-black/40 text-white hover:bg-black/60 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {currentIndex < cards.length - 1 && (
            <button
              type="button"
              onClick={handleNext}
              className="absolute right-3 z-20 p-2 rounded-full bg-black/40 text-white hover:bg-black/60 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}

          {activeCard.kind === 'photo' ? (
            <div className="relative w-full h-full flex items-center justify-center cursor-zoom-in" onClick={() => setZoomOpen(true)}>
              <img src={activeCard.url} alt="Moment photo" className="w-full h-full object-contain" />
            </div>
          ) : (
            <div className="w-full h-full flex items-center justify-center p-8 bg-[#0A0A0D] text-center">
              <p className="text-white text-base sm:text-lg font-normal leading-relaxed whitespace-pre-wrap break-words">{activeCard.text}</p>
            </div>
          )}
        </div>

        {/* Footer / Reply input */}
        {!isAuthor && (
          <div className="p-3 bg-black/80 backdrop-blur-md border-t border-white/10">
            <form onSubmit={handleSendReply} className="flex items-center gap-2">
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Reply to this moment..."
                className="flex-1 px-4 py-2.5 rounded-full bg-white/10 border border-white/20 text-xs text-white placeholder-white/50 focus:outline-none focus:border-white"
              />
              <button
                type="submit"
                disabled={submittingReply || !replyText.trim()}
                className="p-2.5 rounded-full bg-[#E43136] text-white hover:bg-[#B9272D] transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {zoomOpen && activeCard.kind === 'photo' && (
          <div className="fixed inset-0 z-[70] bg-black/95 flex items-center justify-center p-4" onClick={() => setZoomOpen(false)}>
            <button onClick={() => setZoomOpen(false)} className="absolute top-4 right-4 p-2 text-white bg-white/10 rounded-full">
              <X className="w-5 h-5" />
            </button>
            <img src={activeCard.url} alt="Zoomed" className="max-w-full max-h-full object-contain rounded-xl" />
          </div>
        )}
      </div>
    </div>
  );
};
