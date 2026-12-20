import Link from 'next/link';
import { TIP_PRICE_RAND } from '@/domain/tip';

/** The way in to Just the Tip from the homepages. The free screening is still the other way in. */
export function JustTheTipBand() {
  return (
    <section className="repeat-script repeat-script--royal" aria-labelledby="just-the-tip-title">
      <div className="container repeat-script__inner">
        <div className="repeat-script__body">
          <div>
            <p className="eyebrow">Want a human first?</p>
            <h2 id="just-the-tip-title" className="display repeat-script__title">
              Just the tip. For now.
            </h2>
          </div>
          <p>
            Your Prick Score, built around what you want. Thirty minutes with one of PRICK&apos;s two owners, who&apos;ll show you exactly how to prick. A plan
            written for you, and proof a month in. R{TIP_PRICE_RAND}.
          </p>
          <Link href="/just-the-tip" className="btn">
            Get Just the Tip
          </Link>
          <p className="royal-band__note">Rather just start? The free screening is still right there, and a doctor reviews every one.</p>
        </div>
        <Link href="/just-the-tip" className="royal-band__film" aria-label="Just the Tip: see how it works">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/team/founders.jpg" alt="" width={1672} height={941} loading="lazy" />
        </Link>
      </div>
    </section>
  );
}
