import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Type,
  Smile,
  Sliders,
  Send,
  Loader2,
  Eye,
  PenTool,
  RotateCw,
  FlipHorizontal,
  Undo2,
  SunMedium,
  Trash2,
} from 'lucide-react';

export interface EditedChatMediaItem {
  file: File;
  kind: 'image' | 'video';
  filterCss: string;
}

export interface EditedChatMediaResult {
  items: EditedChatMediaItem[];
  viewLimit: 0 | 1 | 2;
  captionText?: string;
}

interface ChatMediaEditorModalProps {
  files: File[];
  kind: 'image' | 'video';
  onCancel: () => void;
  onConfirm: (result: EditedChatMediaResult) => Promise<void> | void;
}

interface OverlayItem {
  id: string;
  kind: 'text' | 'sticker';
  content: string;
  xPct: number;
  yPct: number;
  color: string;
  fontClass: string;
  fontCss: string;
}

interface DrawStroke {
  color: string;
  width: number;
  points: { xPct: number; yPct: number }[];
}

interface PerItemEditState {
  filterId: string;
  brightness: number;
  contrast: number;
  saturate: number;
  rotationDeg: 0 | 90 | 180 | 270;
  flipX: boolean;
  strokes: DrawStroke[];
  overlays: OverlayItem[];
}

const DEFAULT_ITEM_EDIT: PerItemEditState = {
  filterId: 'none',
  brightness: 100,
  contrast: 100,
  saturate: 100,
  rotationDeg: 0,
  flipX: false,
  strokes: [],
  overlays: [],
};

const FILTERS = [
  { id: 'none', label: 'Normal', css: 'none' },
  { id: 'vivid', label: 'Vivid', css: 'saturate(1.45) contrast(1.12)' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.28) saturate(1.25) brightness(1.04)' },
  { id: 'cool', label: 'Cool', css: 'hue-rotate(18deg) saturate(1.15) contrast(1.05)' },
  { id: 'noir', label: 'Noir', css: 'grayscale(1) contrast(1.25)' },
  { id: 'fade', label: 'Fade', css: 'contrast(0.85) brightness(1.08) saturate(0.85)' },
  { id: 'dreamy', label: 'Dreamy', css: 'brightness(1.08) contrast(0.95) saturate(1.3)' },
];

const FONTS = [
  { id: 'sans', label: 'Modern', className: 'font-sans font-bold', css: 'bold 28px system-ui, sans-serif' },
  { id: 'serif', label: 'Classic', className: 'font-serif font-bold italic', css: 'italic bold 28px Georgia, serif' },
  { id: 'mono', label: 'Type', className: 'font-mono font-bold', css: 'bold 24px monospace' },
  { id: 'playful', label: 'Bold', className: 'font-sans font-black tracking-wide uppercase', css: '900 26px system-ui, sans-serif' },
];

const TEXT_COLORS = ['#FFFFFF', '#111116', '#EC4899', '#F59E0B', '#22D3EE', '#E43136'];
const STICKERS = ['❤️', '🔥', '😂', '✨', '📚', '🦋', '👀', '🥳', '💯', '🎵'];

