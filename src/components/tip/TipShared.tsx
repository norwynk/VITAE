'use client';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import '@/app/tip.css';
import type { TipScore } from '@/domain/model';
import { type PhotoFrame, TIP_GOAL_SPECS, scoreWord } from '@/domain/tip';
import { type Owner, ownerFor } from '@/brand/owners';
import { loadTipPhotos } from '@/services/tipPhotos';

/** The Prick Score as a ring that fills up. */
export function ScoreRing({ score, size = 180, colour = 'var(--pink)', label = 'Prick Score', animate = true }: { score: number; size?: number; colour?: string; label?: string; animate?: boolean }) {
  const [shown, setShown] = useState(animate ? 0 : score);
  useEffect(() => {
    if (!animate) return;
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 1400);
      setShown(Math.round(score * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [score, animate]);
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <div className="tip-ring" style={{ width: size, height: size, fontSize: size / 11, '--ring': colour } as CSSProperties} role="img" aria-label={`${label}: ${score} out of 100`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={r} className="tip-ring__track" />
        <circle cx="50" cy="50" r={r} className="tip-ring__fill" strokeDasharray={c} strokeDashoffset={c * (1 - shown / 100)} />
      </svg>
      <div className="tip-ring__text">
        <strong>{shown}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}

/** Outline guide drawn over the photo slot, so everyone stands the same way. */
export function FrameGuide({ frame }: { frame: PhotoFrame }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeDasharray: '4 3', vectorEffect: 'non-scaling-stroke' as const };
  const body = (
    <>
      <circle cx="50" cy="20" r="8" {...common} />
      <path d="M50 29 C38 29 34 33 33 42 L30 70 M50 29 C62 29 66 33 67 42 L70 70 M36 40 L38 78 L42 120 M64 40 L62 78 L58 120 M42 78 L58 78" {...common} />
    </>
  );
  const shapes: Record<PhotoFrame, ReactNode> = {
    'body-front': body,
    'body-back': body,
    'body-side': (
      <>
        <circle cx="50" cy="20" r="8" {...common} />
        <path d="M48 29 C44 31 43 36 44 44 C45 52 42 60 44 78 L46 120 M52 29 C58 32 60 40 58 50 C57 58 60 66 57 78 L54 120 M50 40 L52 66" {...common} />
      </>
    ),
    'face-front': (
      <>
        <ellipse cx="50" cy="56" rx="24" ry="32" {...common} />
        <path d="M26 56 H74 M50 24 V88" {...common} strokeDasharray="1 4" />
      </>
    ),
    'face-left': (
      <>
        <ellipse cx="50" cy="56" rx="20" ry="32" {...common} />
        <path d="M70 52 L80 56 L70 60" {...common} strokeDasharray="none" />
      </>
    ),
    'face-right': (
      <>
        <ellipse cx="50" cy="56" rx="20" ry="32" {...common} />
        <path d="M30 52 L20 56 L30 60" {...common} strokeDasharray="none" />
      </>
    ),
    'belly-side': <path d="M44 18 C40 30 40 40 44 50 C50 58 58 62 58 74 C58 86 50 94 44 104 M60 18 C62 30 64 40 62 50" {...common} />,
    close: <path d="M24 34 V24 H34 M66 24 H76 V34 M76 86 V96 H66 M34 96 H24 V86" {...common} strokeDasharray="none" />,
    spot: <path d="M24 34 V24 H34 M66 24 H76 V34 M76 86 V96 H66 M34 96 H24 V86 M50 54 V66 M44 60 H56" {...common} strokeDasharray="none" />,
  };
  return (
    <svg className="tip-guide" viewBox="0 0 100 133" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {shapes[frame]}
    </svg>
  );
}

/** Drag to compare: before on the left of the line, now on the right. */
export function BeforeAfter({ before, after, label }: { before: string; after: string; label: string }) {
  const [pos, setPos] = useState(50);
  return (
    <figure className="tip-compare">
      <div className="tip-compare__stage" style={{ '--pos': `${pos}%` } as CSSProperties}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={after} alt={`${label}, now`} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={before} alt={`${label}, before`} className="tip-compare__before" />
        <span className="tip-compare__line" aria-hidden="true" />
        <span className="tip-compare__tag tip-compare__tag--before">Before</span>
        <span className="tip-compare__tag tip-compare__tag--after">Now</span>
        <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label={`Compare ${label}: before and now`} />
      </div>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

/** Loads photos by id once, for the member or an owner. */
export function useTipPhotos(ids: string[]): { photos: Record<string, string>; error: string | null } {
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const key = ids.join(',');
  const loaded = useRef('');
  useEffect(() => {
    if (!key || loaded.current === key) return;
    loaded.current = key;
    loadTipPhotos(key.split(','))
      .then(setPhotos)
      .catch((e: Error) => setError(e.message || 'Photos could not be loaded'));
  }, [key]);
  return { photos, error };
}

/** The score, the word, every rating as a bar, the measurements and the photos. */
export function ScoreSummary({ score, animate = false, photos }: { score: TipScore; animate?: boolean; photos?: Record<string, string> }) {
  const spec = TIP_GOAL_SPECS[score.goal];
  const lowest = [...spec.ratings].sort((a, b) => (score.ratings[a.id] ?? 0) - (score.ratings[b.id] ?? 0))[0];
  return (
    <div className="tip-summary">
      <div className="tip-summary__head">
        <ScoreRing score={score.score} colour={spec.colour} animate={animate} />
        <div>
          <p className="eyebrow">{spec.label}</p>
          <p className="tip-summary__word display">{scoreWord(score.score)}</p>
          {lowest && (
            <p className="small">
              Lowest: <strong>{lowest.label.toLowerCase()}</strong> ({score.ratings[lowest.id]}/10). That&apos;s where Pillow Talk starts.
            </p>
          )}
        </div>
      </div>
      <ul className="tip-bars">
        {spec.ratings.map((r) => (
          <li key={r.id}>
            <span>{r.label}</span>
            <span className="tip-bars__track" aria-hidden="true">
              <span style={{ width: `${(score.ratings[r.id] ?? 0) * 10}%`, background: spec.colour }} />
            </span>
            <strong>{score.ratings[r.id]}/10</strong>
          </li>
        ))}
      </ul>
      {spec.measures.some((m) => score.measures[m.id] !== undefined) && (
        <dl className="tip-measures">
          {spec.measures
            .filter((m) => score.measures[m.id] !== undefined)
            .map((m) => (
              <div key={m.id}>
                <dt>{m.label}</dt>
                <dd>
                  {score.measures[m.id]} <span>{m.unit}</span>
                </dd>
              </div>
            ))}
        </dl>
      )}
      {photos && score.photos.length > 0 && (
        <div className="tip-thumbs">
          {score.photos.map((p) => {
            const shot = spec.photos.find((s) => s.id === p.angle);
            return (
              <figure key={p.documentId}>
                {photos[p.documentId] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photos[p.documentId]} alt={shot?.label ?? p.angle} />
                ) : (
                  <span className="tip-thumbs__wait" aria-label="Loading photo" />
                )}
                <figcaption>{shot?.label ?? p.angle}</figcaption>
              </figure>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Before and now, side by side: score change, every rating, measurements and a slider per photo. */
export function ProofCompare({ before, now, photos }: { before: TipScore; now: TipScore; photos: Record<string, string> }) {
  const spec = TIP_GOAL_SPECS[now.goal];
  const delta = now.score - before.score;
  const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  return (
    <div className="tip-proof">
      <div className="tip-proof__scores">
        <ScoreRing score={before.score} colour="#b9b2a8" label="Before" animate={false} size={130} />
        <span className="tip-proof__arrow" aria-hidden="true">→</span>
        <ScoreRing score={now.score} colour={spec.colour} label="Now" size={130} />
        <p className={`tip-proof__delta ${delta >= 0 ? 'is-up' : 'is-down'}`}>
          {sign(delta)} <span>points</span>
        </p>
      </div>
      <ul className="tip-bars tip-bars--compare">
        {spec.ratings.map((r) => {
          const a = before.ratings[r.id] ?? 0;
          const b = now.ratings[r.id] ?? 0;
          return (
            <li key={r.id}>
              <span>{r.label}</span>
              <span className="tip-bars__track" aria-hidden="true">
                <span className="tip-bars__before" style={{ width: `${a * 10}%` }} />
                <span style={{ width: `${b * 10}%`, background: spec.colour }} />
              </span>
              <strong>
                {a} → {b}
              </strong>
            </li>
          );
        })}
      </ul>
      {spec.measures.some((m) => before.measures[m.id] !== undefined && now.measures[m.id] !== undefined) && (
        <dl className="tip-measures">
          {spec.measures
            .filter((m) => before.measures[m.id] !== undefined && now.measures[m.id] !== undefined)
            .map((m) => {
              const d = Math.round((now.measures[m.id] - before.measures[m.id]) * 10) / 10;
              return (
                <div key={m.id}>
                  <dt>{m.label}</dt>
                  <dd>
                    {now.measures[m.id]} <span>{m.unit}</span>
                  </dd>
                  <dd className="tip-measures__delta">
                    {sign(d)} {m.unit} since you started
                  </dd>
                </div>
              );
            })}
        </dl>
      )}
      {spec.photos.map((shot) => {
        const a = before.photos.find((p) => p.angle === shot.id);
        const b = now.photos.find((p) => p.angle === shot.id);
        if (!a || !b || !photos[a.documentId] || !photos[b.documentId]) return null;
        return <BeforeAfter key={shot.id} before={photos[a.documentId]} after={photos[b.documentId]} label={shot.label} />;
      })}
    </div>
  );
}

/** Round photo of the owner on a Pillow Talk time, cut from the About page photos. */
export function OwnerAvatar({ name, size = 56, owner: given }: { name?: string; size?: number; owner?: Owner }) {
  const owner = given ?? ownerFor(name);
  if (!owner) return <span className="tip-avatar tip-avatar--blank" style={{ width: size, height: size }} aria-hidden="true">{(name ?? '?').charAt(0)}</span>;
  const scale = size / owner.crop.size;
  return (
    <span
      className="tip-avatar"
      role="img"
      aria-label={owner.name}
      style={{
        width: size,
        height: size,
        backgroundImage: `url(${owner.photo})`,
        backgroundSize: `${owner.width * scale}px ${owner.height * scale}px`,
        backgroundPosition: `${-owner.crop.x * scale}px ${-owner.crop.y * scale}px`,
      }}
    />
  );
}
