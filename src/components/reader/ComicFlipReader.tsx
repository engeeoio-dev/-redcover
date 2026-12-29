import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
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

const FLIP_DURATION_MS = 560;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

export const ComicFlipReader: React.FC<ComicFlipReaderProps> = ({
  bookId,
  fileURL,
  initialPage = 1,
  bookmarkedPage = null,
  onPageChange,
  onToggleChrome,
}) => {
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(Math.max(1, initialPage));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [currentImg, setCurrentImg] = useState<string>('');
  const [flipState, setFlipState] = useState<{
    direction: 'next' | 'prev';
    fromImg: string;
    toImg: string;
    targetPage: number;
  } | null>(null);

  // Two-finger pinch-to-zoom & pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const pageCacheRef = useRef<Map<number, string>>(new Map());
  const renderTasksRef = useRef<Set<number>>(new Set());
  const isFlippingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastTapRef = useRef(0);

  // Touch gesture refs
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number; time: number } | null>(null);

  // Load PDF document (direct URL first, then signed access URL fallback)
  useEffect(() => {
    let cancelled = false;
    let activeTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    pageCacheRef.current.clear();
    renderTasksRef.current.clear();
    setPdfDoc(null);
    setCurrentImg('');
    setLoading(true);
    setError('');
    setZoom(1);
    setPan({ x: 0, y: 0 });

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
        setPdfDoc(doc);
        setTotalPages(doc.numPages);
        const start = Math.max(1, Math.min(doc.numPages, initialPage || 1));
        setCurrentPage(start);
        onPageChange?.(start, doc.numPages);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not open this comic.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
      void activeTask?.destroy().catch(() => {});
    };
  }, [bookId, fileURL]);

  // Render a single PDF page to a cached JPEG data URL
  const renderPageToUrl = useCallback(
    async (doc: pdfjsLib.PDFDocumentProxy, pageNum: number): Promise<string> => {
      if (pageNum < 1 || pageNum > doc.numPages) return '';
      const cached = pageCacheRef.current.get(pageNum);
      if (cached) return cached;
      if (renderTasksRef.current.has(pageNum)) {
        // Wait briefly for in-flight render
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 40));
          const ready = pageCacheRef.current.get(pageNum);
          if (ready) return ready;
        }
        return '';
      }
      renderTasksRef.current.add(pageNum);
      try {
        const page = await doc.getPage(pageNum);
        const base = page.getViewport({ scale: 1 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetWidth = Math.min(1400, Math.max(900, window.innerWidth * dpr));
        const scale = Math.min(2.6, Math.max(1.0, targetWidth / Math.max(1, base.width)));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return '';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;
        const url = canvas.toDataURL('image/jpeg', 0.88);
        pageCacheRef.current.set(pageNum, url);
        // Keep cache compact for mobile memory safety (max 8 pages)
        if (pageCacheRef.current.size > 8) {
          const oldest = pageCacheRef.current.keys().next().value;
          if (oldest !== undefined && oldest !== pageNum) {
            pageCacheRef.current.delete(oldest);
          }
        }
        return url;
      } catch {
        return '';
      } finally {
        renderTasksRef.current.delete(pageNum);
      }
    },
    []
  );

  // Render current page + prefetch adjacent pages
  useEffect(() => {
    if (!pdfDoc || currentPage < 1) return;
    let active = true;
    void renderPageToUrl(pdfDoc, currentPage).then((url) => {
      if (active && url) setCurrentImg(url);
    });
    if (currentPage < pdfDoc.numPages) void renderPageToUrl(pdfDoc, currentPage + 1);
    if (currentPage > 1) void renderPageToUrl(pdfDoc, currentPage - 1);
    return () => {
      active = false;
    };
  }, [pdfDoc, currentPage, renderPageToUrl]);

  // Turn page with realistic 3D fold animation
  const turnPage = useCallback(
    async (direction: 'next' | 'prev') => {
      if (!pdfDoc || isFlippingRef.current) return;
      const target = direction === 'next' ? currentPage + 1 : currentPage - 1;
      if (target < 1 || target > pdfDoc.numPages) return;
      isFlippingRef.current = true;
      setZoom(1);
      setPan({ x: 0, y: 0 });

      const fromImg = currentImg || (await renderPageToUrl(pdfDoc, currentPage));
      const toImg = await renderPageToUrl(pdfDoc, target);

      setFlipState({ direction, fromImg, toImg, targetPage: target });

      window.setTimeout(() => {
        setCurrentPage(target);
        setCurrentImg(toImg);
        setFlipState(null);
        isFlippingRef.current = false;
        onPageChange?.(target, pdfDoc.numPages);
      }, FLIP_DURATION_MS);
    },
    [pdfDoc, currentPage, currentImg, renderPageToUrl, onPageChange]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        void turnPage('next');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        void turnPage('prev');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [turnPage]);

  const clampPan = useCallback((x: number, y: number, z: number) => {
    if (z <= 1) return { x: 0, y: 0 };
    const el = containerRef.current;
    const maxX = ((el?.clientWidth || window.innerWidth) * (z - 1)) / 2;
    const maxY = ((el?.clientHeight || window.innerHeight) * (z - 1)) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  }, []);

  const getTouchDist = (t1: React.Touch, t2: React.Touch) => {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  };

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
    if (e.touches.length === 1 && dragStartRef.current && zoom > 1.02) {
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

    // Horizontal swipe to fold page when not zoomed
    if (zoom <= 1.05 && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 650) {
      void turnPage(dx < 0 ? 'next' : 'prev');
      return;
    }

    // Tap / Double-tap
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && dt < 280) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        // Double-tap toggles zoom
        const nextZoom = zoom > 1.1 ? 1 : 2.2;
        setZoom(nextZoom);
        setPan({ x: 0, y: 0 });
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;

      if (zoom <= 1.05) {
        const w = window.innerWidth;
        if (endTouch.clientX < w * 0.24) {
          void turnPage('prev');
        } else if (endTouch.clientX > w * 0.76) {
          void turnPage('next');
        } else {
          onToggleChrome?.();
        }
      } else {
        onToggleChrome?.();
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && zoom <= 1) return;
    e.preventDefault();
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom + (e.deltaY < 0 ? 0.25 : -0.25)));
    setZoom(nextZoom);
    setPan((prev) => clampPan(prev.x, prev.y, nextZoom));
  };

  if (loading) {
    return (
      <div className="grid h-full w-full place-items-center bg-[#09090D] text-white/80">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-[#E43136]" />
          <p className="text-xs">Opening comic…</p>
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

  const baseImg = flipState ? flipState.toImg : currentImg;
  const isCurrentBookmarked = bookmarkedPage === currentPage;

  return (
    <div
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onWheel={handleWheel}
      onDoubleClick={() => {
        const nextZoom = zoom > 1.1 ? 1 : 2.2;
        setZoom(nextZoom);
        setPan({ x: 0, y: 0 });
      }}
      className="relative flex h-full w-full select-none items-center justify-center overflow-hidden bg-[#09090D] touch-none"
    >
      {/* Desktop subtle left/right click zones */}
      {zoom <= 1.05 && currentPage > 1 && (
        <button
          type="button"
          onClick={() => void turnPage('prev')}
          aria-label="Previous page"
          className="hidden md:flex absolute left-3 top-1/2 z-20 h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white/80 backdrop-blur-sm transition hover:bg-black/75 hover:text-white cursor-pointer"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
      )}
      {zoom <= 1.05 && totalPages > 0 && currentPage < totalPages && (
        <button
          type="button"
          onClick={() => void turnPage('next')}
          aria-label="Next page"
          className="hidden md:flex absolute right-3 top-1/2 z-20 h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white/80 backdrop-blur-sm transition hover:bg-black/75 hover:text-white cursor-pointer"
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      )}

      {/* 3D Page Stage */}
      <div
        className="comic-stage relative flex h-full w-full items-center justify-center p-2 sm:p-4"
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          transition: pinchStartRef.current ? 'none' : 'transform 160ms ease-out',
        }}
      >
        <div
          className="relative flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-md shadow-2xl"
          onClick={(e) => {
            if (window.innerWidth >= 768 && zoom <= 1.05) {
              const rect = e.currentTarget.getBoundingClientRect();
              const x = e.clientX - rect.left;
              if (x < rect.width * 0.25) void turnPage('prev');
              else if (x > rect.width * 0.75) void turnPage('next');
              else onToggleChrome?.();
            }
          }}
        >
          {baseImg ? (
            <img
              src={baseImg}
              alt={`Page ${flipState ? flipState.targetPage : currentPage}`}
              draggable={false}
              className="block max-h-[calc(100dvh-5rem)] max-w-full object-contain"
            />
          ) : (
            <div className="grid h-[70vh] w-[min(90vw,520px)] place-items-center bg-[#15151B]">
              <Loader2 className="h-6 w-6 animate-spin text-[#E43136]" />
            </div>
          )}

          {/* Subtle fold shadow cast onto the revealed page */}
          {flipState && (
            <div
              className={`comic-fold-shadow-overlay ${
                flipState.direction === 'next' ? 'comic-fold-shadow-next' : 'comic-fold-shadow-prev'
              }`}
            />
          )}

          {/* Realistic 3D Folding Page Leaf */}
          {flipState && flipState.fromImg && (
            <div
              key={`${flipState.direction}-${flipState.targetPage}`}
              className={`comic-flip-leaf ${
                flipState.direction === 'next' ? 'comic-flip-leaf-next' : 'comic-flip-leaf-prev'
              }`}
            >
              <div className="comic-flip-face">
                <img
                  src={flipState.fromImg}
                  alt=""
                  draggable={false}
                  className="h-full w-full object-contain bg-white"
                />
                <div className="comic-crease-highlight" />
              </div>
              <div className="comic-flip-face comic-flip-back" />
            </div>
          )}
        </div>
      </div>

      {/* Tiny bookmark ribbon dot on page edge */}
      {isCurrentBookmarked && (
        <div className="pointer-events-none fixed right-5 top-0 z-10 h-7 w-4 rounded-b-md bg-[#E43136] shadow-lg" />
      )}

      {/* Subtle zoom pill when zoomed in */}
      {zoom > 1.08 && (
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
          className="fixed bottom-12 right-4 z-30 rounded-full bg-black/70 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-sm cursor-pointer"
        >
          {Math.round(zoom * 100)}% · Reset
        </button>
      )}
    </div>
  );
};