function computeFilterCss(edit: PerItemEditState): string {
  const f = FILTERS.find((x) => x.id === edit.filterId) || FILTERS[0];
  const parts: string[] = [];
  if (f.css !== 'none') parts.push(f.css);
  if (edit.brightness !== 100) parts.push(`brightness(${edit.brightness}%)`);
  if (edit.contrast !== 100) parts.push(`contrast(${edit.contrast}%)`);
  if (edit.saturate !== 100) parts.push(`saturate(${edit.saturate}%)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export const ChatMediaEditorModal: React.FC<ChatMediaEditorModalProps> = ({
  files,
  kind,
  onCancel,
  onConfirm,
}) => {
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [editsByIndex, setEditsByIndex] = useState<Record<number, PerItemEditState>>({});
  const [activeTool, setActiveTool] = useState<'filter' | 'adjust' | 'draw' | 'text' | 'sticker'>('filter');

  const [drawColor, setDrawColor] = useState('#EC4899');
  const [drawWidth, setDrawWidth] = useState(4);
  const isDrawingRef = useRef(false);

  const [viewLimit, setViewLimit] = useState<0 | 1 | 2>(1);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [textInput, setTextInput] = useState('');
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [textFont, setTextFont] = useState(FONTS[0]);
  const [captionText, setCaptionText] = useState('');
  const [exporting, setExporting] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const draggingIdRef = useRef<string | null>(null);

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviewUrls(urls);
    setActiveIndex(0);
    setEditsByIndex({});
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [files]);

  const currentFile = files[activeIndex] || files[0];
  const currentUrl = previewUrls[activeIndex] || '';
  const currentKind: 'image' | 'video' = currentFile?.type.startsWith('video/') ? 'video' : kind;
  const currentEdit = editsByIndex[activeIndex] || DEFAULT_ITEM_EDIT;

  const updateCurrentEdit = (updater: (prev: PerItemEditState) => PerItemEditState) => {
    setEditsByIndex((prev) => ({
      ...prev,
      [activeIndex]: updater(prev[activeIndex] || DEFAULT_ITEM_EDIT),
    }));
  };

  const combinedFilterCss = useMemo(() => computeFilterCss(currentEdit), [currentEdit]);

  const transformCss = useMemo(() => {
    const ops: string[] = [];
    if (currentEdit.rotationDeg !== 0) ops.push(`rotate(${currentEdit.rotationDeg}deg)`);
    if (currentEdit.flipX) ops.push('scaleX(-1)');
    return ops.length > 0 ? ops.join(' ') : undefined;
  }, [currentEdit.rotationDeg, currentEdit.flipX]);

  const addTextOverlay = () => {
    const clean = textInput.trim();
    if (!clean) return;
    const id = `txt_${Date.now()}`;
    updateCurrentEdit((prev) => ({
      ...prev,
      overlays: [
        ...prev.overlays,
        {
          id,
          kind: 'text',
          content: clean,
          xPct: 50,
          yPct: 48,
          color: textColor,
          fontClass: textFont.className,
          fontCss: textFont.css,
        },
      ],
    }));
    setSelectedOverlayId(id);
    setTextInput('');
  };

  const addStickerOverlay = (emoji: string) => {
    const id = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    updateCurrentEdit((prev) => ({
      ...prev,
      overlays: [
        ...prev.overlays,
        {
          id,
          kind: 'sticker',
          content: emoji,
          xPct: 45 + Math.round(Math.random() * 14),
          yPct: 40 + Math.round(Math.random() * 16),
          color: '#FFFFFF',
          fontClass: '',
          fontCss: '44px system-ui, sans-serif',
        },
      ],
    }));
    setSelectedOverlayId(id);
  };

  const getStagePct = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return { xPct: 50, yPct: 50 };
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { xPct: 50, yPct: 50 };
    return {
      xPct: Math.max(2, Math.min(98, ((clientX - rect.left) / rect.width) * 100)),
      yPct: Math.max(2, Math.min(98, ((clientY - rect.top) / rect.height) * 100)),
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === 'draw' && currentKind === 'image') {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      isDrawingRef.current = true;
      const pt = getStagePct(e.clientX, e.clientY);
      updateCurrentEdit((prev) => ({
        ...prev,
        strokes: [...prev.strokes, { color: drawColor, width: drawWidth, points: [pt] }],
      }));
      return;
    }
    setSelectedOverlayId(null);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDrawingRef.current && activeTool === 'draw' && currentKind === 'image') {
      const pt = getStagePct(e.clientX, e.clientY);
      updateCurrentEdit((prev) => {
        if (prev.strokes.length === 0) return prev;
        const last = prev.strokes[prev.strokes.length - 1];
        return {
          ...prev,
          strokes: [...prev.strokes.slice(0, -1), { ...last, points: [...last.points, pt] }],
        };
      });
      return;
    }

    const id = draggingIdRef.current;
    if (!id) return;
    const pt = getStagePct(e.clientX, e.clientY);
    updateCurrentEdit((prev) => ({
      ...prev,
      overlays: prev.overlays.map((o) =>
        o.id === id
          ? { ...o, xPct: Math.max(6, Math.min(94, pt.xPct)), yPct: Math.max(6, Math.min(94, pt.yPct)) }
          : o
      ),
    }));
  };

  const handleStagePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
    isDrawingRef.current = false;
    draggingIdRef.current = null;
  };

  const bakeImageForIndex = async (idx: number): Promise<EditedChatMediaItem> => {
    const targetFile = files[idx];
    const targetUrl = previewUrls[idx];
    const targetKind: 'image' | 'video' = targetFile.type.startsWith('video/') ? 'video' : kind;
    const edit = editsByIndex[idx] || DEFAULT_ITEM_EDIT;
    const filterCss = computeFilterCss(edit);

    if (
      targetKind !== 'image' ||
      (filterCss === 'none' &&
        edit.rotationDeg === 0 &&
        !edit.flipX &&
        edit.overlays.length === 0 &&
        edit.strokes.length === 0)
    ) {
      return { file: targetFile, kind: targetKind, filterCss };
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not load image for export.'));
      el.src = targetUrl;
    });

    const maxDim = 1440;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const srcW = Math.max(1, Math.round(img.naturalWidth * scale));
    const srcH = Math.max(1, Math.round(img.naturalHeight * scale));
    const swapped = edit.rotationDeg === 90 || edit.rotationDeg === 270;
    const width = swapped ? srcH : srcW;
    const height = swapped ? srcW : srcH;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { file: targetFile, kind: 'image', filterCss };

    ctx.save();
    ctx.filter = filterCss;
    ctx.translate(width / 2, height / 2);
    if (edit.rotationDeg !== 0) ctx.rotate((edit.rotationDeg * Math.PI) / 180);
    if (edit.flipX) ctx.scale(-1, 1);
    ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
    ctx.restore();
    ctx.filter = 'none';

    const baseScale = Math.max(0.8, width / 400);

    for (const stroke of edit.strokes) {
      if (stroke.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width * baseScale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo((stroke.points[0].xPct / 100) * width, (stroke.points[0].yPct / 100) * height);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo((stroke.points[i].xPct / 100) * width, (stroke.points[i].yPct / 100) * height);
      }
      ctx.stroke();
      ctx.restore();
    }

    for (const item of edit.overlays) {
      const x = (item.xPct / 100) * width;
      const y = (item.yPct / 100) * height;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (item.kind === 'sticker') {
        ctx.font = `${Math.round(40 * baseScale)}px system-ui, sans-serif`;
        ctx.fillText(item.content, x, y);
      } else {
        const sizePx = Math.round(24 * baseScale);
        ctx.font = item.fontCss.replace(/\d+px/, `${sizePx}px`);
        ctx.shadowColor = 'rgba(0,0,0,0.65)';
        ctx.shadowBlur = Math.round(8 * baseScale);
        ctx.fillStyle = item.color;
        ctx.fillText(item.content, x, y);
      }
      ctx.restore();
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
    );
    if (!blob) return { file: targetFile, kind: 'image', filterCss };
    const baseName = targetFile.name.replace(/\.[^.]+$/, '') || `edited_${idx + 1}`;
    return {
      file: new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }),
      kind: 'image',
      filterCss: 'none',
    };
  };

  const handleSend = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const exportedItems: EditedChatMediaItem[] = [];
      for (let i = 0; i < files.length; i++) {
        exportedItems.push(await bakeImageForIndex(i));
      }
      await onConfirm({
        items: exportedItems,
        viewLimit,
        captionText: captionText.trim(),
      });
    } finally {
      setExporting(false);
    }
  };

  const modalContent = (
    <div className="fixed inset-0 z-[100] flex flex-col bg-[#08080C] text-white select-none">
      {/* Top Bar */}
      <div className="flex h-13 shrink-0 items-center justify-between gap-2 px-3 sm:px-4 border-b border-white/10">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full bg-white/10 p-2 hover:bg-white/20 cursor-pointer shrink-0"
          aria-label="Cancel editor"
        >
          <X className="h-4 w-4 sm:h-5 sm:w-5" />
        </button>

        <div className="flex items-center gap-1 rounded-full bg-white/10 p-1 overflow-x-auto no-scrollbar">
          {[
            { id: 'filter' as const, label: 'Filters', icon: Sliders },
            { id: 'adjust' as const, label: 'Adjust', icon: SunMedium },
            ...(currentKind === 'image'
              ? [
                  { id: 'draw' as const, label: 'Draw', icon: PenTool },
                  { id: 'text' as const, label: 'Text', icon: Type },
                  { id: 'sticker' as const, label: 'Stickers', icon: Smile },
                ]
              : []),
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTool(id)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTool === id ? 'bg-white text-black' : 'text-white/75 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {currentKind === 'image' ? (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() =>
                updateCurrentEdit((prev) => ({
                  ...prev,
                  rotationDeg: ((prev.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270,
                }))
              }
              className="rounded-full bg-white/10 p-2 hover:bg-white/20 cursor-pointer"
              title="Rotate 90°"
              aria-label="Rotate 90 degrees"
            >
              <RotateCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => updateCurrentEdit((prev) => ({ ...prev, flipX: !prev.flipX }))}
              className={`rounded-full p-2 cursor-pointer ${
                currentEdit.flipX ? 'bg-[#EC4899] text-white' : 'bg-white/10 hover:bg-white/20'
              }`}
              title="Flip horizontal"
              aria-label="Flip horizontal"
            >
              <FlipHorizontal className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="w-8 shrink-0" />
        )}
      </div>

      {/* Center Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-3 overflow-hidden">
        <div
          ref={stageRef}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerEnd}
          onPointerCancel={handleStagePointerEnd}
          className={`relative inline-flex items-center justify-center max-h-full max-w-full rounded-2xl overflow-hidden bg-black border border-white/15 touch-none ${
            activeTool === 'draw' && currentKind === 'image' ? 'cursor-crosshair' : ''
          }`}
        >
          {currentUrl &&
            (currentKind === 'image' ? (
              <img
                src={currentUrl}
                alt="Edit preview"
                draggable={false}
                style={{ filter: combinedFilterCss, transform: transformCss }}
                className="block max-h-[48vh] sm:max-h-[54vh] max-w-full w-auto h-auto object-contain pointer-events-none select-none transition-transform duration-200"
              />
            ) : (
              <video
                src={currentUrl}
                controls
                playsInline
                style={{ filter: combinedFilterCss }}
                className="block max-h-[48vh] sm:max-h-[54vh] max-w-full w-auto h-auto object-contain"
              />
            ))}

          {currentKind === 'image' && currentEdit.strokes.length > 0 && (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              {currentEdit.strokes.map((stroke, idx) => (
                <polyline
                  key={idx}
                  fill="none"
                  stroke={stroke.color}
                  strokeWidth={stroke.width * 0.32}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={stroke.points.map((p) => `${p.xPct},${p.yPct}`).join(' ')}
                />
              ))}
            </svg>
          )}

          {currentEdit.overlays.map((item) => {
            const isSelected = selectedOverlayId === item.id;
            return (
              <div
                key={item.id}
                onPointerDown={(e) => {
                  if (activeTool === 'draw') return;
                  e.stopPropagation();
                  draggingIdRef.current = item.id;
                  setSelectedOverlayId(item.id);
                }}
                style={{
                  left: `${item.xPct}%`,
                  top: `${item.yPct}%`,
                  color: item.color,
                  transform: 'translate(-50%, -50%)',
                }}
                className={`absolute cursor-grab active:cursor-grabbing drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] ${
                  isSelected ? 'ring-1 ring-white/70 rounded-lg px-1.5 py-0.5 bg-black/25' : ''
                } ${
                  item.kind === 'sticker' ? 'text-4xl' : `text-lg sm:text-2xl whitespace-nowrap ${item.fontClass}`
                }`}
              >
                {item.content}
                {isSelected && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateCurrentEdit((prev) => ({
                        ...prev,
                        overlays: prev.overlays.filter((o) => o.id !== item.id),
                      }));
                      setSelectedOverlayId(null);
                    }}
                    className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[10px] text-white align-middle cursor-pointer"
                    aria-label="Delete overlay"
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Multi-File Bundle Thumbnail Switcher (when 2-8 files selected) */}
      {files.length > 1 && (
        <div className="shrink-0 flex items-center justify-center gap-1.5 overflow-x-auto px-3 py-1.5 border-t border-white/10 bg-[#0C0C12] no-scrollbar">
          {files.map((f, idx) => {
            const url = previewUrls[idx];
            const isActive = idx === activeIndex;
            const itemState = editsByIndex[idx];
            const isModified = Boolean(
              itemState &&
                (itemState.filterId !== 'none' ||
                  itemState.brightness !== 100 ||
                  itemState.contrast !== 100 ||
                  itemState.saturate !== 100 ||
                  itemState.rotationDeg !== 0 ||
                  itemState.flipX ||
                  itemState.strokes.length > 0 ||
                  itemState.overlays.length > 0)
            );
            return (
              <button
                key={`${f.name}-${idx}`}
                type="button"
                onClick={() => {
                  setSelectedOverlayId(null);
                  setActiveIndex(idx);
                }}
                className={`relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border-2 transition-all cursor-pointer ${
                  isActive ? 'border-[#EC4899] scale-105' : 'border-white/20 opacity-75 hover:opacity-100'
                }`}
              >
                {url &&
                  (f.type.startsWith('video/') ? (
                    <video src={url} muted playsInline className="h-full w-full object-cover" />
                  ) : (
                    <img src={url} alt={`Item ${idx + 1}`} className="h-full w-full object-cover" />
                  ))}
                <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[9px] font-bold">
                  {idx + 1}
                </span>
                {isModified && (
                  <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[#EC4899]" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Tool Controls + View Limit + Send */}
      <div className="shrink-0 border-t border-white/10 bg-[#101016] px-3 sm:px-4 py-2.5 space-y-2.5 pb-[max(0.6rem,env(safe-area-inset-bottom))]">
        {activeTool === 'filter' && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {FILTERS.map((f) => {
              const active = currentEdit.filterId === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => updateCurrentEdit((prev) => ({ ...prev, filterId: f.id }))}
                  className="flex shrink-0 flex-col items-center gap-1 cursor-pointer"
                >
                  <div
                    className={`h-11 w-11 overflow-hidden rounded-xl border-2 transition-all ${
                      active ? 'border-[#EC4899] scale-105' : 'border-white/15'
                    }`}
                  >
                    {currentUrl && currentKind === 'image' ? (
                      <img src={currentUrl} alt={f.label} style={{ filter: f.css }} className="h-full w-full object-cover" />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-br from-[#EC4899] via-[#8B5CF6] to-[#3B82F6]" style={{ filter: f.css }} />
                    )}
                  </div>
                  <span className={`text-[10px] font-semibold ${active ? 'text-[#EC4899]' : 'text-white/70'}`}>
                    {f.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {activeTool === 'adjust' && (
          <div className="grid grid-cols-3 gap-2.5 text-[11px]">
            <label className="space-y-1">
              <span className="flex justify-between text-white/75">
                <span>Bright</span>
                <span>{currentEdit.brightness}%</span>
              </span>
              <input
                type="range"
                min={50}
                max={150}
                value={currentEdit.brightness}
                onChange={(e) => updateCurrentEdit((prev) => ({ ...prev, brightness: Number(e.target.value) }))}
                className="w-full accent-[#EC4899]"
              />
            </label>
            <label className="space-y-1">
              <span className="flex justify-between text-white/75">
                <span>Contrast</span>
                <span>{currentEdit.contrast}%</span>
              </span>
              <input
                type="range"
                min={50}
                max={150}
                value={currentEdit.contrast}
                onChange={(e) => updateCurrentEdit((prev) => ({ ...prev, contrast: Number(e.target.value) }))}
                className="w-full accent-[#EC4899]"
              />
            </label>
            <label className="space-y-1">
              <span className="flex justify-between text-white/75">
                <span>Saturate</span>
                <span>{currentEdit.saturate}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={200}
                value={currentEdit.saturate}
                onChange={(e) => updateCurrentEdit((prev) => ({ ...prev, saturate: Number(e.target.value) }))}
                className="w-full accent-[#EC4899]"
              />
            </label>
          </div>
        )}

        {activeTool === 'draw' && currentKind === 'image' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {TEXT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDrawColor(c)}
                  style={{ backgroundColor: c }}
                  className={`h-6 w-6 rounded-full border-2 cursor-pointer ${
                    drawColor === c ? 'border-white scale-110' : 'border-white/25'
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              {[2, 4, 8].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setDrawWidth(sz)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                    drawWidth === sz ? 'bg-white text-black' : 'bg-white/10 text-white/75'
                  }`}
                >
                  {sz === 2 ? 'Thin' : sz === 4 ? 'Med' : 'Thick'}
                </button>
              ))}
              <button
                type="button"
                disabled={currentEdit.strokes.length === 0}
                onClick={() => updateCurrentEdit((prev) => ({ ...prev, strokes: prev.strokes.slice(0, -1) }))}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-white/85 hover:bg-white/20 disabled:opacity-40 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
              <button
                type="button"
                disabled={currentEdit.strokes.length === 0}
                onClick={() => updateCurrentEdit((prev) => ({ ...prev, strokes: [] }))}
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {activeTool === 'text' && currentKind === 'image' && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTextOverlay();
                  }
                }}
                placeholder="Type text to add (tap & drag on photo)..."
                maxLength={80}
                className="flex-1 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-white placeholder-white/45 outline-none focus:border-[#EC4899]"
              />
              <button
                type="button"
                onClick={addTextOverlay}
                disabled={!textInput.trim()}
                className="rounded-xl bg-[#EC4899] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {FONTS.map((font) => (
                  <button
                    key={font.id}
                    type="button"
                    onClick={() => setTextFont(font)}
                    className={`rounded-lg px-2 py-1 text-[11px] cursor-pointer ${
                      textFont.id === font.id ? 'bg-white text-black font-semibold' : 'bg-white/10 text-white/75'
                    }`}
                  >
                    {font.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                {TEXT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setTextColor(c)}
                    style={{ backgroundColor: c }}
                    className={`h-5 w-5 rounded-full border-2 cursor-pointer ${
                      textColor === c ? 'border-white scale-110' : 'border-white/25'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTool === 'sticker' && currentKind === 'image' && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {STICKERS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => addStickerOverlay(emoji)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-xl hover:scale-110 hover:bg-white/20 transition-transform cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* View Limit Selector + Caption + Send */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-full bg-white/10 p-1">
            <Eye className="ml-2 mr-1 h-3.5 w-3.5 text-white/65" />
            {(
              [
                { value: 1, label: '1x Once' },
                { value: 2, label: '2x Twice' },
                { value: 0, label: '∞ Keep' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setViewLimit(opt.value)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  viewLimit === opt.value
                    ? 'bg-gradient-to-r from-[#EC4899] to-[#8B5CF6] text-white shadow'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-1 min-w-[180px] items-center gap-2">
            <input
              type="text"
              value={captionText}
              onChange={(e) => setCaptionText(e.target.value)}
              placeholder="Add caption..."
              maxLength={300}
              className="flex-1 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-white placeholder-white/45 outline-none focus:border-[#EC4899]"
            />
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleSend()}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#EC4899] via-[#8B5CF6] to-[#3B82F6] px-4 py-2 text-xs font-semibold text-white shadow-lg hover:opacity-95 disabled:opacity-50 cursor-pointer shrink-0"
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {exporting ? 'Sending…' : files.length > 1 ? `Send (${files.length})` : 'Send'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
