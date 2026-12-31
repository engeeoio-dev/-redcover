import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { PageFlip } from 'page-flip';
import { ChevronLeft, ChevronRight, Loader2, Minus, Plus, RotateCcw } from 'lucide-react';
import { getBookPdfAccessUrl } from '../../services/firebase/storageAccessService';

try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
} catch {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;
}

interface ComicFlipReaderProps {
  bookId: string;
  fileURL: string;
  initialPage?: number;
  bookmarkedPage?: number | null;
  onPageChange?: (page: number, total: number) => void;
  onToggleChrome?: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

// Compact dark placeholder used while background pages finish rendering
const DARK_PAGE_PLACEHOLDER =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="850" viewBox="0 0 600 850"><rect width="600" height="850" fill="#101016"/></svg>'
  );

export const ComicFlipReader: React.FC<ComicFlipReaderProps> = ({
  bookId,
  fileURL,
  initialPage = 1,
  bookmarkedPage = null,
  onPageChange,
  onToggleChrome,
}) => {
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(Math.max(1, initialPage));
  const [loading, setLoading] = useState(true);
  const [loadingText, setLoadingText] = useState('Opening comic…');
  const [error, setError] = useState('');
  const [aspectRatio, setAspectRatio] = useState(0.7);
  const [pageImages, setPageImages] = useState<string[]>([]);

  // Two-finger pinch-to-zoom, desktop mouse wheel zoom & grab-to-pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isGrabbing, setIsGrabbing] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const bookHostRef = useRef<HTMLDivElement | null>(null);
  const pageFlipRef = useRef<PageFlip | null>(null);
  const initializedRef = useRef(false);
  const currentPageRef = useRef(Math.max(1, initialPage));
  const onPageChangeRef = useRef(onPageChange);
  onPageChangeRef.current = onPageChange;

  const lastTapRef = useRef(0);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number; time: number } | null>(null);
  const mouseDragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  // 1. Load PDF and progressively render pages into data URLs
  useEffect(() => {
    let cancelled = false;
    let activeTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    initializedRef.current = false;
    setLoading(true);
    setLoadingText('Opening comic…');
    setError('');
    setPageImages([]);
    setTotalPages(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });

    const renderPage = async (doc: pdfjsLib.PDFDocumentProxy, pageNum: number): Promise<string> => {
      try {
        const page = await doc.getPage(pageNum);
        const base = page.getViewport({ scale: 1 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const targetWidth = Math.min(1800, Math.max(1100, window.innerWidth * dpr));
        const scale = Math.min(3.0, Math.max(1.2, targetWidth / Math.max(1, base.width)));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return DARK_PAGE_PLACEHOLDER;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#0D0D12';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;
        return canvas.toDataURL('image/jpeg', 0.94);
      } catch {
        return DARK_PAGE_PLACEHOLDER;
      }
    };

    const load = async () => {
      const tryUrl = async (url: string) => {
        activeTask = pdfjsLib.getDocument({ url, withCredentials: false });
        return await activeTask.promise;
      };

      try {
        let doc: pdfjsLib.PDFDocumentProxy | null = null;
        if (fileURL && !fileURL.includes('/pdf-text-edition/')) {
          try {
            doc = await tryUrl(fileURL);
          } catch {
            // Fall through to signed URL
          }
        }
        if (!doc) {
          const signed = await getBookPdfAccessUrl(bookId);
          if (!signed) throw new Error('Comic file could not be loaded.');
          doc = await tryUrl(signed);
        }
        if (cancelled) {
          await activeTask?.destroy().catch(() => {});
          return;
        }

        const count = doc.numPages;
        setTotalPages(count);
        const startPage = Math.max(1, Math.min(count, initialPage || 1));
        currentPageRef.current = startPage;
        setCurrentPage(startPage);

        // Compute natural aspect ratio from Page 1
        try {
          const p1 = await doc.getPage(1);
          const vp = p1.getViewport({ scale: 1 });
          if (vp.width > 0 && vp.height > 0) {
            setAspectRatio(Math.max(0.5, Math.min(1.4, vp.width / vp.height)));
          }
        } catch {}

        // Render priority pages around startPage first so the reader opens immediately
        const buffer = Array.from({ length: count }, () => DARK_PAGE_PLACEHOLDER);
        const priority = Array.from(
          new Set([startPage, startPage + 1, startPage - 1, 1, startPage + 2])
        ).filter((p) => p >= 1 && p <= count);

        setLoadingText('Preparing pages…');
        for (const p of priority) {
          if (cancelled) return;
          buffer[p - 1] = await renderPage(doc, p);
        }
        if (cancelled) return;
        setPageImages([...buffer]);
        setLoading(false);
        onPageChangeRef.current?.(startPage, count);

        // Render remaining pages smoothly in background batches
        let dirty = false;
        for (let p = 1; p <= count; p++) {
          if (cancelled) return;
          if (buffer[p - 1] !== DARK_PAGE_PLACEHOLDER) continue;
          buffer[p - 1] = await renderPage(doc, p);
          dirty = true;
          if (p % 2 === 0 || p === count) {
            setPageImages([...buffer]);
            dirty = false;
            await new Promise((r) => setTimeout(r, 0));
          }
        }
        if (dirty && !cancelled) {
          setPageImages([...buffer]);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not open this comic.');
          setLoading(false);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
      void activeTask?.destroy().catch(() => {});
    };
  }, [bookId, fileURL]);

  // 2. Mount StPageFlip with native <img> DOM elements (loadFromHTML) for 100% razor-sharp HD quality
  const pageImgElsRef = useRef<HTMLImageElement[]>([]);

  useEffect(() => {
    if (loading || pageImages.length === 0 || !bookHostRef.current) return;

    if (!initializedRef.current) {
      const host = bookHostRef.current;
      host.innerHTML = '';

      const stageW = Math.max(280, (stageRef.current?.clientWidth || window.innerWidth) - 24);
      const stageH = Math.max(360, (stageRef.current?.clientHeight || window.innerHeight - 100) - 20);

      // Always display a single large page (no 2-page spread) on both mobile and desktop
      let pageH = stageH;
      let pageW = Math.round(pageH * aspectRatio);
      if (pageW > stageW) {
        pageW = stageW;
        pageH = Math.round(pageW / aspectRatio);
      }
      pageW = Math.max(220, pageW);
      pageH = Math.max(300, pageH);

      // Lock host width to a single page so StPageFlip always stays in single-page portrait mode
      host.style.width = `${pageW}px`;
      host.style.maxWidth = `${pageW}px`;
      host.style.height = `${pageH}px`;

      // Build native HTML page elements so browser renders crisp full-res images (never downscaled canvas)
      const imgEls: HTMLImageElement[] = [];
      const pageNodes: HTMLElement[] = pageImages.map((src, idx) => {
        const pageDiv = document.createElement('div');
        pageDiv.style.width = `${pageW}px`;
        pageDiv.style.height = `${pageH}px`;
        pageDiv.style.backgroundColor = '#0D0D12';
        pageDiv.style.overflow = 'hidden';

        const img = document.createElement('img');
        img.src = src;
        img.alt = `Page ${idx + 1}`;
        img.draggable = false;
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = 'contain';
        img.style.display = 'block';
        img.style.userSelect = 'none';
        imgEls.push(img);
        pageDiv.appendChild(img);
        return pageDiv;
      });
      pageImgElsRef.current = imgEls;

      const flip = new PageFlip(host, {
        width: pageW,
        height: pageH,
        size: 'fixed',
        minWidth: pageW,
        maxWidth: pageW,
        minHeight: pageH,
        maxHeight: pageH,
        drawShadow: false,
        maxShadowOpacity: 0.15,
        flippingTime: 650,
        usePortrait: true,
        showCover: false,
        autoSize: false,
        swipeDistance: 28,
        showPageCorners: true,
        mobileScrollSupport: false,
        startPage: Math.max(0, currentPageRef.current - 1),
      });

      flip.on('flip', (e) => {
        const nextIdx = typeof e.data === 'number' ? e.data : flip.getCurrentPageIndex();
        const nextPage = nextIdx + 1;
        currentPageRef.current = nextPage;
        setCurrentPage(nextPage);
        onPageChangeRef.current?.(nextPage, pageImages.length);
      });

      flip.loadFromHTML(pageNodes);
      pageFlipRef.current = flip;
      initializedRef.current = true;
    } else {
      // Update newly rendered page images in-place without interrupting active flip animations
      pageImages.forEach((src, idx) => {
        const img = pageImgElsRef.current[idx];
        if (img && img.src !== src) {
          img.src = src;
        }
      });
    }
  }, [loading, pageImages, aspectRatio]);

  // Destroy StPageFlip cleanly on unmount / book change
  useEffect(() => {
    return () => {
      if (pageFlipRef.current) {
        try {
          pageFlipRef.current.destroy();
        } catch {}
        pageFlipRef.current = null;
      }
      initializedRef.current = false;
    };
  }, [bookId]);

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!pageFlipRef.current || zoom > 1.05) return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        pageFlipRef.current.flipNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        pageFlipRef.current.flipPrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom]);

  const clampPan = useCallback((x: number, y: number, z: number) => {
    if (z <= 1) return { x: 0, y: 0 };
    const el = stageRef.current;
    const maxX = ((el?.clientWidth || window.innerWidth) * (z - 1)) / 2;
    const maxY = ((el?.clientHeight || window.innerHeight) * (z - 1)) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  }, []);

  const getTouchDist = (t1: React.Touch, t2: React.Touch) =>
    Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      pinchStartRef.current = {
        dist: getTouchDist(e.touches[0], e.touches[1]),
        zoom,
      };
      dragStartRef.current = null;
      return;
    }
    if (e.touches.length === 1) {
      dragStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        panX: pan.x,
        panY: pan.y,
        time: Date.now(),
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      e.preventDefault();
      const dist = getTouchDist(e.touches[0], e.touches[1]);
      const ratio = dist / Math.max(1, pinchStartRef.current.dist);
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinchStartRef.current.zoom * ratio));
      setZoom(nextZoom);
      if (nextZoom <= 1.02) {
        setPan({ x: 0, y: 0 });
      } else {
        setPan((prev) => clampPan(prev.x, prev.y, nextZoom));
      }
      return;
    }
    if (e.touches.length === 1 && dragStartRef.current && zoom > 1.05) {
      const dx = e.touches[0].clientX - dragStartRef.current.x;
      const dy = e.touches[0].clientY - dragStartRef.current.y;
      setPan(clampPan(dragStartRef.current.panX + dx, dragStartRef.current.panY + dy, zoom));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pinchStartRef.current && e.touches.length < 2) {
      pinchStartRef.current = null;
      if (zoom < 1.08) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
      return;
    }

    const start = dragStartRef.current;
    dragStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;

    const endTouch = e.changedTouches[0];
    const dx = endTouch.clientX - start.x;
    const dy = endTouch.clientY - start.y;
    const dt = Date.now() - start.time;

    // Quick center tap toggles minimal chrome; double-tap toggles zoom
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && dt < 260) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        const nextZoom = zoom > 1.1 ? 1 : 2.2;
        setZoom(nextZoom);
        setPan({ x: 0, y: 0 });
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;
      const w = window.innerWidth;
      if (endTouch.clientX > w * 0.28 && endTouch.clientX < w * 0.72) {
        onToggleChrome?.();
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.3 : -0.3;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((zoom + delta).toFixed(2))));
    setZoom(nextZoom);
    if (nextZoom <= 1.02) {
      setPan({ x: 0, y: 0 });
    } else {
      setPan((prev) => clampPan(prev.x, prev.y, nextZoom));
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || zoom <= 1.05) return;
    if ((e.target as HTMLElement)?.closest('button')) return;
    e.preventDefault();
    mouseDragRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
    setIsGrabbing(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!mouseDragRef.current || zoom <= 1.05) return;
    const dx = e.clientX - mouseDragRef.current.x;
    const dy = e.clientY - mouseDragRef.current.y;
    setPan(clampPan(mouseDragRef.current.panX + dx, mouseDragRef.current.panY + dy, zoom));
  };

  const handleMouseUp = () => {
    if (!mouseDragRef.current) return;
    mouseDragRef.current = null;
    setIsGrabbing(false);
  };

  const adjustZoom = (step: number) => {
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((zoom + step).toFixed(2))));
    setZoom(nextZoom);
    if (nextZoom <= 1.02) {
      setPan({ x: 0, y: 0 });
    } else {
      setPan((prev) => clampPan(prev.x, prev.y, nextZoom));
    }
  };

  if (loading) {
    return (
      <div className="grid h-full w-full place-items-center bg-[#09090D] text-white/80">
        <div className="flex flex-col items-center gap-2.5 text-center px-4">
          <Loader2 className="h-8 w-8 animate-spin text-[#E43136]" />
          <p className="text-xs">{loadingText}</p>
          <p className="text-[11px] text-white/55">🎧 Headphones + music for best experience</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="grid h-full w-full place-items-center bg-[#09090D] p-6 text-center text-white">
        <div className="max-w-sm space-y-2">
          <p className="text-sm font-semibold text-[#FF6B70]">Could not open comic</p>
          <p className="text-xs text-white/60">{error}</p>
        </div>
      </div>
    );
  }

  const isCurrentBookmarked = bookmarkedPage === currentPage;

  return (
    <div
      ref={stageRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement)?.closest('button')) return;
        const nextZoom = zoom > 1.1 ? 1 : 2.2;
        setZoom(nextZoom);
        setPan({ x: 0, y: 0 });
      }}
      className={`relative flex h-full w-full select-none items-center justify-center overflow-hidden bg-[#09090D] touch-none ${
        zoom > 1.05 ? (isGrabbing ? 'cursor-grabbing' : 'cursor-grab') : ''
      }`}
    >
      {/* Subtle desktop side buttons */}
      {zoom <= 1.05 && currentPage > 1 && (
        <button
          type="button"
          onClick={() => pageFlipRef.current?.flipPrev()}
          aria-label="Previous page"
          className="hidden md:flex absolute left-3 top-1/2 z-20 h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white/80 backdrop-blur-sm transition hover:bg-black/80 hover:text-white cursor-pointer"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
      )}
      {zoom <= 1.05 && totalPages > 0 && currentPage < totalPages && (
        <button
          type="button"
          onClick={() => pageFlipRef.current?.flipNext()}
          aria-label="Next page"
          className="hidden md:flex absolute right-3 top-1/2 z-20 h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white/80 backdrop-blur-sm transition hover:bg-black/80 hover:text-white cursor-pointer"
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      )}

      {/* Zoomable StPageFlip Notebook Container */}
      <div
        className="flex h-full w-full items-center justify-center"
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          transition: pinchStartRef.current || isGrabbing ? 'none' : 'transform 160ms ease-out',
        }}
      >
        <div
          ref={bookHostRef}
          className={`flex items-center justify-center ${zoom > 1.05 ? 'pointer-events-none' : ''}`}
        />
      </div>

      {/* Tiny bookmark ribbon dot when on bookmarked page */}
      {isCurrentBookmarked && (
        <div className="pointer-events-none fixed right-5 top-0 z-10 h-7 w-4 rounded-b-md bg-[#E43136] shadow-lg" />
      )}

      {/* Desktop Zoom + Grab Controls (minimal floating pill) */}
      <div className="hidden md:flex fixed bottom-12 right-4 z-30 items-center gap-1 rounded-full border border-white/15 bg-black/75 p-1 text-white backdrop-blur-sm shadow-lg">
        <button
          type="button"
          onClick={() => adjustZoom(-0.4)}
          disabled={zoom <= MIN_ZOOM + 0.01}
          aria-label="Zoom out"
          className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-35 cursor-pointer"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="min-w-[42px] text-center text-[11px] font-semibold tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => adjustZoom(0.4)}
          disabled={zoom >= MAX_ZOOM - 0.01}
          aria-label="Zoom in"
          className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-35 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        {zoom > 1.05 && (
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            aria-label="Reset zoom"
            title="Reset zoom"
            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/15 text-[#FF7A7E] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Mobile zoom reset pill */}
      {zoom > 1.08 && (
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
          className="md:hidden fixed bottom-12 right-4 z-30 rounded-full bg-black/75 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-sm cursor-pointer"
        >
          {Math.round(zoom * 100)}% · Reset
        </button>
      )}
    </div>
  );
};
