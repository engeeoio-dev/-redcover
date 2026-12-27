export type PhotoPdfPresetId = 'small' | 'balanced' | 'high';

export interface PhotoPdfPreset {
  id: PhotoPdfPresetId;
  label: string;
  detail: string;
  maxDimension: number;
  quality: number;
}

export interface PhotoPdfResult {
  blob: Blob;
  pageCount: number;
  originalBytes: number;
  compressedBytes: number;
  preset: PhotoPdfPreset;
}

export const PHOTO_PDF_PRESETS: PhotoPdfPreset[] = [
  {
    id: 'small',
    label: 'Smallest file',
    detail: '1200 px · 60% JPEG quality',
    maxDimension: 1200,
    quality: 0.6,
  },
  {
    id: 'balanced',
    label: 'Balanced',
    detail: '1600 px · 72% JPEG quality',
    maxDimension: 1600,
    quality: 0.72,
  },
  {
    id: 'high',
    label: 'High quality',
    detail: '2200 px · 84% JPEG quality',
    maxDimension: 2200,
    quality: 0.84,
  },
];

interface EncodedPhoto {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('This image could not be decoded by your browser.'));
    image.src = url;
  });
}

async function encodePhoto(file: File, preset: PhotoPdfPreset): Promise<EncodedPhoto> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    const sourceWidth = image.naturalWidth || image.width;
    const sourceHeight = image.naturalHeight || image.height;
    if (!sourceWidth || !sourceHeight) {
      throw new Error(`"${file.name}" has invalid image dimensions.`);
    }

    const longestEdge = Math.max(sourceWidth, sourceHeight);
    const scale = Math.min(1, preset.maxDimension / longestEdge);
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Your browser could not prepare the image compression canvas.');
    }

    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);

    const jpegBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', preset.quality);
    });
    if (!jpegBlob) {
      throw new Error(`"${file.name}" could not be compressed.`);
    }

    return {
      jpeg: new Uint8Array(await jpegBlob.arrayBuffer()),
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function unicodePdfString(value: string): string {
  const text = (value || 'Photo Book').slice(0, 180);
  let hex = 'FEFF';
  for (let index = 0; index < text.length; index += 1) {
    hex += text.charCodeAt(index).toString(16).padStart(4, '0').toUpperCase();
  }
  return `<${hex}>`;
}

function buildPhotoPdf(photos: EncodedPhoto[], title: string): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const write = (part: Uint8Array | string) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    chunks.push(bytes);
    offset += bytes.length;
  };

  write('%PDF-1.4\n');
  write(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const firstPageObject = 4;
  const totalObjects = 3 + photos.length * 3;
  const offsets = new Array<number>(totalObjects + 1).fill(0);
  const pageObjectIds = photos.map((_, index) => firstPageObject + index * 3);

  const beginObject = (objectId: number) => {
    offsets[objectId] = offset;
    write(`${objectId} 0 obj\n`);
  };
  const endObject = () => write('endobj\n');

  beginObject(1);
  write('<< /Type /Catalog /Pages 2 0 R >>\n');
  endObject();

  beginObject(2);
  write(
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${photos.length} >>\n`
  );
  endObject();

  beginObject(3);
  write(
    `<< /Title ${unicodePdfString(title)} /Producer (Redcover Studio) /Creator (Redcover Studio Photo to PDF) >>\n`
  );
  endObject();

  photos.forEach((photo, index) => {
    const pageId = pageObjectIds[index];
    const contentId = pageId + 1;
    const imageId = pageId + 2;

    const pageLongEdge = 841.89;
    const pageScale = pageLongEdge / Math.max(photo.width, photo.height);
    const pageWidth = Math.max(1, photo.width * pageScale);
    const pageHeight = Math.max(1, photo.height * pageScale);
    const widthText = pageWidth.toFixed(2);
    const heightText = pageHeight.toFixed(2);
    const content = encoder.encode(
      `q\n${widthText} 0 0 ${heightText} 0 0 cm\n/Im0 Do\nQ\n`
    );

    beginObject(pageId);
    write(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthText} ${heightText}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\n`
    );
    endObject();

    beginObject(contentId);
    write(`<< /Length ${content.length} >>\nstream\n`);
    write(content);
    write('endstream\n');
    endObject();

    beginObject(imageId);
    write(
      `<< /Type /XObject /Subtype /Image /Width ${photo.width} /Height ${photo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${photo.jpeg.length} >>\nstream\n`
    );
    write(photo.jpeg);
    write('\nendstream\n');
    endObject();
  });

  const xrefOffset = offset;
  write(`xref\n0 ${totalObjects + 1}\n`);
  write('0000000000 65535 f \n');
  for (let objectId = 1; objectId <= totalObjects; objectId += 1) {
    write(`${String(offsets[objectId]).padStart(10, '0')} 00000 n \n`);
  }
  write(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const output = new Uint8Array(offset);
  let cursor = 0;
  chunks.forEach((chunk) => {
    output.set(chunk, cursor);
    cursor += chunk.length;
  });
  return output;
}

export async function createPhotoPdf(
  files: File[],
  options: {
    title?: string;
    presetId?: PhotoPdfPresetId;
    onProgress?: (completed: number, total: number, currentName: string) => void;
  } = {}
): Promise<PhotoPdfResult> {
  if (files.length === 0) {
    throw new Error('Add at least one photo to create a PDF.');
  }

  const preset =
    PHOTO_PDF_PRESETS.find((item) => item.id === options.presetId) || PHOTO_PDF_PRESETS[1];
  const encoded: EncodedPhoto[] = [];

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    options.onProgress?.(index, files.length, file.name);
    try {
      encoded.push(await encodePhoto(file, preset));
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Image compression failed.';
      throw new Error(`${file.name}: ${reason}`);
    }
    options.onProgress?.(index + 1, files.length, file.name);
  }

  const pdfBytes = buildPhotoPdf(encoded, options.title?.trim() || 'Photo Book');
  const pdfBuffer = new ArrayBuffer(pdfBytes.byteLength);
  new Uint8Array(pdfBuffer).set(pdfBytes);
  const blob = new Blob([pdfBuffer], { type: 'application/pdf' });

  return {
    blob,
    pageCount: encoded.length,
    originalBytes: files.reduce((total, file) => total + file.size, 0),
    compressedBytes: blob.size,
    preset,
  };
}
