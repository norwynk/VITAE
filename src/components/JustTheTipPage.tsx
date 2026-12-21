'use client';
import Link from 'next/link';
import { type CSSProperties, useState } from 'react';
import { HOUSE_PENS } from '@/brand/housePens';
import { SOURCE_LINE } from '@/brand/source';
import { TIP_GOALS, type TipGoal } from '@/domain/model';
import { PILLOW_TALK_MINUTES, TIP_GOAL_SPECS, TIP_PRICE_RAND } from '@/domain/tip';
import { EditorialStatement } from './brand/Sections';
import { PenStage } from './brand/Pen';
import { ScrollFilm } from './brand/ScrollFilm';
import { BrandPage } from './site/BrandPage';
import { FrameGuide } from './tip/TipShared';
import { TIP_INTENT_KEY } from './tip/intent';

/**
 * Just the Tip: the paid way in. "Sell the thing that sells the thing": R399 for a Prick Score,
 * Pillow Talk with one of the two owners, a written Prick Plan and Proof in the Prick.
 * The free screening stays as the other way in, so this page always says what the R399 adds.
 */
const delay = (ms: number) => ({ '--delay': `${ms}ms` }) as CSSProperties;

const STEPS = [
  {
    title: 'Your Prick Score.',
    body: 'Tell us what you want to change. We ask for exactly the photos, numbers and check-in that goal needs, and turn it into your score out of 100. Private to you and the two of us.',
    job: 'Five minutes and your phone',
  },
  {
    title: 'Pillow Talk.',
    body: `${PILLOW_TALK_MINUTES} minutes with one of PRICK’s two owners. We go through your score, tell you honestly what a protocol can and can’t do for you, and show you exactly how to prick: where, how, and how to do it safely.`,
    job: 'Pick a time and pick up',
  },
  {
    title: 'Your Prick Plan.',
    body: 'Written for you after the call and waiting in your account: which protocol and why, how it runs, what to expect, side effects and the habits that make it work.',
    job: 'Read it',
  },
  {
    title: 'Your doctor decides.',
    body: 'Do your health screening and a doctor reviews it. If a protocol is right for you, it comes to your door, cold all the way. If it isn’t, you’re told why. No yes, no prick.',
    job: 'Answer honestly',
  },
  {
    title: 'Proof in the Prick.',
    body: 'A month after you start, the same photos and check-in, side by side with where you started. Your score then, your score now. Receipts, without the needle in a lab.',
    job: 'Same spot, same light',
  },
];

const COMPARE = [
  { what: 'A doctor reviews your screening', free: true, tip: true },
  { what: 'Your Prick Score: photos, numbers and check-in built around your goal', free: false, tip: true },
  { what: `${PILLOW_TALK_MINUTES} minutes with one of PRICK’s two owners`, free: false, tip: true },
  { what: 'Shown exactly how to prick, before your first one', free: false, tip: true },
  { what: 'A written Prick Plan with your name on it', free: false, tip: true },
  { what: 'Proof in the Prick: before and now, side by side', free: false, tip: true },
];

const FAQ = [
  { q: 'Do I need this to start?', a: 'No. The free screening is still there and most people start with it. Just the Tip is for people who want to talk to a human first, be shown how, and see proof.' },
  { q: 'Is the R399 taken off my protocol?', a: 'No. It pays for your Prick Score, your half hour with one of the owners, your written plan and your Proof in the Prick. Those are yours whether or not you go ahead.' },
  { q: 'Who sees my photos?', a: 'You and PRICK’s two owners. Nobody else: not delivery, not support, not your employer. Photos are cleaned of hidden details, like where they were taken, before they’re stored.' },
  { q: 'Do I have to send photos?', a: 'Only for goals you can see: weight and skin. Energy, hormones, focus and libido need none. For recovery and gut they’re optional. The photos are what make the before and after possible.' },
  { q: 'Will I definitely get a protocol?', a: 'A doctor decides, after your screening. If a protocol isn’t right for you, you’ll hear it straight, on the call and from the doctor. No yes, no prick.' },
  { q: 'What happens on the call?', a: 'A video call, so we can show you how it’s done. We go through your score, what you want, what to honestly expect, which protocol we’d suggest and exactly how to prick: where, how, and how to do it safely.' },
  { q: 'How do I pay?', a: 'For now, we send you a link to pay your R399 before your call.' },
];

const FINALE = HOUSE_PENS.slice(0, 5);

