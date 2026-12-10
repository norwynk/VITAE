'use client';
import Link from 'next/link';
import { type CSSProperties, useEffect } from 'react';
import { HOUSE_PENS } from '@/brand/housePens';
import { SOURCE_LINE } from '@/brand/source';
import { EditorialStatement } from './brand/Sections';
import { PenStage } from './brand/Pen';
import { RoyalSummonsForm } from './brand/RoyalSummonsForm';
import { ScrollFilm } from './brand/ScrollFilm';
import { BrandPage } from './site/BrandPage';

/**
 * The Royal Prick Experience, the hands-on package: a nurse for the first dose, a doctor one-on-one,
 * and optional bloods before and after as receipts. Nobody needs it, or a blood test, to start a protocol.
 * Kept out of search results. No booking or payment yet: the form at the end asks us to phone them.
 */
const delay = (ms: number) => ({ '--delay': `${ms}ms` }) as CSSProperties;

const TO_DO = [
  'Work out which peptide you even need',
  'Find a doctor who’ll actually talk to you',
  'Learn to inject from a stranger online',
  'Stare at the needle for twenty minutes',
  'Wonder if you did it right',
  'Work out what to do with used needles',
  'Wonder who to call when something feels off',
  'Guess whether it’s working',
  'Take a morning off for bloods',
  'Sit in a lab queue',
  'Google your results at 11pm',
  'Do it all again in three months',
];

const STEPS = [
  { title: 'Tell us about you.', body: 'A private health screening on your phone, read by a clinician. A few minutes, and nobody sends a nurse for nothing.', job: 'Answer honestly' },
  { title: 'Your doctor calls.', body: 'A proper one-on-one online consultation, not just a form and a tick. Your goals, your history, and what they would do, in plain English.', job: 'Pick up' },
  { title: 'Yes or no. Honestly.', body: 'If a protocol is right for you, your doctor writes your script. If it isn’t, they tell you why. No yes, no prick.', job: 'Nothing' },
  { title: 'Your “before” receipt.', body: 'Optional. A nurse comes to your home or office for a baseline blood panel your doctor chooses. You don’t need it. You might want it.', job: 'Open the door, or skip it' },
  { title: 'Your protocol, at your door.', body: 'Sent cold, all the way, with the Prick Kit. Everything you need, nothing to work out.', job: 'Sign for it' },
  { title: 'The first prick, together.', body: 'A nurse comes back to you, or joins you on a live video call, and talks you through your first dose start to finish. You do it. They’re right there.', job: 'Roll up your sleeve' },
  { title: 'Your “after” receipt.', body: 'Check-ins, a clinician to message, and if you did a “before”, follow-up bloods back at your door, side by side with your first, explained by your doctor.', job: 'Look at the numbers' },
];

const STACK = [
  { what: 'A nurse at your door for your first dose', instead: 'A video online and a shaky hand' },
  { what: 'One-on-one online consultation with your doctor', instead: 'A form, a tick and good luck' },
  { what: 'Your script, if a protocol is right for you', instead: 'Hunting for someone to write one' },
  { what: 'Your protocol, delivered in a full cold chain', instead: 'Phoning around for stock' },
  { what: 'The Prick Kit: travel case, needles, swabs and a sharps bin', instead: 'Working out what to do with used needles' },
  { what: 'One named person who runs it all for you', instead: 'A ticket number' },
  { what: 'Reminders, check-ins and a clinician to message', instead: 'Wondering who to call' },
  { what: 'Optional: “before” bloods, taken at your door', instead: 'A morning off and a lab queue' },
  { what: 'Optional: “after” bloods, side by side, explained by your doctor', instead: 'Guessing whether it’s working' },
];

const BONUSES = [
  { name: 'The First Prick', body: 'Nervous about needles? Most people are. A nurse at your door, or on a live video call, talks you through your first dose, start to finish.', colour: 'var(--pink)' },
  { name: 'The Receipts', body: 'Your bloods before you start and a few months in, side by side, explained by your doctor. You don’t need them. You might want them.', colour: 'var(--sky)' },
  { name: 'The Prick Kit', body: 'A travel case, needles, swabs and a sharps bin, so you never have to work out what to do with used needles. We take them away for you.', colour: 'var(--orange)' },
  { name: 'Your Person', body: 'One named human who handles your bookings and deliveries. Not a ticket number. Your health details stay with your clinician.', colour: 'var(--lime)' },
];

