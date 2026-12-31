import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ShieldAlert, X } from 'lucide-react';

interface EphemeralMediaViewerProps {
  kind: 'image' | 'video';
  url: string;
  filterCss?: string;
  viewLimit: number;
  viewsRemainingAfterThis: number;
  onClose: () => void;
}

export const EphemeralMediaViewer: React.FC<EphemeralMediaViewerProps> = ({
  kind,
  url,
  filterCss = 'none',
  viewLimit,
  viewsRemainingAfterThis,
  onClose,
}) => {
  const [progress, setProgress] = useState(0);
  const [shieldActive, setShieldActive] = useState(false);

  // Story-style timed countdown for photos (7s)
  useEffect(() => {
    if (kind !== 'image') return;
    const durationMs = 7000;
    const start = Date.now();
    const timer = window.setInterval(() => {
      const ratio = Math.min(1, (Date.now() - start) / durationMs);
      setProgress(ratio * 100);
      if (ratio >= 1) {
        window.clearInterval(timer);
        onClose();
      }
    }, 40);
    return () => window.clearInterval(timer);
  }, [kind, onClose]);

  // Screenshot / screen-capture deterrence (blur shield on PrintScreen, window blur, tab switch, save)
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
      {/* Top Story Progress Bar */}
      {kind === 'image' && (
        <div className="px-4 pt-3">
          <div className="h-1 w-full rounded-full bg-white/25 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6]"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold">
          <span className="h-2 w-2 rounded-full bg-[#EC4899] animate-pulse" />
          <span>
            {viewLimit === 1
              ? 'View Once'
              : `${viewLimit}x View · ${viewsRemainingAfterThis} left after this`}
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
        <div
          className={`max-h-full max-w-full flex items-center justify-center transition-all duration-150 ${
            shieldActive ? 'blur-3xl opacity-10 scale-95' : ''
          }`}
        >
          {kind === 'image' ? (
            <img
              src={url}
              alt="Protected ephemeral photo"
              draggable={false}
              style={{ filter: filterCss }}
              className="max-h-[82vh] max-w-full rounded-2xl object-contain pointer-events-none"
            />
          ) : (
            <video
              src={url}
              autoPlay
              playsInline
              controls
              controlsList="nodownload noplaybackrate"
              disablePictureInPicture
              onEnded={onClose}
              style={{ filter: filterCss }}
              className="max-h-[82vh] max-w-full rounded-2xl object-contain"
            />
          )}
        </div>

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
