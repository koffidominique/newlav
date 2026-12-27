import type { InternalMessageAttachment } from '../types';
import { isSupabaseConfigured, supabase } from './supabase';
import { isUuid } from '../store/entityMapper';
import { generateId } from '../utils/format';

export const MAX_ATTACHMENTS_PER_MESSAGE = 4;
const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 MB before compression
const MAX_DIMENSION = 1280;
const JPEG_QUALITY = 0.78;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const STORAGE_BUCKET = 'internal-chat-media';

/**
 * Only permit safe HTTP(S) URLs and raster base64 image data URLs.
 */
export function isSafeImageUrl(url: string): boolean {
  if (!url) return false;
  return (
    url.startsWith('https://') ||
    url.startsWith('http://') ||
    /^data:image\/(jpeg|png|webp);base64,/i.test(url)
  );
}

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Format image invalide ou corrompu.'));
    img.src = src;
  });
}

function dataUrlToBlob(dataUrl: string, mimeType: string): Blob {
  const [, base64 = ''] = dataUrl.split(',');
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

function sanitizeFilename(name: string): string {
  const clean = name.replace(/[^\w.\-\s()]/g, '_').trim();
  return clean.slice(0, 100) || 'preuve.jpg';
}

/**
 * Compresses an uploaded photo on the client and uploads it to the private
 * station storage bucket when online/configured. Falls back cleanly to the
 * compressed data URL offline so field users can attach proofs immediately.
 */
export async function prepareInternalChatAttachment(
  file: File,
  stationId: string,
  isOnline: boolean
): Promise<InternalMessageAttachment> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Seules les photos JPG, PNG ou WebP sont acceptées.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('La photo dépasse la taille maximale de 10 Mo.');
  }

  const rawDataUrl = await fileToDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Compression image indisponible sur cet appareil.');
  ctx.drawImage(img, 0, 0, width, height);

  const outputMime: InternalMessageAttachment['mimeType'] = 'image/jpeg';
  const compressedDataUrl = canvas.toDataURL(outputMime, JPEG_QUALITY);
  const blob = dataUrlToBlob(compressedDataUrl, outputMime);
  const id = generateId('iatt');
  const safeName = sanitizeFilename(file.name);

  if (isOnline && isSupabaseConfigured && supabase && isUuid(stationId)) {
    try {
      const storagePath = `${stationId}/${id}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, blob, {
          contentType: outputMime,
          upsert: false,
        });
      if (!uploadError) {
        const { data: signedData } = await supabase.storage
          .from(STORAGE_BUCKET)
          .createSignedUrl(storagePath, 60 * 60 * 24 * 30);
        if (signedData?.signedUrl && isSafeImageUrl(signedData.signedUrl)) {
          return {
            id,
            name: safeName,
            mimeType: outputMime,
            url: signedData.signedUrl,
            sizeBytes: blob.size,
            width,
            height,
          };
        }
      }
    } catch {
      // Gracefully fall back to the compressed data URL if bucket is not yet applied.
    }
  }

  return {
    id,
    name: safeName,
    mimeType: outputMime,
    url: compressedDataUrl,
    sizeBytes: blob.size,
    width,
    height,
  };
}