const FOR_YOU = ['You’re curious about peptides and want someone to show you how', 'You’re a little (or a lot) scared of the needle', 'You’d rather talk to a doctor than fill in a form', 'You want proof it’s working, not a feeling', 'You’re busy and want one team handling all of it'];
const NOT_FOR_YOU = ['You want the cheapest peptides in the country', 'You want a prescription whatever the doctor says', 'You’re happy doing it all yourself'];

const FAQ = [
  { q: 'Do I need this to start a protocol?', a: 'No. Most people do the online screening and start without it. This is for people who want someone with them, and proof on paper.' },
  { q: 'Do I need bloods?', a: 'Not for most peptide protocols, which is why they’re optional here. They’re your receipts: a before and an after, so you can see what changed. Some protocols do need bloods first, and your clinician will tell you if yours does.' },
  { q: 'What happens at the first-dose visit?', a: 'Once your protocol arrives, a nurse comes to you and talks you through your first dose. You do it, they’re right there, and you can ask anything. Prefer a screen? Do it on a live video call instead.' },
  { q: 'Where do you come to?', a: 'Tell us where you are and we’ll let you know when a nurse can get to you.' },
  { q: 'What happens if the doctor says no?', a: 'You get a straight explanation of why, plus what your doctor would look at instead. No yes, no prick.' },
  { q: 'I had bloods done recently. Can they be my “before”?', a: 'Maybe. Tell us in your screening and your doctor will let you know if they’re recent and complete enough.' },
  { q: 'Who sees my results?', a: 'Your clinician and the people who need them to do your test. Not delivery, not support, not your employer.' },
];

const FINALE = HOUSE_PENS.slice(0, 5);

/** The crowned pen from the film, standing on the royal carpet. */
function RoyalPrick() {
  return (
    <svg className="pkg-royal" viewBox="0 0 180 560" aria-hidden="true">
      <g stroke="#111" strokeWidth="6" strokeLinejoin="round">
        <path d="M34 72 L28 18 L62 44 L90 8 L118 44 L152 18 L146 72 Z" fill="#ffc62b" />
        <circle cx="90" cy="54" r="7" fill="var(--pink)" strokeWidth="4" />
        <rect x="30" y="72" width="120" height="50" rx="6" fill="#111" />
        <rect x="36" y="122" width="108" height="298" fill="#fff6ec" />
        <rect x="36" y="232" width="108" height="46" fill="var(--pink)" />
        <rect x="36" y="247" width="108" height="16" fill="#b9b9b9" strokeWidth="0" />
        <rect x="50" y="420" width="80" height="30" rx="4" fill="#111" />
      </g>
      <path d="M64 450 V540 M116 450 V540" stroke="#111" strokeWidth="13" />
      <path d="M50 553 H82 M98 553 H130" stroke="#111" strokeWidth="14" strokeLinecap="round" />
      <text transform="translate(90 349) rotate(-90)" fill="#111" textAnchor="middle" dominantBaseline="central" style={{ font: '400 62px var(--font-display)' }}>
        PRICK
      </text>
      <text transform="translate(90 177) rotate(-90)" fill="#111" textAnchor="middle" dominantBaseline="central" style={{ font: '700 10px var(--font-sans)', letterSpacing: '0.04em' }}>
        WE COME TO YOU
      </text>
    </svg>
  );
}

/** The 21-second film. It plays by itself when scrolled to. */
function Film() {
  // The homepage links straight here, so land on the film and let it start.
  useEffect(() => {
    if (window.location.hash === '#film') document.getElementById('film')?.scrollIntoView({ behavior: 'instant', block: 'start' });
  }, []);
  return (
    <section id="film" className="pkg-film section" aria-labelledby="film-title">
      <div className="container">
        <h2 id="film-title" className="display pkg-h2" data-reveal>
          Twenty seconds. <span className="serif-i">Feet up.</span>
        </h2>
        <div className="pkg-film__frame" data-reveal style={delay(120)}>
          <ScrollFilm
            className="pkg-film__video"
            src="/video/royal-prick-hands-on.mp4"
            poster="/video/royal-prick-hands-on.jpg"
            width={1920}
            height={1080}
            length="0:21"
            label="The Royal Prick Experience: a 21-second film, with every line written on screen"
          />
        </div>
      </div>
    </section>
  );
}

