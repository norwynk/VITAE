/**
 * Prick Score photos from the browser. Each photo is turned upright and shrunk
 * to a JPEG on the phone first (which also drops the phone's location from the
 * file), then sent. Live: uploaded to the member's own quarantine folder and
 * cleaned again by the server. Demo: kept on the demo server only.
 */
import { publicDataMode } from '@/config';
import { RepositoryError } from './repository';

const MAX_SIDE = 1600;
const BATCH = 8;

/** Upright, at most 1600 pixels on the long side, JPEG. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new RepositoryError('That file isn’t a photo');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new RepositoryError('That photo could not be opened. Try a JPEG or take it again.');
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new RepositoryError('That photo could not be prepared'))), 'image/jpeg', 0.85));
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new RepositoryError('That photo could not be read'));
    reader.readAsDataURL(blob);
  });
}

async function demoPost<T>(body: unknown): Promise<T> {
  const res = await fetch('/api/demo', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new RepositoryError(data?.error?.message ?? 'Request failed', data?.error?.code, res.status);
  return data as T;
}

async function call<T>(name: string, data: unknown): Promise<T> {
  const [{ httpsCallable }, { firebase }] = await Promise.all([import('firebase/functions'), import('./firebase')]);
  try {
    return (await httpsCallable(firebase().functions, name, { timeout: 90_000 })(data)).data as T;
  } catch (e) {
    const err = e as { message?: string; code?: string };
    throw new RepositoryError(err.message ?? 'Request failed', err.code);
  }
}

/** Sends one photo for one shot (front, side...). Returns the stored photo's id. */
export async function sendTipPhoto(file: File, angle: string, uid: string): Promise<{ id: string; preview: string }> {
  const blob = await shrinkPhoto(file);
  const preview = await toDataUrl(blob);
  if (publicDataMode() !== 'live') return { ...(await demoPost<{ id: string }>({ action: 'tipPhoto', dataUrl: preview, angle })), preview };
  const [{ ref, uploadBytes }, { firebase }] = await Promise.all([import('firebase/storage'), import('./firebase')]);
  const name = `tip-${angle}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.jpg`.replace(/[^A-Za-z0-9._-]/g, '');
  const storagePath = `incoming/${uid}/${name}`;
  try {
    await uploadBytes(ref(firebase().storage, storagePath), blob, { contentType: 'image/jpeg' });
  } catch {
    throw new RepositoryError('The photo didn’t upload. Check your signal and try again.');
  }
  return { ...(await call<{ id: string }>('sendTipPhoto', { storagePath, angle })), preview };
}

/** Photos by id, as images ready to show. Only what this person may see comes back. */
export async function loadTipPhotos(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < ids.length; i += BATCH) {
    const documentIds = ids.slice(i, i + BATCH);
    const { photos } =
      publicDataMode() === 'live' ? await call<{ photos: Record<string, string> }>('getTipPhotos', { documentIds }) : await demoPost<{ photos: Record<string, string> }>({ action: 'tipPhotos', documentIds });
    Object.assign(out, photos);
  }
  return out;
}
