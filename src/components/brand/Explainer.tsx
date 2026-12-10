'use client';
import Image from 'next/image';
import Link from 'next/link';
import { ScrollFilm } from './ScrollFilm';

const VIDEO = '/video/dont-take-pricks-from-strangers.mp4';
const POSTER = '/video/dont-take-pricks-from-strangers.jpg';

/**
 * "Don't take pricks from strangers": the 40-second animated explainer,
 * straight under the hero on both homepages. It plays by itself when scrolled to.
 */
export function Explainer() {
  return (
    <section className="explainer section" aria-labelledby="explainer-title">
      <div className="container explainer__grid">
        <div className="explainer__copy" data-reveal>
          <h2 id="explainer-title" className="visually-hidden">Don&apos;t take pricks from strangers.</h2>
          <Image
            className="explainer__photo"
            src="/brand/dont-take-pricks-from-strangers.webp"
            alt="A man in sunglasses and a tracksuit holding a cardboard sign that reads: Don't take pricks from strangers"
            width={1122}
            height={1402}
            sizes="(max-width: 760px) 92vw, 520px"
          />
          <p className="serif-i explainer__lead">Know where you&apos;re getting your peptides from.</p>
          <Link href="/start" className="btn">
            Find your prick
          </Link>
        </div>
        <div className="explainer__phone" data-reveal style={{ '--delay': '150ms' } as React.CSSProperties}>
          <ScrollFilm
            className="explainer__video"
            src={VIDEO}
            poster={POSTER}
            width={720}
            height={1280}
            length="0:40"
            label="Don't take pricks from strangers: a 40-second animated film about PRICK, with captions"
          />
        </div>
      </div>
    </section>
  );
}
