import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface RoomOverflowTextProps {
  children: ReactNode;
  className?: string;
  title?: string;
}

/** Truncates normally, then gently scrolls only overflowing text on phones. */
export function RoomOverflowText({ children, className = '', title }: RoomOverflowTextProps) {
  const viewportRef = useRef<HTMLSpanElement>(null);
  const contentRef = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;

    const measure = () => setOverflow(Math.max(0, Math.ceil(content.scrollWidth - viewport.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(content);
    return () => observer.disconnect();
  }, [children]);

  useEffect(() => {
    const content = contentRef.current;
    if (!content || !overflow) return;
    const motionAllowed = window.matchMedia('(max-width: 767px) and (prefers-reduced-motion: no-preference)').matches;
    if (!motionAllowed) return;

    let timer: number | undefined;
    let cancelled = false;
    const travelMs = Math.max(1200, Math.round((overflow / 36) * 1000));
    const setOffset = (offset: number) => {
      if (!cancelled) content.style.transform = `translateX(-${offset}px)`;
    };
    const pauseAtStart = () => {
      timer = window.setTimeout(() => {
        if (cancelled) return;
        content.style.transition = `transform ${travelMs}ms linear`;
        setOffset(overflow);
        timer = window.setTimeout(() => {
          if (cancelled) return;
          timer = window.setTimeout(() => {
            if (cancelled) return;
            setOffset(0);
            timer = window.setTimeout(() => {
              if (!cancelled) pauseAtStart();
            }, travelMs);
          }, 2000);
        }, travelMs);
      }, 2000);
    };

    content.style.transition = 'none';
    content.style.transform = 'translateX(0)';
    pauseAtStart();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      content.style.transition = '';
      content.style.transform = '';
    };
  }, [overflow]);

  return <span ref={viewportRef} className={`block min-w-0 overflow-hidden ${className}`} title={title}>
    <span ref={contentRef} className={overflow ? 'room-overflow-text' : 'block truncate'}>{children}</span>
  </span>;
}
