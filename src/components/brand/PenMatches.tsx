'use client';
import Link from 'next/link';
import RANGE from '@/brand/range.json';
import { PEN_BRANDS, feelingLine } from '@/brand/pens';
import { MEN_ANGLES } from '@/brand/sides';
import { penSafety } from '@/domain/penSafety';
import { PenStage } from './Pen';
import { worldStyle } from './worldStyle';

const FACTS = Object.fromEntries(RANGE.products.map((p) => [p.id, p]));

/**
 * Their likely pens, out in the open: what each one is for, what's in it and
 * what a course looks like, without another click. A starting point for the
 * conversation; the clinician decides what, if anything, is right.
 */
export function PenMatches({
  slugs,
  men = false,
  onAsk,
  askLinks = false,
  asked = [],
  ranked = true,
  chosen,
  onChoose,
}: {
  slugs: string[];
  men?: boolean;
  /** In the account: ask the clinician about this pen here. */
  onAsk?: (slug: string) => void;
  /** Elsewhere: "Request this pen" opens the account with this pen ready. */
  askLinks?: boolean;
  /** Already with the clinician: no second ask. */
  asked?: string[];
  /** Best first: the first is tagged "Closest match". */
  ranked?: boolean;
  /** In the screening: the pen they're requesting. */
  chosen?: string;
  onChoose?: (slug: string) => void;
}) {
  const pens = slugs.filter((s) => PEN_BRANDS[s] && FACTS[s]);
  if (!pens.length) return null;
  return (
    <ul className="plain pen-matches">
      {pens.map((slug, i) => {
        const brand = PEN_BRANDS[slug];
        const facts = FACTS[slug];
        const angle = men ? MEN_ANGLES[slug] : undefined;
        const safety = penSafety(slug);
        return (
          <li key={slug} className={`pen-match${chosen === slug ? ' is-chosen' : ''}`} style={worldStyle(brand.colours)}>
            <div className="pen-match__art" aria-hidden="true">
              <PenStage colours={brand.colours} label={brand.penLabel} botanical={brand.botanical} angle={-56} fit={0.9} />
            </div>
            <div className="pen-match__copy">
              {ranked && i === 0 && pens.length > 1 && <span className="pen-match__top">Recommended for you</span>}
              <h3 className="display pen-match__name">{facts.name}</h3>
              <p className="serif-i pen-match__hook">{angle?.hook ?? brand.hook}</p>
              <p className="pen-match__outcome">{angle?.outcome ?? brand.outcome}</p>
              <dl className="pen-match__facts">
                <div>
                  <dt>What&apos;s in it</dt>
                  <dd>{safety?.contains ?? facts.active_ingredient}</dd>
                </div>
                <div>
                  <dt>How it feels</dt>
                  <dd>{feelingLine(angle ?? brand)}</dd>
                </div>
                {safety?.course && (
                  <div>
                    <dt>A course</dt>
                    <dd>{safety.course} Your doctor sets your dose.</dd>
                  </div>
                )}
                <div>
                  <dt>How you get it</dt>
                  <dd>Only if your doctor approves it. Then it arrives cold, with everything you need.</dd>
                </div>
              </dl>
              <div className="row pen-match__actions">
                {onChoose ? (
                  <button type="button" className={`btn small ${chosen === slug ? 'light' : 'ghost'}`} aria-pressed={chosen === slug} onClick={() => onChoose(slug)}>
                    {chosen === slug ? '✓ Your pen' : 'Choose this one instead'}
                  </button>
                ) : asked.includes(slug) ? (
                  <span className="badge">With your clinician</span>
                ) : onAsk ? (
                  <button type="button" className="btn light small" onClick={() => onAsk(slug)}>
                    Request this pen
                  </button>
                ) : askLinks ? (
                  <Link href={`/app?pen=${slug}`} className="btn light small">
                    Request this pen
                  </Link>
                ) : null}
                <Link href={`/pens/${slug}`} className="link-arrow">
                  The full story
                </Link>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
