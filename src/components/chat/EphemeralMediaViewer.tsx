import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ShieldAlert, X } from 'lucide-react';

export interface EphemeralSlideItem {
  kind: 'image' | 'video';
  url: string;
  filterCss?: string;
}

interface EphemeralMediaViewerProps {
  kind?: 'image' | 'video';
  url?: string;
  filterCss?: string;
  items?: EphemeralSlideItem[];
  viewLimit: number;
  viewsRemainingAfterThis: number;
  onClose: () => void;
}

export const EphemeralMediaViewer: React.FC<EphemeralMediaViewerProps> = ({
  kind = 'image',
  url = '',
  filterCss = 'none',
  items,
  viewLimit,
  viewsRemainingAfterThis,
  onClose,
}) => {
  const slides: EphemeralSlideItem[] =
    items && items.length > 0 ? items : [{ kind, url, filterCss }];
  const [slideIndex, setSlideIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [shieldActive, setShieldActive] = useState(false);

  const activeSlide = slides[slideIndex] || slides[0];

  // Story-style timed countdown per photo slide (7s)
  useEffect(() => {
    setProgress(0);
    if (activeSlide.kind !== 'image') return;
    const durationMs = 7000;
    const start = Date.now();
    const timer = window.setInterval(() => {
      const ratio = Math.min(1, (Date.now() - start) / durationMs);
      setProgress(ratio * 100);
      if (ratio >= 1) {
        window.clearInterval(timer);
        if (slideIndex < slides.length - 1) {
          setSlideIndex((i) => i + 1);
        } else {
          onClose();
        }
      }
    }, 40);
    return () => window.clearInterval(timer);
  }, [slideIndex, slides.length, activeSlide.kind, onClose]);

  // Screenshot / screen-capture deterrence
  useEffect(() => {
    const onBlur = () => setShieldActive(true);
    const onFocus = () => setShieldActive(false);
    const onVisibility = () => {
      if (document.hidden) setShieldActive(true);
      else setShieldActive(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'PrintScreen' ||
        ((e.metaKey || e.ctrlKey) && ['s', 'S', 'p', 'P'].includes(e.key)) ||
        (e.metaKey && e.shiftKey && ['3', '4', '5'].includes(e.key))
      ) {
        e.preventDefault();
        setShieldActive(true);
        window.setTimeout(() => setShieldActive(false), 2500);
      }
      if (e.key === 'Escape') onClose();
    };

    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const viewerContent = (
    <div
      className="fixed inset-0 z-[110] flex flex-col bg-black text-white select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Story Progress Bars */}
      <div className="px-4 pt-3 flex gap-1.5">
        {slides.map((_, idx) => {
          const widthPct =
            idx < slideIndex ? 100 : idx === slideIndex ? (activeSlide.kind === 'image' ? progress : 100) : 0;
          return (
            <div key={idx} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6]"
                style={{ width: `${widthPct}%` }}
              />
            </div>
          );
        })}
      </div>

      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold">
          <span className="h-2 w-2 rounded-full bg-[#EC4899] animate-pulse" />
          <span>
            {viewLimit === 1
              ? 'View Once'
              : `${viewLimit}x View · ${viewsRemainingAfterThis} left after this`}
            {slides.length > 1 ? ` · ${slideIndex + 1}/${slides.length}` : ''}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full bg-white/10 p-2 hover:bg-white/20 cursor-pointer"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Media Content */}
      <div className="relative flex-1 flex items-center justify-center p-4 overflow-hidden">
        {slides.length > 1 && slideIndex > 0 && (
          <button
            type="button"
            onClick={() => setSlideIndex((i) => i - 1)}
            className="absolute left-3 z-10 rounded-full bg-white/15 p-2 text-white hover:bg-white/25 cursor-pointer"
            aria-label="Previous"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div
          className={`max-h-full max-w-full flex items-center justify-center transition-all duration-150 ${
            shieldActive ? 'blur-3xl opacity-10 scale-95' : ''
          }`}
        >
          {activeSlide.kind === 'image' ? (
            <img
              src={activeSlide.url}
              alt="Protected ephemeral photo"
              draggable={false}
              style={{ filter: activeSlide.filterCss || 'none' }}
              className="max-h-[82vh] max-w-full rounded-2xl object-contain pointer-events-none"
            />
          ) : (
            <video
              key={activeSlide.url}
              src={activeSlide.url}
              autoPlay
              playsInline
              controls
              controlsList="nodownload noplaybackrate"
              disablePictureInPicture
              onEnded={() => {
                if (slideIndex < slides.length - 1) setSlideIndex((i) => i + 1);
                else onClose();
              }}
              style={{ filter: activeSlide.filterCss || 'none' }}
              className="max-h-[82vh] max-w-full rounded-2xl object-contain"
            />
          )}
        </div>

        {slides.length > 1 && slideIndex < slides.length - 1 && (
          <button
            type="button"
            onClick={() => setSlideIndex((i) => i + 1)}
            className="absolute right-3 z-10 rounded-full bg-white/15 p-2 text-white hover:bg-white/25 cursor-pointer"
            aria-label="Next"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}

        {shieldActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-center p-6">
            <ShieldAlert className="h-10 w-10 text-[#EC4899]" />
            <p className="text-sm font-bold">Protected View</p>
            <p className="text-xs text-white/65 max-w-xs">
              Screenshots & screen capture are restricted on ephemeral media.
            </p>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(viewerContent, document.body) : viewerContent;
};
