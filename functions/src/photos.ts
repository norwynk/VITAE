/**
 * Prick Score photos. A member uploads a JPEG to their own quarantine folder;
 * the server decodes and re-encodes it (which drops everything but the pixels,
 * phone location included), stores the clean copy where no client can reach it,
 * and records it as a CLEAN progress photo. Photos come back to the member and
 * the two owners as data URLs, never as links.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import * as jpeg from 'jpeg-js';
import { type Actor, type DocumentRecord, DOCUMENT_MAX_BYTES } from '../../src/domain/model';
import { DomainError } from '../../src/domain/commands';
import { QUARANTINE_PREFIX } from '../../src/domain/documents';
import { TIP_GOAL_SPECS, journeyOf } from '../../src/domain/tip';
import { loadMemberScope } from './store';

const FILE_NAME_RE = /^[A-Za-z0-9._-]{1,120}$/;
/** Biggest photo kept: the long side, in pixels. Phones send far more than anyone needs to compare. */
const MAX_SIDE = 1600;
export const PHOTOS_PER_CALL = 8;

/** Nearest-neighbour shrink so the stored photo stays small. Quality is plenty for side-by-side. */
function shrink(img: { width: number; height: number; data: Uint8Array }) {
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  if (scale === 1) return img;
  const width = Math.round(img.width * scale);
  const height = Math.round(img.height * scale);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(img.height - 1, Math.floor(y / scale));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(img.width - 1, Math.floor(x / scale));
      const s = (sy * img.width + sx) * 4;
      const d = (y * width + x) * 4;
      data[d] = img.data[s];
      data[d + 1] = img.data[s + 1];
      data[d + 2] = img.data[s + 2];
      data[d + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Decode, shrink and re-encode: what comes out is pixels and nothing else. */
export function cleanJpeg(raw: Buffer): Buffer {
  if (raw.length < 4 || raw[0] !== 0xff || raw[1] !== 0xd8 || raw[2] !== 0xff) throw new DomainError('INVALID', 'Photos must be JPEG images');
  let img;
  try {
    img = jpeg.decode(raw, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 50, maxMemoryUsageInMB: 512 });
  } catch {
    throw new DomainError('INVALID', 'That photo could not be read. Try taking it again.');
  }
  if (img.width < 200 || img.height < 200) throw new DomainError('INVALID', 'That photo is too small. Try taking it again.');
  return jpeg.encode(shrink(img), 85).data;
}

export async function registerTipPhoto(db: Firestore, who: Actor, input: { storagePath?: unknown; angle?: unknown }, id: string, now: Date) {
  if (who.role !== 'MEMBER') throw new DomainError('FORBIDDEN', 'Only members send Prick Score photos');
  const storagePath = typeof input.storagePath === 'string' ? input.storagePath : '';
  const angle = typeof input.angle === 'string' ? input.angle : '';
  const parts = storagePath.split('/');
  if (parts.length !== 3 || parts[0] !== QUARANTINE_PREFIX || parts[1] !== who.uid || !FILE_NAME_RE.test(parts[2])) {
    throw new DomainError('FORBIDDEN', 'Photos must be uploaded to your own folder');
  }
  const store = await loadMemberScope(db, who.uid);
  const journey = journeyOf(store, who.uid);
  if (!journey) throw new DomainError('PRECONDITION', 'Start Just the Tip first');
  const shot = TIP_GOAL_SPECS[journey.goal].photos.find((p) => p.id === angle);
  if (!shot) throw new DomainError('INVALID', 'Unknown photo');

  const bucket = getStorage().bucket();
  const incoming = bucket.file(storagePath);
  const [meta] = await incoming.getMetadata().catch(() => [undefined]);
  if (!meta) throw new DomainError('NOT_FOUND', 'Upload the photo first');
  if (Number(meta.size) > DOCUMENT_MAX_BYTES) throw new DomainError('INVALID', 'Photos must be 10 MB or smaller');
  const [raw] = await incoming.download();
  const clean = cleanJpeg(raw);
  const cleanPath = `photos/${who.uid}/${id}.jpg`;
  await bucket.file(cleanPath).save(clean, { contentType: 'image/jpeg', resumable: false });
  await incoming.delete().catch(() => undefined);

  const record: DocumentRecord = {
    id,
    memberId: who.uid,
    name: `Prick Score: ${shot.label}`,
    category: 'PROGRESS_PHOTO',
    contentType: 'image/jpeg',
    sizeBytes: clean.length,
    storagePath: cleanPath,
    scanStatus: 'CLEAN',
    uploadedAt: now.toISOString(),
  };
  await db.doc(`documents/${id}`).set(record);
  return { id };
}

/** The member's own photos, or anyone's for the two owners (the founder, or the member's assigned clinician). */
export async function readTipPhotos(db: Firestore, who: Actor, documentIds: unknown, clinicianAssigned: (memberId: string) => Promise<boolean>) {
  if (!Array.isArray(documentIds) || documentIds.length > PHOTOS_PER_CALL || documentIds.some((d) => typeof d !== 'string' || !d)) {
    throw new DomainError('INVALID', `Ask for up to ${PHOTOS_PER_CALL} photos at a time`);
  }
  const bucket = getStorage().bucket();
  const photos: Record<string, string> = {};
  for (const id of documentIds as string[]) {
    const snap = await db.doc(`documents/${id}`).get();
    const doc = snap.data() as DocumentRecord | undefined;
    if (!doc || doc.category !== 'PROGRESS_PHOTO' || doc.scanStatus !== 'CLEAN') continue;
    const allowed =
      (who.role === 'MEMBER' && who.uid === doc.memberId) || who.role === 'SUPER_ADMIN' || (who.role === 'CLINICIAN' && (await clinicianAssigned(doc.memberId)));
    if (!allowed) throw new DomainError('FORBIDDEN', 'You do not have access to these photos');
    const [bytes] = await bucket.file(doc.storagePath).download();
    photos[id] = `data:image/jpeg;base64,${bytes.toString('base64')}`;
  }
  return { photos };
}