/** The button that opens Just the Tip in their account, and remembers it through signing up. */
function StartButton({ children = `Get Just the Tip, R${TIP_PRICE_RAND}`, light = false }: { children?: string; light?: boolean }) {
  return (
    <Link
      href="/app?tip=1&signup"
      className={`btn${light ? ' light' : ''}`}
      onClick={() => {
        try {
          window.localStorage.setItem(TIP_INTENT_KEY, '1');
        } catch {}
      }}
    >
      {children}
    </Link>
  );
}

/** Pick a goal, see exactly what you'd send. */
function BuiltAroundYou() {
  const [goal, setGoal] = useState<TipGoal>('WEIGHT');
  const spec = TIP_GOAL_SPECS[goal];
  return (
    <section className="section jtt-goals" aria-labelledby="jtt-goals-title">
      <div className="container">
        <div data-reveal>
          <p className="eyebrow">Built around what you want</p>
          <h2 id="jtt-goals-title" className="display pkg-h2">
            Your goal decides
            <br />
            <span className="serif-i">what we ask for.</span>
          </h2>
        </div>
        <div className="jtt-goals__tabs" role="tablist" aria-label="Goals" data-reveal style={delay(100)}>
          {TIP_GOALS.map((g) => (
            <button key={g} type="button" role="tab" aria-selected={g === goal} className={g === goal ? 'is-on' : ''} style={{ '--goal': TIP_GOAL_SPECS[g].colour } as CSSProperties} onClick={() => setGoal(g)}>
              {TIP_GOAL_SPECS[g].label}
            </button>
          ))}
        </div>
        <div className="jtt-goals__panel" role="tabpanel" style={{ '--goal': spec.colour } as CSSProperties}>
          <div>
            <p className="jtt-goals__line serif-i">{spec.line}</p>
            <h3>You send</h3>
            {spec.photos.length > 0 && (
              <ul className="jtt-goals__shots">
                {spec.photos.map((p) => (
                  <li key={p.id}>
                    <span className="jtt-goals__frame">
                      <FrameGuide frame={p.frame} />
                    </span>
                    {p.label}
                    {p.optional && <em>optional</em>}
                  </li>
                ))}
              </ul>
            )}
            <p>{spec.photoIntro}</p>
            {spec.measures.length > 0 && <p>Plus your {spec.measures.map((m) => m.label.toLowerCase()).join(', ')}.</p>}
          </div>
          <div>
            <h3>We score</h3>
            <ul className="jtt-goals__ratings">
              {spec.ratings.map((r) => (
                <li key={r.id}>
                  <strong>{r.label}</strong>
                  <span>
                    {r.low} → {r.high}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/** The 30-second film: every part of Just the Tip, one object at a time. Silent, words on screen. */
function Film() {
  return (
    <section id="film" className="pkg-film section" aria-labelledby="film-title">
      <div className="container">
        <h2 id="film-title" className="display pkg-h2" data-reveal>
          Thirty seconds. <span className="serif-i">The whole thing.</span>
        </h2>
        <div className="pkg-film__frame" data-reveal>
          <ScrollFilm
            className="pkg-film__video"
            src="/video/just-the-tip.mp4"
            poster="/video/just-the-tip.jpg"
            width={1920}
            height={1080}
            length="0:30"
            silent
            label="Just the Tip: a 30-second film. Just the tip, before you commit to anything. Your Prick Score: your photos, your numbers. Pillow Talk: 30 minutes with one of PRICK's two owners. Your person. Your Prick Plan, written for you after your call. Proof in the Prick, a month in, side by side with where you started."
          />
        </div>
      </div>
    </section>
  );
}

export function JustTheTipPage() {
  return (
    <BrandPage doors={false}>
      <section className="pkg-hero">
        <div className="container pkg-hero__grid">
          <div>
            <p className="eyebrow">Just the Tip · R{TIP_PRICE_RAND}</p>
            <h1 className="display pkg-hero__title">
              Just the tip.
              <br />
              For now.
              <span className="serif-i">Then we&apos;ll see.</span>
            </h1>
            <p className="pkg-hero__lead">
              Before you commit to anything, get your Prick Score, {PILLOW_TALK_MINUTES} minutes with one of PRICK&apos;s two owners, a plan written for you, and proof a month
              in. Someone who actually looks after you, from the first question to the first prick.
            </p>
            <div className="pkg-actions">
              <StartButton />
              <a href="#how" className="link-arrow">
                How it works
              </a>
            </div>
            <p className="pkg-hero__note">
              Just want to start? The <Link href="/start">free screening</Link> is still right there. This is for people who want a human first.
            </p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pkg-royal" src="/brand/dick.jpg" alt="Dick, the PRICK mascot, in sunglasses and a PRICK t-shirt" width={1000} height={1000} />
        </div>
      </section>

      <Film />

      <section className="section jtt-why">
        <div className="container narrow">
          <p className="eyebrow" data-reveal>
            Why pay when the screening&apos;s free?
          </p>
          <h2 className="display pkg-h2" data-reveal style={delay(80)}>
            The screening tells a doctor
            <br />
            whether you <span className="serif-i">can.</span>
          </h2>
          <p className="jtt-why__lead" data-reveal style={delay(160)}>
            Just the Tip tells <em>you</em> whether you should, how to do it, and what it&apos;s actually doing for you. With your own numbers, your own photos, and a
            real person who has your back.
          </p>
        </div>
      </section>

      <section id="how" className="pkg-journey section">
        <div className="container">
          <div className="pkg-journey__head" data-reveal>
            <p className="eyebrow">How it works</p>
            <h2 className="display pkg-h2">
              Five steps.
              <br />
              <span className="serif-i">One of us with you for all of them.</span>
            </h2>
          </div>
          <ol className="pkg-steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className="pkg-step" data-reveal style={{ ...delay((i % 3) * 90), '--step-colour': HOUSE_PENS[i % HOUSE_PENS.length].colours.main } as CSSProperties}>
                <div className="pkg-step__num">0{i + 1}</div>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
                <p className="pkg-step__job">
                  <span>Your job</span> {s.job}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <BuiltAroundYou />

      <section className="section jtt-owners">
        <div className="container jtt-owners__grid">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/team/founders.jpg" alt="Dr Kylee Montgomerie and Norwyn K, PRICK's two owners" width={1672} height={941} loading="lazy" data-reveal />
          <div data-reveal style={delay(120)}>
            <p className="eyebrow">Who you&apos;ll talk to</p>
            <h2 className="display pkg-h2">
              Not a call centre.
              <br />
              <span className="serif-i">The owners.</span>
            </h2>
            <p>
              Every Pillow Talk is with one of the two people who built PRICK: <strong>Dr Kylee Montgomerie</strong> or <strong>Norwyn K</strong>. Years of corporate
              wellness across South Africa, and a lot of people asking the same questions you are.
            </p>
            <p>We read your Prick Score before we call, so you don&apos;t have to explain it all again. And if a protocol isn&apos;t right for you, we&apos;ll tell you.</p>
          </div>
        </div>
      </section>

      <section id="included" className="pkg-stack section">
        <div className="container narrow">
          <div data-reveal>
            <p className="eyebrow">Free, or R{TIP_PRICE_RAND}</p>
            <h2 className="display pkg-h2">
              Same doctor.
              <br />
              <span className="serif-i">Very different first date.</span>
            </h2>
          </div>
          <div className="pkg-table jtt-table" data-reveal style={delay(120)}>
            <div className="pkg-table__head">
              <span>What you get</span>
              <span>Free screening</span>
              <span>Just the Tip</span>
            </div>
            {COMPARE.map((c) => (
              <div key={c.what} className="pkg-table__row">
                <strong>{c.what}</strong>
                <span aria-label={c.free ? 'Yes' : 'No'}>{c.free ? '✓' : '·'}</span>
                <span aria-label={c.tip ? 'Yes' : 'No'}>{c.tip ? '✓' : '·'}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <EditorialStatement top="Most pricks leave you to it." bottom="This one calls you first.">
        <p>Your score, your call, your plan, your proof.</p>
        <p className="small muted">{SOURCE_LINE}</p>
      </EditorialStatement>

      <section className="pkg-faq section">
        <div className="container narrow">
          <h2 className="display pkg-h2" data-reveal>
            Fair questions.
          </h2>
          <div data-reveal style={delay(100)}>
            {FAQ.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="final-cta section">
        <div className="container">
          <h2 className="display" data-reveal>
            Just
            <br />
            the <span className="pop">tip</span>.
          </h2>
          <div data-reveal>
            <StartButton light />
          </div>
          <div className="final-cta__pens" data-reveal>
            {FINALE.map((b, i) => (
              <PenStage key={b.slug} colours={b.colours} label={b.penLabel} botanical={b.botanical} angle={i % 2 ? -84 : -96} fit={0.95} />
            ))}
          </div>
          <p className="small pkg-small">Every treatment is a clinician&apos;s decision and not everyone will be suitable. How people respond varies.</p>
        </div>
      </section>
    </BrandPage>
  );
}