export function RoyalPrickPage() {
  return (
    <BrandPage doors={false}>
      <section className="pkg-hero">
        <div className="container pkg-hero__grid">
          <div>
            <p className="eyebrow">The Royal Prick Experience</p>
            <h1 className="display pkg-hero__title">
              Hands on.
              <br />
              Receipts in.
              <span className="serif-i">We&apos;ll do the rest.</span>
            </h1>
            <p className="pkg-hero__lead">
              A nurse comes to you and talks you through your first dose, start to finish. Your doctor talks to you one-on-one,
              not just through a form. And if you want proof it&apos;s working, we take your bloods before and after so you can
              see what changed. You don&apos;t go anywhere.
            </p>
            <div className="pkg-actions">
              <a href="#summon" className="btn">Get the royal treatment</a>
              <a href="#included" className="link-arrow">See what&apos;s in it</a>
            </div>
            <p className="pkg-hero__note">
              You don&apos;t need bloods to start a peptide protocol. You might want receipts. This whole package is optional, and most people start online without it. Some protocols do need bloods first, and your clinician will tell you if yours does.{' '}
              <Link href="/start">Just want to get started?</Link>
            </p>
          </div>
          <RoyalPrick />
        </div>
      </section>

      <Film />

      <section className="pkg-list section">
        <div className="container pkg-list__grid">
          <div data-reveal>
            <p className="eyebrow">Doing it alone</p>
            <h2 className="display pkg-h2">
              Your first prick
              <br />
              shouldn&apos;t be a
              <br />
              solo mission.
            </h2>
            <p className="serif-i pkg-list__note">So we took the whole list off yours.</p>
          </div>
          <ol className="pkg-todo" data-reveal style={delay(150)}>
            {TO_DO.map((t) => (
              <li key={t}><span>{t}</span></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="pkg-journey section">
        <div className="container">
          <div className="pkg-journey__head" data-reveal>
            <p className="eyebrow">Door to door</p>
            <h2 className="display pkg-h2">
              Seven steps.
              <br />
              <span className="serif-i">Your job is mostly the door.</span>
            </h2>
          </div>
          <ol className="pkg-steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className="pkg-step" data-reveal style={{ ...delay((i % 3) * 90), '--step-colour': HOUSE_PENS[i % HOUSE_PENS.length].colours.main } as CSSProperties}>
                <div className="pkg-step__num">0{i + 1}</div>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
                <p className="pkg-step__job"><span>Your job</span> {s.job}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="included" className="pkg-stack section">
        <div className="container narrow">
          <div data-reveal>
            <p className="eyebrow">What you get</p>
            <h2 className="display pkg-h2">Everything. <span className="serif-i">That&apos;s the point.</span></h2>
          </div>
          <div className="pkg-table" data-reveal style={delay(120)}>
            <div className="pkg-table__head"><span>The Royal Prick Experience</span><span>Instead of</span></div>
            {STACK.map((s) => (
              <div key={s.what} className="pkg-table__row">
                <strong>{s.what}</strong>
                <span>{s.instead}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div data-reveal>
            <p className="eyebrow">The good bits</p>
            <h2 className="display pkg-h2">Because the small<br />stuff is the stuff.</h2>
          </div>
          <div className="pkg-bonuses">
            {BONUSES.map((b, i) => (
              <article key={b.name} className="pkg-bonus" data-reveal style={{ ...delay(i * 90), '--bonus': b.colour } as CSSProperties}>
                <h3 className="display">{b.name}</h3>
                <p>{b.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <EditorialStatement top="Most pricks leave you to it." bottom="This one holds your hand, and shows you the receipts.">
        <p>Hands on, all the way. Receipts, if you want them.</p>
        <p className="small muted">{SOURCE_LINE}</p>
      </EditorialStatement>

      <section className="section">
        <div className="container pkg-fit">
          <div data-reveal>
            <h2 className="display pkg-h2">It&apos;s for you if</h2>
            <ul className="checklist">{FOR_YOU.map((t) => <li key={t}>{t}</li>)}</ul>
          </div>
          <div data-reveal style={delay(120)}>
            <h2 className="display pkg-h2">It&apos;s not if</h2>
            <ul className="checklist pkg-fit__no">{NOT_FOR_YOU.map((t) => <li key={t}>{t}</li>)}</ul>
            <p>Happy doing it yourself? Good, most people are. <Link href="/start">Find your prick</Link> and do your assessment online, no package and no bloods needed.</p>
            <p>Already on a prescribed protocol? <Link href="/start?route=repeat">Repeating your script</Link> is quicker.</p>
          </div>
        </div>
      </section>

      <section className="pkg-faq section">
        <div className="container narrow">
          <h2 className="display pkg-h2" data-reveal>Fair questions.</h2>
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
            Your only job
            <br />
            is the <span className="pop">door</span>.
          </h2>
          <div data-reveal>
            <RoyalSummonsForm />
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
