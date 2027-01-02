/**
 * Instagram-style client-side photo & video compression before uploading to Firebase Storage.
 * Falls back safely to the original File if compression is unsupported or doesn't reduce size.
 */

export interface CompressionOptions {
  maxImageDimension?: number;
  imageQuality?: number;
  minImageBytesToCompress?: number;
  maxVideoDimension?: number;
  videoBitsPerSecond?: number;
  minVideoBytesToCompress?: number;
}

const DEFAULT_OPTIONS: Required<CompressionOptions> = {
  maxImageDimension: 1440,
  imageQuality: 0.82,
  minImageBytesToCompress: 120 * 1024, // 120 KB
  maxVideoDimension: 1280,
  videoBitsPerSecond: 1_200_000, // ~1.2 Mbps (Instagram-style 720p)
  minVideoBytesToCompress: 1.5 * 1024 * 1024, // 1.5 MB
};

function replaceExtension(filename: string, newExt: string): string {
  const clean = String(filename || 'media').trim() || 'media';
  const dot = clean.lastIndexOf('.');
  const base = dot > 0 ? clean.slice(0, dot) : clean;
  return `${base}.${newExt}`;
}

export async function compressImageFile(
  file: File,
  opts?: CompressionOptions
): Promise<File> {
  const cfg = { ...DEFAULT_OPTIONS, ...opts };
  if (!file.type.startsWith('image/')) return file;
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file;
  if (file.size <= cfg.minImageBytesToCompress) return file;

  try {
    let width = 0;
    let height = 0;
    let drawSource: CanvasImageSource | null = null;
    let bitmap: ImageBitmap | null = null;
    let objectUrl: string | null = null;

    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
    } else {
      objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl!;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
    }

    if (!drawSource || width <= 0 || height <= 0) {
      if (bitmap) bitmap.close();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      return file;
    }

    const scale = Math.min(1, cfg.maxImageDimension / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (bitmap) bitmap.close();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      return file;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawSource, 0, 0, targetW, targetH);

    if (bitmap) bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);

    const outputMime = 'image/webp';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outputMime, cfg.imageQuality)
    );

    if (!blob || blob.size === 0) {
      const jpgBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', cfg.imageQuality)
      );
      if (!jpgBlob || jpgBlob.size >= file.size) return file;
      return new File([jpgBlob], replaceExtension(file.name, 'jpg'), {
        type: 'image/jpeg',
        lastModified: Date.now(),
      });
    }

    if (blob.size >= file.size) return file;
    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
    return new File([blob], replaceExtension(file.name, ext), {
      type: blob.type || outputMime,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}

export async function compressVideoFile(
  file: File,
  opts?: CompressionOptions
): Promise<File> {
  const cfg = { ...DEFAULT_OPTIONS, ...opts };
  if (!file.type.startsWith('video/')) return file;
  if (file.size <= cfg.minVideoBytesToCompress) return file;
  if (typeof MediaRecorder === 'undefined') return file;

  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  const supportedMime = mimeCandidates.find((m) => {
    try {
      return MediaRecorder.isTypeSupported(m);
    } catch {
      return false;
    }
  });
  if (!supportedMime) return file;

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Video metadata timeout')), 8000);
      video.onloadedmetadata = () => {
        clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('Video decode error'));
      };
    });

    const srcW = video.videoWidth || 720;
    const srcH = video.videoHeight || 1280;
    const durationSec = Number.isFinite(video.duration) ? video.duration : 0;
    // Skip very long videos (> 90s) client-side transcoding so UX never freezes
    if (durationSec <= 0 || durationSec > 90) {
      return file;
    }

    const scale = Math.min(1, cfg.maxVideoDimension / Math.max(srcW, srcH));
    const targetW = Math.max(2, Math.round((srcW * scale) / 2) * 2);
    const targetH = Math.max(2, Math.round((srcH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    const canvasStream = canvas.captureStream(24);
    const videoWithStream = video as HTMLVideoElement & {
      captureStream?: () => MediaStream;
      mozCaptureStream?: () => MediaStream;
    };
    const sourceStream =
      typeof videoWithStream.captureStream === 'function'
        ? videoWithStream.captureStream()
        : typeof videoWithStream.mozCaptureStream === 'function'
        ? videoWithStream.mozCaptureStream()
        : null;
    if (sourceStream) {
      sourceStream.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
    }

    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(canvasStream, {
      mimeType: supportedMime,
      videoBitsPerSecond: cfg.videoBitsPerSecond,
      audioBitsPerSecond: 96_000,
    });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      const maxWait = Math.min(100_000, Math.round(durationSec * 1500) + 5000);
      const timer = setTimeout(() => {
        try {
          if (recorder.state !== 'inactive') recorder.stop();
        } catch {}
        reject(new Error('Video compression timeout'));
      }, maxWait);

      recorder.onstop = () => {
        clearTimeout(timer);
        resolve(new Blob(chunks, { type: supportedMime.split(';')[0] }));
      };
      recorder.onerror = () => {
        clearTimeout(timer);
        reject(new Error('MediaRecorder failed'));
      };
    });

    let rafId = 0;
    const drawFrame = () => {
      if (video.paused || video.ended) return;
      ctx.drawImage(video, 0, 0, targetW, targetH);
      rafId = requestAnimationFrame(drawFrame);
    };

    recorder.start(250);
    await video.play();
    drawFrame();

    await new Promise<void>((resolve) => {
      video.onended = () => resolve();
    });

    cancelAnimationFrame(rafId);
    if (recorder.state !== 'inactive') recorder.stop();

    const compressedBlob = await donePromise;
    if (!compressedBlob || compressedBlob.size === 0 || compressedBlob.size >= file.size) {
      return file;
    }

    const ext = compressedBlob.type.includes('mp4') ? 'mp4' : 'webm';
    return new File([compressedBlob], replaceExtension(file.name, ext), {
      type: compressedBlob.type || 'video/webm',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    try {
      video.pause();
    } catch {}
    URL.revokeObjectURL(objectUrl);
  }
}

export async function compressMediaForUpload(
  file: File,
  opts?: CompressionOptions
): Promise<File> {
  if (!file) return file;
  if (file.type.startsWith('image/')) {
    return compressImageFile(file, opts);
  }
  if (file.type.startsWith('video/')) {
    return compressVideoFile(file, opts);
  }
  return file;
}
