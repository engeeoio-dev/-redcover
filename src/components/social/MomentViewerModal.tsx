import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  Trash2,
  Clock,
  Maximize2,
  Minimize2,
  Send,
} from 'lucide-react';
import { Moment } from '../../models/types';
import { useRedcover } from '../../contexts/RedcoverContext';
import { UserAvatar } from '../common/UIPrimitives';
import { deleteExpiredMoment } from '../../services/firebase/momentsService';

interface MomentViewerModalProps {
  moment: Moment;
  onClose: () => void;
  currentUserId: string;
}

type MomentCard =
  | { key: string; kind: 'photo'; url: string }
  | { key: string; kind: 'text'; text: string };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const MomentViewerModal: React.FC<MomentViewerModalProps> = ({
  moment,
  onClose,
  currentUserId,
}) => {
  const { saveMomentToForYou, removeSavedMoment, replyToMoment, addToast } = useRedcover();
  const [index, setIndex] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [zoomCard, setZoomCard] = useState<MomentCard | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef({ startX: 0, startY: 0, active: false, dx: 0 });
  const pinchRef = useRef({ startDist: 0, startZoom: 1, active: false });
  const panRef = useRef({ startX: 0, startY: 0, baseX: 0, baseY: 0, active: false });
  const lastTapRef = useRef(0);

  const isAuthor = moment.authorId === currentUserId;
  const isSaved = moment.savedBy.includes(currentUserId);

  const cards = useMemo<MomentCard[]>(() => {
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

  const activeCard = cards[index] || cards[0];
  const total = cards.length;

  useEffect(() => {
    setIndex(0);
    setDragX(0);
    setDragging(false);
    setZoomCard(null);
    setReplyText('');
  }, [moment.id]);

  useEffect(() => {
    if (index >= total) setIndex(0);
  }, [total, index]);

  useEffect(() => {
    const onChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === containerRef.current));
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    lastTapRef.current = 0;
    pinchRef.current.active = false;
    panRef.current.active = false;
  };

  const closeZoom = () => {
    setZoomCard(null);
    resetZoom();
  };

  const goNext = () => {
    if (total < 2) return;
    closeZoom();
    setDragX(0);
    setIndex((prev) => (prev + 1) % total);
  };

  const goPrev = () => {
    if (total < 2) return;
    closeZoom();
    setDragX(0);
    setIndex((prev) => (prev - 1 + total) % total);
  };

  const openZoom = (card: MomentCard | undefined) => {
    if (!card) return;
    resetZoom();
    setZoomCard(card);
  };

  const exitFullscreenIfNeeded = () => {
    if (document.fullscreenElement === containerRef.current) {
      document.exitFullscreen().catch(() => {});
    }
  };

  const handleClose = () => {
    exitFullscreenIfNeeded();
    onClose();
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  };

  const handleToggleSave = async () => {
    if (isSaved) {
      await removeSavedMoment(moment.id);
    } else {
      await saveMomentToForYou(moment.id);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this moment?')) return;
    setDeleting(true);
    try {
      await deleteExpiredMoment(moment.id, moment.photos);
      addToast('Moment deleted.', 'info');
      exitFullscreenIfNeeded();
      onClose();
    } catch (err) {
      addToast('Failed to delete moment.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = replyText.trim();
    if (!clean || sending || isAuthor) return;
    setSending(true);
    try {
      await replyToMoment(moment, clean);
      setReplyText('');
    } finally {
      setSending(false);
    }
  };

  // Card stack swipe / tap handlers
  const onStackPointerDown = (e: React.PointerEvent) => {
    if (zoomCard) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    dragRef.current = { startX: e.clientX, startY: e.clientY, active: true, dx: 0 };
    setDragging(true);
  };

  const onStackPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active || zoomCard) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 30) return;
    if (Math.abs(dx) < 4) return;
    dragRef.current.dx = dx;
    setDragX(dx);
  };

  const finishStackGesture = () => {
    const { active, dx } = dragRef.current;
    if (!active) return;
    dragRef.current.active = false;
    setDragging(false);
    setDragX(0);
    if (Math.abs(dx) > 70 && total > 1) {
      if (dx < 0) goNext();
      else goPrev();
      return;
    }
    if (Math.abs(dx) < 10) {
      openZoom(activeCard);
    }
  };

  const onStackPointerUp = () => finishStackGesture();
  const onStackPointerCancel = () => {
    dragRef.current.active = false;
    setDragging(false);
    setDragX(0);
  };

  const touchDistance = (touches: React.TouchList) =>
    Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);

  const onZoomTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length >= 2) {
      pinchingRefSet();
      pinchRef.current = {
        startDist: touchDistance(e.touches) || 1,
        startZoom: zoom,
        active: true,
      };
      panRef.current.active = false;
    } else if (e.touches.length === 1) {
      panRef.current = {
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        baseX: pan.x,
        baseY: pan.y,
        active: zoom > 1.05,
      };
    }
  };

  const pinchingRefSet = () => {
    lastTapRef.current = 0;
  };

  const onZoomTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length >= 2 && pinchRef.current.active) {
      const dist = touchDistance(e.touches) || 1;
      const nextZoom = clamp(pinchRef.current.startZoom * (dist / pinchRef.current.startDist), 1, 4);
      setZoom(nextZoom);
      if (nextZoom <= 1.01) setPan({ x: 0, y: 0 });
    } else if (e.touches.length === 1 && panRef.current.active && zoom > 1.05) {
      const dx = e.touches[0].clientX - panRef.current.startX;
      const dy = e.touches[0].clientY - panRef.current.startY;
      setPan({ x: panRef.current.baseX + dx, y: panRef.current.baseY + dy });
    }
  };

  const onZoomTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) {
      if (pinchRef.current.active) {
        pinchRef.current.active = false;
        lastTapRef.current = 0;
        if (zoom <= 1.02) setPan({ x: 0, y: 0 });
      }
    }
    if (e.touches.length === 0) {
      panRef.current.active = false;
      if (e.changedTouches.length === 1 && !pinchRef.current.active) {
        const now = Date.now();
        if (now - lastTapRef.current < 280) {
          lastTapRef.current = 0;
          toggleZoom();
        } else {
          lastTapRef.current = now;
        }
      }
    }
  };

  const toggleZoom = () => {
    setZoom((prev) => {
      if (prev > 1.05) {
        setPan({ x: 0, y: 0 });
        return 1;
      }
      return 2.4;
    });
  };

  const expiresAtMs = Date.parse(moment.expiresAt);
  const hoursLeft = Math.max(0, Math.round((expiresAtMs - Date.now()) / (1000 * 60 * 60)));

  const cardStyle = (offset: number): React.CSSProperties => {
    const behindStyle: React.CSSProperties = {
      position: 'absolute',
      inset: 0,
      opacity: 0,
      transform: 'translateY(24px) scale(0.84)',
      pointerEvents: 'none',
      zIndex: 10,
    };
    if (offset === 0) {
      return {
        position: 'absolute',
        inset: 0,
        zIndex: 50,
        opacity: 1,
        transform: `translateX(${dragX}px) translateY(${Math.min(Math.abs(dragX) * 0.03, 8)}px) rotate(${dragX * 0.035}deg) scale(${dragging ? 0.99 : 1})`,
        pointerEvents: 'auto',
      };
    }
    if (total > 1 && offset === 1) {
      return {
        position: 'absolute',
        inset: 0,
        zIndex: 40,
        opacity: 0.85,
        transform: 'translateX(20px) translateY(14px) rotate(3deg) scale(0.92)',
        pointerEvents: 'none',
      };
    }
    if (total > 1 && offset === total - 1) {
      return {
        position: 'absolute',
        inset: 0,
        zIndex: 39,
        opacity: 0.85,
        transform: 'translateX(-20px) translateY(14px) rotate(-3deg) scale(0.92)',
        pointerEvents: 'none',
      };
    }
    return behindStyle;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4">
      <div
        ref={containerRef}
        className={`moment-popup-enter relative w-full ${
          isFullscreen ? 'h-full max-w-none rounded-none' : 'max-w-sm sm:max-w-md max-h-[92vh] rounded-3xl'
        } bg-[#121217] border border-[#2C2C35] overflow-hidden flex flex-col shadow-2xl`}
      >
        {/* Top Bar */}
        <div className="relative z-30 flex items-center justify-between gap-2 p-3 bg-[#121217] border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <UserAvatar photoURL={moment.authorAvatar} name={moment.authorName} size="sm" />
            <div className="min-w-0">
              <h4 className="text-xs font-semibold text-white truncate">{moment.authorName}</h4>
              <p className="text-[10px] text-white/70 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                <span>{hoursLeft}h left</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleSave}
              className={`p-2 rounded-xl backdrop-blur-md transition-colors cursor-pointer ${
                isSaved ? 'bg-[#E43136] text-white' : 'bg-black/40 text-white hover:bg-black/60'
              }`}
              title={isSaved ? 'Saved to For You' : 'Save to For You'}
            >
              <Bookmark className="w-4 h-4" />
            </button>

            {isAuthor && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="p-2 rounded-xl bg-black/40 text-white hover:bg-red-600 backdrop-blur-md transition-colors cursor-pointer"
                title="Delete Moment"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className="p-2 rounded-xl bg-black/40 text-white hover:bg-black/60 backdrop-blur-md transition-colors cursor-pointer"
              title={isFullscreen ? 'Exit full screen' : 'Expand to full screen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleClose}
              className="p-2 rounded-xl bg-black/40 text-white hover:bg-black/60 backdrop-blur-md transition-colors cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Stacked swipeable cards */}
        <div className="relative flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden">
          <div
            className="relative w-full max-w-[320px] aspect-[4/5] max-h-full touch-pan-y select-none"
            style={{ touchAction: total > 1 ? 'pan-y' : 'auto' }}
            onPointerDown={onStackPointerDown}
            onPointerMove={onStackPointerMove}
            onPointerUp={onStackPointerUp}
            onPointerCancel={onStackPointerCancel}
          >
            {cards.map((card, i) => {
              const offset = (i - index + total) % total;
              const isActive = offset === 0;
              return (
                <div
                  key={card.key}
                  className={`moment-card rounded-2xl overflow-hidden shadow-2xl ring-1 ring-white/10 bg-[#0A0A0D] ${
                    isActive && dragging ? 'moment-card-dragging' : ''
                  } ${offset > 1 && offset < total - 1 ? 'invisible' : ''}`}
                  style={cardStyle(offset)}
                  onClick={(e) => {
                    if (!isActive || Math.abs(dragRef.current.dx) > 8) return;
                    e.stopPropagation();
                    openZoom(card);
                  }}
                >
                  {card.kind === 'photo' ? (
                    <img
                      src={card.url}
                      alt={`${moment.authorName}'s moment`}
                      draggable={false}
                      className="w-full h-full object-cover pointer-events-none select-none"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#E43136] via-[#B9272D] to-[#5B1F3A] p-6 flex flex-col items-center justify-center gap-4">
                      <p className="text-center text-base font-semibold leading-relaxed text-white whitespace-pre-wrap break-words">
                        {card.text}
                      </p>
                      <p className="text-center text-[11px] font-medium uppercase tracking-wider text-white/70">
                        — {moment.authorName}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {total > 1 && (
            <>
              <button
                type="button"
                onClick={goPrev}
                className="absolute left-2 top-1/2 -translate-y-1/2 z-[60] p-2 rounded-full bg-black/50 text-white hover:bg-black/80 transition-colors cursor-pointer"
                title="Previous"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={goNext}
                className="absolute right-2 top-1/2 -translate-y-1/2 z-[60] p-2 rounded-full bg-black/50 text-white hover:bg-black/80 transition-colors cursor-pointer"
                title="Next"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}
        </div>

        {/* Dots */}
        {total > 1 && (
          <div className="flex items-center justify-center gap-1.5 pb-2 px-4 shrink-0">
            {cards.map((card, i) => (
              <button
                key={card.key}
                type="button"
                onClick={() => {
                  closeZoom();
                  setDragX(0);
                  setIndex(i);
                }}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  i === index ? 'w-5 bg-white' : 'w-1.5 bg-white/35 hover:bg-white/60'
                }`}
                title={`Card ${i + 1}`}
              />
            ))}
          </div>
        )}

        {/* Reply bar (pill) */}
        <div className="shrink-0 px-3 pb-3 pt-2 border-t border-white/10 bg-[#16161A]">
          {isAuthor ? (
            <p className="text-center text-[11px] text-white/50 py-2">This is your moment</p>
          ) : (
            <form
              onSubmit={handleReply}
              className="flex items-center gap-2 rounded-full border border-[#2C2C35] bg-[#0E0E12] pl-4 pr-1.5 py-1.5 focus-within:border-[#E43136] transition-colors"
            >
              <input
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Reply to this moment..."
                maxLength={500}
                className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder:text-white/40 outline-none"
              />
              <button
                type="submit"
                disabled={!replyText.trim() || sending}
                className="shrink-0 w-9 h-9 rounded-full bg-[#E43136] text-white flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-opacity"
                title="Send reply with moment"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>

        {/* Enlarged card (lightbox) with pinch/double-tap zoom */}
        {zoomCard && (
          <div
            className="moment-zoom-enter absolute inset-0 z-[70] bg-black/95 flex items-center justify-center overflow-hidden"
            style={{ touchAction: 'none' }}
            onTouchStart={onZoomTouchStart}
            onTouchMove={onZoomTouchMove}
            onTouchEnd={onZoomTouchEnd}
            onDoubleClick={toggleZoom}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={closeZoom}
              className="absolute top-3 right-3 z-10 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
              title="Close zoomed view"
            >
              <X className="w-5 h-5" />
            </button>

            {zoomCard.kind === 'photo' ? (
              <img
                src={zoomCard.url}
                alt={`${moment.authorName}'s moment`}
                draggable={false}
                className="max-w-full max-h-full object-contain select-none"
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transition: pinchRef.current.active ? 'none' : 'transform 140ms ease-out',
                }}
              />
            ) : (
              <div
                className="max-w-[85%] rounded-3xl bg-gradient-to-br from-[#E43136] via-[#B9272D] to-[#5B1F3A] p-7 shadow-2xl ring-1 ring-white/15"
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transition: pinchRef.current.active ? 'none' : 'transform 140ms ease-out',
                }}
              >
                <p className="text-center text-lg font-semibold leading-relaxed text-white whitespace-pre-wrap break-words">
                  {zoomCard.text}
                </p>
                <p className="mt-6 text-center text-[11px] font-medium uppercase tracking-wider text-white/70">
                  — {moment.authorName}
                </p>
              </div>
            )}

            <p className="pointer-events-none absolute bottom-4 inset-x-0 text-center text-[10px] text-white/50 px-4">
              Double-tap or pinch to zoom · tap X to close
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
