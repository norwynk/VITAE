import Link from 'next/link';

/**
 * The way in to the Royal Prick Experience from the homepages.
 * It is an optional extra, so this always says nobody needs it, or bloods, to start.
 */
export function RoyalPrickBand() {
  return (
    <section className="repeat-script repeat-script--royal" aria-labelledby="royal-prick-title">
      <div className="container repeat-script__inner">
        <div className="repeat-script__body">
          <div>
            <p className="eyebrow">Want someone in your corner?</p>
            <h2 id="royal-prick-title" className="display repeat-script__title">
              This prick comes to you.
            </h2>
          </div>
          <p>
            The Royal Prick Experience is the hands-on way to start: a nurse at your door for your first dose, a doctor who talks to you one-on-one, and
            one person running it all for you. Want proof it&apos;s working? Add bloods before and after, and see the receipts.
          </p>
          <Link href="/royal-prick" className="btn">
            Get the royal treatment
          </Link>
          <p className="royal-band__note">
            Purely optional. Most people start online, with no package and no blood test. Some protocols do need bloods first, and your clinician will tell you if yours does.
          </p>
        </div>
        <Link href="/royal-prick#film" className="royal-band__film" aria-label="Watch the 50-second film about the Royal Prick Experience">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/video/the-royal-prick-experience.jpg" alt="" width={1920} height={1080} loading="lazy" />
          <span className="explainer__play">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M8 5.5v13l11-6.5z" />
            </svg>
            <span>Watch · 0:50</span>
          </span>
        </Link>
      </div>
    </section>
  );
}
