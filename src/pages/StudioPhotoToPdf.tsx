import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Gauge,
  ImagePlus,
  Images,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  PHOTO_PDF_PRESETS,
  PhotoPdfPresetId,
  createPhotoPdf,
} from '../services/pdf/photoToPdf';

interface StudioPhotoToPdfProps {
  base: string;
  onUploadToBook: (file: File, title: string, description: string) => void;
}

interface PhotoItem {
  id: string;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
}

interface GeneratedPhotoPdf {
  file: File;
  url: string;
  title: string;
  description: string;
  pageCount: number;
  originalBytes: number;
  compressedBytes: number;
  presetLabel: string;
}

const MAX_PHOTOS = 40;
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 KB';
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(value >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function safeFileBase(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || 'photo-book';
}

function getImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      if (image.naturalWidth && image.naturalHeight) {
        resolve({ width: image.naturalWidth, height: image.naturalHeight });
      } else {
        reject(new Error('Invalid image dimensions.'));
      }
    };
    image.onerror = () => reject(new Error('Image could not be decoded.'));
    image.src = url;
  });
}

const StudioPhotoToPdf: React.FC<StudioPhotoToPdfProps> = ({ base, onUploadToBook }) => {
  const [items, setItems] = useState<PhotoItem[]>([]);
  const [title, setTitle] = useState('');
  const [presetId, setPresetId] = useState<PhotoPdfPresetId>('balanced');
  const [dragActive, setDragActive] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, name: '' });
  const [error, setError] = useState('');
  const [result, setResult] = useState<GeneratedPhotoPdf | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef<PhotoItem[]>([]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(
    () => () => {
      itemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    },
    []
  );

  useEffect(() => {
    setResult(null);
  }, [items, presetId, title]);

  useEffect(() => {
    if (!result) return;
    const url = result.url;
    return () => URL.revokeObjectURL(url);
  }, [result]);

  const totalOriginalBytes = useMemo(
    () => items.reduce((sum, item) => sum + item.file.size, 0),
    [items]
  );
  const activePreset = useMemo(
    () => PHOTO_PDF_PRESETS.find((preset) => preset.id === presetId) || PHOTO_PDF_PRESETS[1],
    [presetId]
  );

  const addFiles = async (incomingFiles: FileList | File[]) => {
    const incoming = Array.from(incomingFiles);
    if (incoming.length === 0) return;

    const remaining = Math.max(0, MAX_PHOTOS - itemsRef.current.length);
    if (remaining === 0) {
      setError(`You can add up to ${MAX_PHOTOS} photos in one PDF.`);
      return;
    }

    const candidates = incoming.slice(0, remaining);
    const ignoredForLimit = incoming.length - candidates.length;
    const rejected: string[] = [];
    const loaded: PhotoItem[] = [];

    setError('');
    setLoadingFiles(true);
    try {
      for (const file of candidates) {
        if (!file.type.startsWith('image/')) {
          rejected.push(`${file.name} is not an image`);
          continue;
        }
        if (file.size > MAX_IMAGE_BYTES) {
          rejected.push(`${file.name} is larger than 40 MB`);
          continue;
        }
        const previewUrl = URL.createObjectURL(file);
        try {
          const dimensions = await getImageDimensions(previewUrl);
          loaded.push({
            id: `photo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            file,
            previewUrl,
            width: dimensions.width,
            height: dimensions.height,
          });
        } catch {
          URL.revokeObjectURL(previewUrl);
          rejected.push(`${file.name} could not be read`);
        }
      }

      if (loaded.length > 0) {
        setItems((previous) => [...previous, ...loaded]);
      }

      const notices: string[] = [];
      if (ignoredForLimit > 0) notices.push(`${ignoredForLimit} extra photo(s) skipped (limit ${MAX_PHOTOS}).`);
      if (rejected.length > 0) notices.push(`Skipped: ${rejected.slice(0, 3).join(', ')}${rejected.length > 3 ? '…' : ''}.`);
      if (notices.length > 0) setError(notices.join(' '));
    } finally {
      setLoadingFiles(false);
    }
  };

  const removeItem = (id: string) => {
    setItems((previous) => {
      const target = previous.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return previous.filter((item) => item.id !== id);
    });
  };

  const moveItem = (index: number, direction: -1 | 1) => {
    setItems((previous) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= previous.length) return previous;
      const next = [...previous];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  };

  const clearAll = () => {
    itemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setItems([]);
    setError('');
    setProgress({ done: 0, total: 0, name: '' });
  };

  const handleGenerate = async () => {
    if (items.length === 0) {
      setError('Add at least one photo to create a PDF.');
      return;
    }

    setGenerating(true);
    setError('');
    setResult(null);
    setProgress({ done: 0, total: items.length, name: items[0]?.file.name || '' });
    try {
      const documentTitle = title.trim() || 'Photo Book';
      const output = await createPhotoPdf(
        items.map((item) => item.file),
        {
          title: documentTitle,
          presetId,
          onProgress: (completed, total, currentName) =>
            setProgress({ done: completed, total, name: currentName }),
        }
      );
      const file = new File([output.blob], `${safeFileBase(documentTitle)}.pdf`, {
        type: 'application/pdf',
        lastModified: Date.now(),
      });
      const pageWord = output.pageCount === 1 ? 'page' : 'pages';
      setResult({
        file,
        url: URL.createObjectURL(output.blob),
        title: documentTitle,
        description: `A photo book of ${output.pageCount} ${pageWord}, created in Redcover Studio.`,
        pageCount: output.pageCount,
        originalBytes: output.originalBytes,
        compressedBytes: output.compressedBytes,
        presetLabel: output.preset.label,
      });
    } catch (generationError) {
      setError(
        generationError instanceof Error
          ? generationError.message
          : 'Could not create the PDF. Please try again.'
      );
    } finally {
      setGenerating(false);
      setProgress({ done: 0, total: 0, name: '' });
    }
  };

  const handleUploadToBook = () => {
    if (!result || result.file.size > MAX_UPLOAD_BYTES) return;
    onUploadToBook(result.file, result.title, result.description);
  };

  const exceedsUploadLimit = Boolean(result && result.file.size > MAX_UPLOAD_BYTES);

  const compressionSummary = useMemo(() => {
    if (!result) return '';
    if (result.originalBytes > 0 && result.compressedBytes < result.originalBytes) {
      const saved = Math.round((1 - result.compressedBytes / result.originalBytes) * 100);
      return `${saved}% smaller than the source photos`;
    }
    return `${formatBytes(result.originalBytes)} source photos recompressed for PDF`;
  }, [result]);

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={`${base}/`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#60606A] transition-colors hover:text-[#E43136] dark:text-[#A4A4AE] dark:hover:text-[#FF777B]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Studio dashboard
        </Link>
        <span className="text-[11px] text-[#8A8A95]">Free · In-browser · No watermark</span>
      </div>

      <section className="relative overflow-hidden rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#E43136]/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-3xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#E43136]">
              Studio tool
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold sm:text-3xl">Photos to PDF</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#70707B] dark:text-[#A4A4AE]">
              Combine JPG, PNG, WebP, or other browser-readable photos into one compressed PDF.
              Download it instantly or send it to the Redcover uploader with your title already filled.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-white px-3 py-1.5 text-[11px] font-semibold dark:border-[#30303A] dark:bg-[#1A1A20]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Private on-device conversion
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E5EA] bg-white px-3 py-1.5 text-[11px] font-semibold dark:border-[#30303A] dark:bg-[#1A1A20]">
              <Gauge className="h-3.5 w-3.5 text-[#E43136]" />
              Smart image compression
            </span>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          <div className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold">
                  <Images className="h-4 w-4 text-[#E43136]" />
                  Add photos
                </h3>
                <p className="mt-1 text-[11px] text-[#8A8A95]">
                  Add up to {MAX_PHOTOS} photos (max 40 MB each). Order here becomes the PDF page order.
                </p>
              </div>
              {items.length > 0 ? (
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={loadingFiles || generating || items.length >= MAX_PHOTOS}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDDDE3] px-3 py-2 text-[11px] font-semibold transition-colors hover:border-[#E43136] disabled:opacity-50 dark:border-[#30303A]"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Add more
                </button>
              ) : null}
            </div>

            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(event) => {
                const files = event.target.files;
                if (files) void addFiles(files);
                event.target.value = '';
              }}
            />

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragActive(false);
                void addFiles(event.dataTransfer.files);
              }}
              className={`mt-4 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-10 text-center transition-colors ${
                dragActive
                  ? 'border-[#E43136] bg-[#FFF0F1] dark:bg-[#2A1518]'
                  : 'border-[#DDDDE3] bg-[#FAFAFB] dark:border-[#30303A] dark:bg-[#0F0F13]'
              }`}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF0F1] text-[#E43136] dark:bg-[#2A1518]">
                {loadingFiles ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : (
                  <ImagePlus className="h-6 w-6" />
                )}
              </div>
              <p className="mt-3 text-sm font-bold">
                {loadingFiles ? 'Reading photos…' : 'Drag & drop photos here'}
              </p>
              <p className="mt-1 text-[11px] text-[#8A8A95]">
                or choose files from your phone, tablet, or computer
              </p>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={loadingFiles || generating || items.length >= MAX_PHOTOS}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#E43136] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#C9272D] disabled:opacity-50"
              >
                <ImagePlus className="h-4 w-4" />
                {items.length > 0 ? 'Add more photos' : 'Choose photos'}
              </button>
            </div>

            {items.length > 0 ? (
              <>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#EEEEF2] pt-4 dark:border-[#25252E]">
                  <p className="text-[11px] text-[#8A8A95]">
                    {items.length} photo{items.length === 1 ? '' : 's'} · {formatBytes(totalOriginalBytes)} before compression
                  </p>
                  <button
                    type="button"
                    onClick={clearAll}
                    disabled={generating}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#777782] transition-colors hover:text-red-600 disabled:opacity-50 dark:text-[#A4A4AE]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear all
                  </button>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {items.map((item, index) => (
                    <div
                      key={item.id}
                      className="overflow-hidden rounded-xl border border-[#E5E5EA] bg-white dark:border-[#30303A] dark:bg-[#1A1A20]"
                    >
                      <div className="relative aspect-[4/3] overflow-hidden bg-[#F5F5F7] dark:bg-[#0F0F13]">
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                        <span className="absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                          {index + 1}
                        </span>
                      </div>
                      <div className="p-2.5">
                        <p className="truncate text-[11px] font-semibold" title={item.file.name}>
                          {item.file.name}
                        </p>
                        <p className="mt-0.5 text-[10px] text-[#8A8A95]">
                          {item.width}×{item.height} · {formatBytes(item.file.size)}
                        </p>
                        <div className="mt-2 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => moveItem(index, -1)}
                            disabled={generating || index === 0}
                            title="Move earlier"
                            aria-label={`Move ${item.file.name} earlier`}
                            className="rounded-md border border-[#E5E5EA] p-1 text-[#60606A] transition-colors hover:border-[#E43136] hover:text-[#E43136] disabled:opacity-30 dark:border-[#30303A] dark:text-[#A4A4AE]"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveItem(index, 1)}
                            disabled={generating || index === items.length - 1}
                            title="Move later"
                            aria-label={`Move ${item.file.name} later`}
                            className="rounded-md border border-[#E5E5EA] p-1 text-[#60606A] transition-colors hover:border-[#E43136] hover:text-[#E43136] disabled:opacity-30 dark:border-[#30303A] dark:text-[#A4A4AE]"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            disabled={generating}
                            title="Remove photo"
                            aria-label={`Remove ${item.file.name}`}
                            className="ml-auto rounded-md p-1 text-[#8A8A95] transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-30 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </div>

        <div className="space-y-5">
          <div className="rounded-2xl border border-[#E5E5EA] bg-white p-5 shadow-xs dark:border-[#25252E] dark:bg-[#15151A] sm:p-6">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <Sparkles className="h-4 w-4 text-[#E43136]" />
              PDF settings
            </h3>

            <label className="mt-4 block text-[11px] font-semibold text-[#60606A] dark:text-[#A4A4AE]">
              PDF / book title
              <input
                type="text"
                value={title}
                maxLength={120}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setError('');
                }}
                placeholder="e.g. Family Trip 2026"
                className="mt-1.5 w-full rounded-xl border border-[#DDDDE3] bg-[#FAFAFB] px-3 py-2.5 text-xs font-medium outline-none transition-colors focus:border-[#E43136] dark:border-[#30303A] dark:bg-[#0F0F13]"
              />
            </label>
            <p className="mt-1.5 text-[10px] leading-relaxed text-[#8A8A95]">
              Used for the PDF file name, PDF metadata, and the book title when you send it to the uploader.
            </p>

            <p className="mt-5 text-[11px] font-semibold text-[#60606A] dark:text-[#A4A4AE]">
              Compression
            </p>
            <div className="mt-2 grid gap-2">
              {PHOTO_PDF_PRESETS.map((preset) => {
                const selected = preset.id === presetId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setPresetId(preset.id);
                      setError('');
                    }}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-[#E43136] bg-[#FFF0F1] dark:bg-[#2A1518]'
                        : 'border-[#E5E5EA] hover:border-[#E43136] dark:border-[#30303A]'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className={`block text-xs font-semibold ${selected ? 'text-[#E43136]' : ''}`}>
                        {preset.label}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-[#8A8A95]">{preset.detail}</span>
                    </span>
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        selected ? 'border-[#E43136]' : 'border-[#C6C6CF]'
                      }`}
                    >
                      {selected ? <span className="h-2 w-2 rounded-full bg-[#E43136]" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-[#FAFAFB] px-3 py-2 text-[10px] text-[#8A8A95] dark:bg-[#18181D]">
              <span>{items.length} page{items.length === 1 ? '' : 's'}</span>
              <span>{formatBytes(totalOriginalBytes)} source</span>
            </div>

            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={items.length === 0 || loadingFiles || generating}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#E43136] px-4 py-3 text-xs font-semibold text-white transition-colors hover:bg-[#C9272D] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Compressing {Math.min(progress.done + 1, progress.total || 1)}/{progress.total || items.length}…
                </>
              ) : (
                <>
                  <FileText className="h-4 w-4" />
                  Create compressed PDF
                </>
              )}
            </button>

            {generating ? (
              <div className="mt-3">
                <div className="h-1.5 overflow-hidden rounded-full bg-[#F1F1F4] dark:bg-[#25252E]">
                  <div
                    className="h-full rounded-full bg-[#E43136] transition-all"
                    style={{
                      width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 8}%`,
                    }}
                  />
                </div>
                <p className="mt-1.5 truncate text-[10px] text-[#8A8A95]">
                  {progress.name ? `Compressing ${progress.name}…` : 'Compressing photos…'}
                </p>
              </div>
            ) : null}

            {error ? (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[11px] leading-relaxed text-red-700 dark:border-red-900/40 dark:bg-red-950/20 dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}
          </div>

          {result ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 shadow-xs dark:border-emerald-900/40 dark:bg-emerald-950/20 sm:p-6">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold">Your PDF is ready</h3>
                  <p className="mt-1 break-all text-[11px] text-[#60606A] dark:text-[#B0B0BA]">
                    {result.file.name}
                  </p>
                  <p className="mt-1 text-[11px] text-[#60606A] dark:text-[#B0B0BA]">
                    {result.pageCount} page{result.pageCount === 1 ? '' : 's'} · {formatBytes(result.compressedBytes)} ·{' '}
                    {result.presetLabel}
                  </p>
                  <p className="mt-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    {compressionSummary}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-2">
                <a
                  href={result.url}
                  download={result.file.name}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#E43136] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#C9272D]"
                >
                  <Download className="h-4 w-4" />
                  Download PDF
                </a>
                <button
                  type="button"
                  onClick={handleUploadToBook}
                  disabled={exceedsUploadLimit}
                  title={
                    exceedsUploadLimit
                      ? 'This PDF is larger than the 25 MB upload limit.'
                      : undefined
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#E43136] bg-white px-4 py-2.5 text-xs font-semibold text-[#E43136] transition-colors hover:bg-[#FFF0F1] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#1A1A20] dark:hover:bg-[#2A1518]"
                >
                  <Upload className="h-4 w-4" />
                  Upload to Redcover
                </button>
                <a
                  href={result.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#DDDDE3] bg-white px-4 py-2.5 text-xs font-semibold transition-colors hover:border-[#E43136] dark:border-[#30303A] dark:bg-[#1A1A20]"
                >
                  <ExternalLink className="h-4 w-4" />
                  Preview PDF
                </a>
              </div>
              {exceedsUploadLimit ? (
                <p className="mt-3 flex items-start gap-1.5 text-[10px] leading-relaxed text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  This PDF is over Redcover's 25 MB upload limit. Download it now, or choose a lower
                  compression preset and create it again to upload.
                </p>
              ) : (
                <p className="mt-3 text-[10px] leading-relaxed text-[#70707B] dark:text-[#A4A4AE]">
                  Upload to Redcover opens the book uploader with this PDF and title filled in. Review the
                  details, then publish the book or save it as a draft.
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#DDDDE3] bg-white p-5 text-center dark:border-[#30303A] dark:bg-[#15151A]">
              <RefreshCw className="mx-auto h-5 w-5 text-[#B0B0BA]" />
              <p className="mt-2 text-xs font-semibold">PDF appears here</p>
              <p className="mt-1 text-[11px] leading-relaxed text-[#8A8A95]">
                Each photo becomes one page. Compression runs on your device, so nothing is uploaded until
                you choose to publish.
              </p>
            </div>
          )}
        </div>
      </section>

      <p className="pb-2 text-[10px] leading-relaxed text-[#8A8A95]">
        Current preset: {activePreset.label} ({activePreset.detail}). Photos with transparency are placed
        on a white background. For the smallest PDF, choose the “Smallest file” preset.
      </p>
    </div>
  );
};

export default StudioPhotoToPdf;
