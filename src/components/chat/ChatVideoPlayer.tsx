import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Download,
  Loader2,
} from 'lucide-react';

interface ChatVideoPlayerProps {
  src: string;
  label?: string;
  extra?: string;
  filterCss?: string;
  autoPlay?: boolean;
  maxHeightClass?: string;
  onExpand?: () => void;
  showDownload?: boolean;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const ChatVideoPlayer: React.FC<ChatVideoPlayerProps> = ({
  src,
  label,
  extra,
  filterCss,
  autoPlay = false,
  maxHeightClass = 'max-h-72',
  onExpand,
  showDownload = true,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(autoPlay);
  const [muted, setMuted] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);

  useEffect(() => {
    if (!playing) {
      setControlsVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setControlsVisible(false), 2600);
    return () => window.clearTimeout(timer);
  }, [playing, currentTime]);

  const togglePlay = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    setControlsVisible(true);
    if (video.paused) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const video = videoRef.current;
    if (!video || !duration) return;
    const next = Number(e.target.value);
    video.currentTime = next;
    setCurrentTime(next);
  };

  const handleFullscreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onExpand) {
      onExpand();
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={containerRef}
      onClick={togglePlay}
      onMouseMove={() => setControlsVisible(true)}
      className="group relative overflow-hidden rounded-xl border border-black/15 dark:border-white/15 bg-black select-none cursor-pointer"
    >
      <video
        ref={videoRef}
        src={src}
        autoPlay={autoPlay}
        playsInline
        preload="metadata"
        style={{ filter: filterCss || 'none' }}
        className={`${maxHeightClass} w-full object-contain bg-black block`}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setControlsVisible(true);
        }}
        onWaiting={() => setBuffering(true)}
        onCanPlay={() => setBuffering(false)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
      />

      {/* Center Play / Buffering Overlay */}
      {(buffering || !playing) && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20 transition-opacity">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md shadow-lg border border-white/15">
            {buffering ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Play className="h-5 w-5 fill-white translate-x-0.5" />
            )}
          </div>
        </div>
      )}

      {/* Top-right quick actions */}
      <div
        className={`absolute top-2 right-2 flex items-center gap-1.5 transition-opacity duration-200 ${
          controlsVisible || !playing ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={toggleMute}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md hover:bg-black/80 cursor-pointer"
          aria-label={muted ? 'Unmute video' : 'Mute video'}
        >
          {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={handleFullscreen}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md hover:bg-black/80 cursor-pointer"
          aria-label="Expand video"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        {showDownload && (
          <a
            href={src}
            download={label || 'video.mp4'}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-md hover:bg-black/80"
            title="Download video"
            aria-label="Download video"
          >
            <Download className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      {/* Bottom Scrubber & Time Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-2.5 pt-5 pb-2 transition-opacity duration-200 ${
          controlsVisible || !playing ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15 cursor-pointer"
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause className="h-3.5 w-3.5 fill-white" /> : <Play className="h-3.5 w-3.5 fill-white" />}
          </button>

          <div className="relative flex-1 flex items-center">
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={currentTime}
              onChange={handleSeek}
              aria-label="Seek video"
              className="w-full h-1 accent-[#E43136] cursor-pointer rounded-full bg-white/30"
              style={{
                background: `linear-gradient(to right, #E43136 ${progressPct}%, rgba(255,255,255,0.3) ${progressPct}%)`,
              }}
            />
          </div>

          <span className="shrink-0 text-[10px] font-medium tabular-nums text-white/90">
            {formatDuration(currentTime)} / {duration ? formatDuration(duration) : (extra || '0:00')}
          </span>
        </div>
      </div>
    </div>
  );
};
