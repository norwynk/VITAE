'use client';
import Link from 'next/link';
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { TIP_GOALS, type TipGoal, type TipScore, localDate } from '@/domain/model';
import {
  PILLOW_TALK_MINUTES,
  TIP_GOAL_SPECS,
  TIP_PRICE_RAND,
  baselineScore,
  freeSlots,
  journeyOf,
  latestProof,
  proofDueOn,
  slotDay,
  slotTime,
  tipStage,
} from '@/domain/tip';
import { OWNERS, PILLOW_TALK_HOW, TIP_PAYMENT_NOTE } from '@/brand/owners';
import { sendTipPhoto } from '@/services/tipPhotos';
import { Notice } from '../ui';
import { useWorkspace } from '../workspace-context';
import { FrameGuide, OwnerAvatar, ProofCompare, ScoreSummary, useTipPhotos } from './TipShared';
import { TIP_INTENT_KEY } from './intent';

export { tipIntent } from './intent';

const sa = (iso: string) => new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', timeZone: 'Africa/Johannesburg' });

/** The member's whole Just the Tip, one screen at a time. */
export function TipJourney() {
  const { workspace } = useWorkspace();
  const { store, actor } = workspace;
  const journey = journeyOf(store, actor.uid);
  const [proofOpen, setProofOpen] = useState(false);
  const [justScored, setJustScored] = useState(false);
  // Keeps the capture (and its "building" moment) on screen until it hands over, even once the score has landed.
  const [capturing, setCapturing] = useState(false);

  if (!journey) return <TipStart />;
  const baseline = baselineScore(store, actor.uid);
  if (!baseline || capturing)
    return (
      <TipCapture
        kind="BASELINE"
        onSubmit={() => setCapturing(true)}
        onDone={(ok) => {
          setCapturing(false);
          setJustScored(ok);
        }}
      />
    );
  if (proofOpen) return <TipCapture kind="PROOF" onDone={(ok) => setProofOpen(!ok)} onCancel={() => setProofOpen(false)} />;

  const stage = tipStage(store, journey);
  return (
    <div className="tip stack">
      <TipProgress stage={stage} />
      {!journey.planSentAt && <ScoreCard score={baseline} fresh={justScored} />}
      {!journey.slotId ? <TipBooking /> : !journey.planSentAt ? <TipBooked /> : null}
      {journey.planSentAt && <PlanCard />}
      {journey.planSentAt && <ProofCard onStart={() => setProofOpen(true)} />}
      {journey.planSentAt && <ScoreCard score={baseline} fresh={false} title="Where you started" />}
    </div>
  );
}

const STEPS = ['Prick Score', 'Pillow Talk', 'Prick Plan', 'Proof in the Prick'];

function TipProgress({ stage }: { stage: ReturnType<typeof tipStage> }) {
  const at = { STARTED: 0, SCORED: 1, BOOKED: 1, TALKED: 2, PLANNED: 3, ON_A_PEN: 3, PROVEN: 4 }[stage];
  return (
    <ol className="tip-steps" aria-label="Your Just the Tip">
      {STEPS.map((s, i) => (
        <li key={s} className={i < at ? 'is-done' : i === at ? 'is-now' : ''} aria-current={i === at ? 'step' : undefined}>
          <span>{i < at ? '✓' : i + 1}</span>
          {s}
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// 1. Start: what they want, and how to reach them
// ---------------------------------------------------------------------------

function TipStart() {
  const { workspace, run, busy } = useWorkspace();
  const me = workspace.store.members[workspace.actor.uid];
  const [goal, setGoal] = useState<TipGoal | null>(null);
  const spec = goal ? TIP_GOAL_SPECS[goal] : null;
  return (
    <div className="tip stack">
      <header className="tip-hero">
        <p className="eyebrow">Just the Tip · R{TIP_PRICE_RAND}</p>
        <h1 className="display">What do you want to change?</h1>
        <p>Pick one. Everything after this, from the photos we ask for to the questions and your plan, is built around it.</p>
      </header>
      <div className="tip-goals" role="radiogroup" aria-label="Your goal">
        {TIP_GOALS.map((g) => {
          const s = TIP_GOAL_SPECS[g];
          return (
            <button key={g} type="button" role="radio" aria-checked={goal === g} className={`tip-goal${goal === g ? ' is-on' : ''}`} style={{ '--goal': s.colour } as CSSProperties} onClick={() => setGoal(g)}>
              <strong>{s.label}</strong>
              <span>{s.line}</span>
            </button>
          );
        })}
      </div>
      {spec && (
        <form
          className="tip-card stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            if (f.get('privacy') !== 'on' || f.get('terms') !== 'on' || f.get('health') !== 'on') return;
            await run(
              {
                type: 'tipStart',
                goal: spec.id,
                firstName: String(f.get('firstName') ?? ''),
                lastName: String(f.get('lastName') ?? ''),
                phone: String(f.get('phone') ?? ''),
                consents: { privacy: true, terms: true, healthData: true },
              },
              'You’re in. Let’s build your Prick Score.',
            );
          }}
        >
          <h2 className="display tip-h2">Here&apos;s what you&apos;ll send for {spec.label.toLowerCase()}</h2>
          <WhatToSend goal={spec.id} />
          <div className="tip-fields">
            <label>
              First name
              <input name="firstName" required maxLength={60} defaultValue={me?.firstName ?? ''} autoComplete="given-name" />
            </label>
            <label>
              Surname
              <input name="lastName" maxLength={60} defaultValue={me?.lastName ?? ''} autoComplete="family-name" />
            </label>
            <label>
              Mobile, for your Pillow Talk
              <input name="phone" required type="tel" inputMode="tel" maxLength={24} defaultValue={me?.phone ?? ''} autoComplete="tel" placeholder="082 123 4567" />
            </label>
          </div>
          <fieldset className="tip-consent">
            <legend className="sr-only">Your consent</legend>
            <label>
              <input type="checkbox" name="privacy" required /> I&apos;ve read the <Link href="/privacy" target="_blank">privacy policy</Link>.
            </label>
            <label>
              <input type="checkbox" name="terms" required /> I agree to the <Link href="/terms" target="_blank">terms</Link>.
            </label>
            <label>
              <input type="checkbox" name="health" required /> PRICK may keep my health details and photos, seen only by me and PRICK&apos;s two owners.
            </label>
          </fieldset>
          <p className="small muted">{TIP_PAYMENT_NOTE}</p>
          <button type="submit" disabled={busy}>
            Start my Prick Score
          </button>
        </form>
      )}
    </div>
  );
}

/** Exactly what this goal asks for, before they start. */
function WhatToSend({ goal }: { goal: TipGoal }) {
  const spec = TIP_GOAL_SPECS[goal];
  return (
    <div className="tip-send">
      <div>
        <h3>Photos</h3>
        {spec.photos.length ? (
          <ul className="tip-send__shots">
            {spec.photos.map((p) => (
              <li key={p.id}>
                <span className="tip-send__frame">
                  <FrameGuide frame={p.frame} />
                </span>
                {p.label}
                {p.optional && <em> optional</em>}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="small">{spec.photoIntro}</p>
      </div>
      {spec.measures.length > 0 && (
        <div>
          <h3>Measurements</h3>
          <ul className="plain small">
            {spec.measures.map((m) => (
              <li key={m.id}>
                {m.label} ({m.unit}){m.optional ? ', optional' : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3>Check-in</h3>
        <p className="small">{spec.ratings.length} quick ratings, 0 to 10: {spec.ratings.map((r) => r.label.toLowerCase()).join(', ')}.</p>
      </div>
      <div>
        <h3>You get</h3>
        <p className="small">Your Prick Score, 30 minutes with one of PRICK&apos;s two owners, your written Prick Plan, and Proof in the Prick a month after you start.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. The Prick Score (and, later, Proof in the Prick): photos, measurements, check-in
// ---------------------------------------------------------------------------

type Shot = { id: string; preview: string };

function TipCapture({ kind, onSubmit, onDone, onCancel }: { kind: TipScore['kind']; onSubmit?: () => void; onDone: (ok: boolean) => void; onCancel?: () => void }) {
  const { workspace, run, busy } = useWorkspace();
  const journey = journeyOf(workspace.store, workspace.actor.uid)!;
  const spec = TIP_GOAL_SPECS[journey.goal];
  const steps = ['brief', ...(spec.photos.length ? ['photos'] : []), ...(spec.measures.length ? ['measures'] : []), 'checkin'] as const;
  const [step, setStep] = useState(0);
  const [shots, setShots] = useState<Record<string, Shot>>({});
  const [measures, setMeasures] = useState<Record<string, string>>({});
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [building, setBuilding] = useState(false);
  const proof = kind === 'PROOF';
  const at = steps[step];

  const photosReady = spec.photos.every((p) => p.optional || shots[p.id]);
  const measuresReady = spec.measures.every((m) => m.optional || measures[m.id]);
  const ratingsReady = spec.ratings.every((r) => ratings[r.id] !== undefined);

  const submit = async () => {
    onSubmit?.();
    setBuilding(true);
    const started = Date.now();
    const ok = await run(
      {
        type: 'tipScore',
        kind,
        ratings,
        measures: Object.fromEntries(Object.entries(measures).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])),
        photos: Object.entries(shots).map(([angle, s]) => ({ angle, documentId: s.id })),
      },
      proof ? 'Proof in the Prick is in.' : 'Your Prick Score is in.',
    );
    // Long enough to read what's happening; never longer than it takes.
    await new Promise((r) => setTimeout(r, Math.max(0, 2600 - (Date.now() - started))));
    setBuilding(false);
    if (ok) {
      try {
        window.localStorage.removeItem(TIP_INTENT_KEY);
      } catch {}
    }
    onDone(ok);
  };

  if (building) return <Building shots={Object.values(shots).map((s) => s.preview)} proof={proof} colour={spec.colour} />;

  return (
    <div className="tip tip-capture stack" style={{ '--goal': spec.colour } as CSSProperties}>
      <div className="tip-capture__bar">
        <p className="eyebrow">
          {proof ? 'Proof in the Prick' : 'Your Prick Score'} · {spec.label}
        </p>
        <ol className="tip-dots" aria-label={`Step ${step + 1} of ${steps.length}`}>
          {steps.map((s, i) => (
            <li key={s} className={i <= step ? 'is-on' : ''} />
          ))}
        </ol>
      </div>

      {at === 'brief' && (
        <section className="tip-card stack">
          <h1 className="display tip-h1">{proof ? 'Same again. Then we compare.' : 'Here’s exactly what to send.'}</h1>
          <p>
            {proof
              ? 'Same photos, same spot, same light, same time of day as last time. Then the same check-in. You’ll see before and now, side by side.'
              : 'About five minutes. Everything is private: only you and PRICK’s two owners ever see it.'}
          </p>
          <WhatToSend goal={journey.goal} />
          {spec.photoRules.length > 0 && (
            <div className="tip-rules">
              <h3>For photos that compare properly</h3>
              <ul className="checklist">
                {spec.photoRules.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="tip-nav">
            {onCancel && (
              <button type="button" className="secondary" onClick={onCancel}>
                Not now
              </button>
            )}
            <button type="button" onClick={() => setStep(1)}>
              Let&apos;s go
            </button>
          </div>
        </section>
      )}

      {at === 'photos' && (
        <section className="tip-card stack">
          <h1 className="display tip-h1">Your photos</h1>
          <p className="small">Line yourself up with the outline. Tap a frame to take the photo or pick one you&apos;ve just taken.</p>
          <div className="tip-shots">
            {spec.photos.map((p) => (
              <PhotoSlot key={p.id} angle={p.id} label={p.label} how={p.how} frame={p.frame} optional={p.optional} shot={shots[p.id]} onShot={(s) => setShots((x) => ({ ...x, [p.id]: s }))} />
            ))}
          </div>
          <div className="tip-nav">
            <button type="button" className="secondary" onClick={() => setStep(step - 1)}>
              Back
            </button>
            <button type="button" disabled={!photosReady} onClick={() => setStep(step + 1)}>
              Next
            </button>
          </div>
        </section>
      )}

      {at === 'measures' && (
        <section className="tip-card stack">
          <h1 className="display tip-h1">Your numbers</h1>
          <div className="tip-fields">
            {spec.measures.map((m) => (
              <label key={m.id}>
                {m.label} ({m.unit}){m.optional ? ', optional' : ''}
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min={m.min}
                  max={m.max}
                  value={measures[m.id] ?? ''}
                  onChange={(e) => setMeasures((x) => ({ ...x, [m.id]: e.target.value }))}
                />
                <span className="small muted">{m.how}</span>
              </label>
            ))}
          </div>
          <div className="tip-nav">
            <button type="button" className="secondary" onClick={() => setStep(step - 1)}>
              Back
            </button>
            <button type="button" disabled={!measuresReady} onClick={() => setStep(step + 1)}>
              Next
            </button>
          </div>
        </section>
      )}

      {at === 'checkin' && (
        <section className="tip-card stack">
          <h1 className="display tip-h1">How&apos;s it going, honestly?</h1>
          <p className="small">0 is the worst it gets, 10 is the best. Go with your gut: there are no wrong answers, only a starting line.</p>
          {spec.ratings.map((r) => (
            <fieldset key={r.id} className="tip-rate">
              <legend>{r.label}</legend>
              <div className="tip-rate__scale" role="radiogroup" aria-label={r.label}>
                {Array.from({ length: 11 }, (_, n) => (
                  <button key={n} type="button" role="radio" aria-checked={ratings[r.id] === n} className={ratings[r.id] === n ? 'is-on' : ''} onClick={() => setRatings((x) => ({ ...x, [r.id]: n }))}>
                    {n}
                  </button>
                ))}
              </div>
              <div className="tip-rate__ends small">
                <span>{r.low}</span>
                <span>{r.high}</span>
              </div>
            </fieldset>
          ))}
          <div className="tip-nav">
            <button type="button" className="secondary" onClick={() => setStep(step - 1)}>
              Back
            </button>
            <button type="button" disabled={!ratingsReady || busy} onClick={() => void submit()}>
              {proof ? 'Show me the proof' : 'Build my Prick Score'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

/** One photo: the outline, then their photo in it, cleaned and saved the moment they pick it. */
function PhotoSlot({
  angle,
  label,
  how,
  frame,
  optional,
  shot,
  onShot,
}: {
  angle: string;
  label: string;
  how: string;
  frame: Parameters<typeof FrameGuide>[0]['frame'];
  optional?: boolean;
  shot?: Shot;
  onShot: (s: Shot) => void;
}) {
  const { workspace } = useWorkspace();
  const [state, setState] = useState<'idle' | 'sending' | 'error'>('idle');
  const [error, setError] = useState('');
  return (
    <div className={`tip-shot${shot ? ' has-photo' : ''}`}>
      <label className="tip-shot__frame">
        {shot ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shot.preview} alt={`Your ${label.toLowerCase()} photo`} />
        ) : (
          <span className="tip-shot__empty">
            <FrameGuide frame={frame} />
            <span className="tip-shot__cta">Tap to add</span>
          </span>
        )}
        {state === 'sending' && (
          <span className="tip-shot__busy" role="status">
            Saving privately…
          </span>
        )}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={state === 'sending'}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setState('sending');
            try {
              onShot(await sendTipPhoto(file, angle, workspace.actor.uid));
              setState('idle');
            } catch (err) {
              setError((err as Error).message || 'That photo didn’t save. Try again.');
              setState('error');
            }
          }}
        />
      </label>
      <p className="tip-shot__label">
        <strong>{label}</strong>
        {optional && <em> optional</em>}
        {shot && <span className="tip-shot__ok"> ✓ saved</span>}
      </p>
      <p className="small muted">{how}</p>
      {shot && <p className="small muted">Tap the photo to retake it.</p>}
      {state === 'error' && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

/** While the score is worked out: what's actually happening, over their own photos. */
function Building({ shots, proof, colour }: { shots: string[]; proof: boolean; colour: string }) {
  const lines = proof ? ['Saving your new photos privately', 'Lining them up with your first set', 'Comparing your check-ins', 'Building your proof'] : ['Saving your photos privately', 'Adding up your check-in', 'Building your Prick Score', 'Handing it to your owner'];
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setI((n) => Math.min(n + 1, lines.length - 1)), 650);
    return () => window.clearInterval(t);
  }, [lines.length]);
  return (
    <div className="tip-building" style={{ '--goal': colour } as CSSProperties} role="status" aria-live="polite">
      <div className="tip-building__shots">
        {shots.length ? (
          shots.slice(0, 4).map((s, n) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={n} src={s} alt="" />
          ))
        ) : (
          <span className="tip-building__orb" aria-hidden="true" />
        )}
        <span className="tip-building__scan" aria-hidden="true" />
      </div>
      <ul>
        {lines.map((l, n) => (
          <li key={l} className={n < i ? 'is-done' : n === i ? 'is-now' : ''}>
            {l}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ScoreCard({ score, fresh, title }: { score: TipScore; fresh: boolean; title?: string }) {
  const { photos, error } = useTipPhotos(score.photos.map((p) => p.documentId));
  return (
    <section className="tip-card stack">
      <h2 className="display tip-h2">{title ?? (fresh ? 'Here’s your Prick Score.' : 'Your Prick Score')}</h2>
      <ScoreSummary score={score} animate={fresh} photos={photos} />
      {error && <Notice tone="warn">Your photos are saved but couldn&apos;t be shown right now.</Notice>}
      {!title && <p className="small muted">Your owner reads this before your call, so you don&apos;t have to explain it all again.</p>}
    </section>
  );
}

// ---------------------------------------------------------------------------
// 3. Pillow Talk: pick a time with one of the two owners
// ---------------------------------------------------------------------------

function TipBooking({ moving, onDone }: { moving?: boolean; onDone?: () => void }) {
  const { workspace, run, busy } = useWorkspace();
  const slots = useMemo(() => freeSlots(workspace.store, new Date()), [workspace.store]);
  const [chosen, setChosen] = useState<string | null>(null);
  const days = useMemo(() => {
    const map = new Map<string, typeof slots>();
    for (const s of slots) {
      const d = localDate(new Date(s.startsAt));
      map.set(d, [...(map.get(d) ?? []), s]);
    }
    return [...map.entries()].slice(0, 14);
  }, [slots]);
  const [day, setDay] = useState<string | null>(null);
  const shownDay = day ?? days[0]?.[0] ?? null;
  const pick = slots.find((s) => s.id === chosen);
  return (
    <section className="tip-card stack">
      <h2 className="display tip-h2">{moving ? 'Pick a new time' : 'Book your Pillow Talk'}</h2>
      <p>
        {PILLOW_TALK_MINUTES} minutes with one of PRICK&apos;s two owners: {PILLOW_TALK_HOW}. We go through your score, talk honestly about what a pen can do for you,
        and show you exactly how to use one.
      </p>
      <div className="tip-owners">
        {OWNERS.map((o) => (
          <div key={o.key} className="tip-owner">
            <OwnerAvatar owner={o} size={64} />
            <div>
              <strong>{o.name}</strong>
              <span className="small muted">{o.role}</span>
            </div>
          </div>
        ))}
      </div>
      {!days.length ? (
        <Notice>No times are open right now. We&apos;re adding more: check back tomorrow, or message us in your account and we&apos;ll find one.</Notice>
      ) : (
        <>
          <div className="tip-days" role="tablist" aria-label="Day">
            {days.map(([d, list]) => (
              <button key={d} type="button" role="tab" aria-selected={d === shownDay} className={d === shownDay ? 'is-on' : ''} onClick={() => setDay(d)}>
                <strong>{slotDay(list[0].startsAt).split(' ')[0].slice(0, 3)}</strong>
                <span>{slotDay(list[0].startsAt).split(' ').slice(1).join(' ')}</span>
              </button>
            ))}
          </div>
          <div className="tip-times">
            {(days.find(([d]) => d === shownDay)?.[1] ?? []).map((s) => (
              <button key={s.id} type="button" aria-pressed={chosen === s.id} className={chosen === s.id ? 'is-on' : ''} onClick={() => setChosen(s.id)}>
                <OwnerAvatar name={s.ownerName} size={28} />
                <span>
                  <strong>{slotTime(s.startsAt)}</strong> {s.ownerName}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {pick && (
        <div className="tip-confirm">
          <OwnerAvatar name={pick.ownerName} size={56} />
          <p>
            <strong>
              {slotDay(pick.startsAt)} at {slotTime(pick.startsAt)}
            </strong>
            <br />
            with {pick.ownerName}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (await run({ type: 'tipBook', slotId: pick.id }, `Booked: ${slotDay(pick.startsAt)} at ${slotTime(pick.startsAt)} with ${pick.ownerName}.`)) onDone?.();
            }}
          >
            {moving ? 'Move it to this time' : 'Book it'}
          </button>
        </div>
      )}
      {moving && (
        <button type="button" className="secondary" onClick={onDone}>
          Keep my time
        </button>
      )}
    </section>
  );
}

function TipBooked() {
  const { workspace } = useWorkspace();
  const journey = journeyOf(workspace.store, workspace.actor.uid)!;
  const me = workspace.store.members[workspace.actor.uid];
  const [moving, setMoving] = useState(false);
  if (moving) return <TipBooking moving onDone={() => setMoving(false)} />;
  return (
    <section className="tip-card tip-booked stack">
      <div className="tip-confirm">
        <OwnerAvatar name={journey.ownerName} size={72} />
        <div>
          <p className="eyebrow">Pillow Talk</p>
          <h2 className="display tip-h2">
            {journey.callAt ? `${slotDay(journey.callAt)}, ${slotTime(journey.callAt)}` : 'Booked'}
          </h2>
          <p>
            {journey.ownerName} will call you on {me?.phone ?? 'your mobile'}: {PILLOW_TALK_HOW}.
          </p>
        </div>
      </div>
      {journey.callDoneAt ? (
        <Notice tone="ok">Thanks for the chat. {journey.ownerName} is writing up your Prick Plan, and it will appear right here.</Notice>
      ) : (
        <>
          <ul className="checklist">
            <li>Somewhere private for half an hour, with your phone charged.</li>
            <li>Your questions. All of them. There are no silly ones.</li>
            <li>No pen needed: they&apos;ll show you theirs.</li>
          </ul>
          {!journey.paidAt && <p className="small muted">{TIP_PAYMENT_NOTE}</p>}
          <button type="button" className="secondary small" onClick={() => setMoving(true)}>
            Change the time
          </button>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// 4. The Prick Plan, and 5. Proof in the Prick
// ---------------------------------------------------------------------------

function PlanCard() {
  const { workspace } = useWorkspace();
  const { store, actor } = workspace;
  const plan = Object.values(store.prickPlans).find((p) => p.memberId === actor.uid);
  const onboarded = Boolean(store.members[actor.uid]?.onboardedAt);
  if (!plan) return null;
  const pens = plan.treatmentIds.map((id) => store.treatments[id]).filter(Boolean);
  const sections: [string, string][] = [
    ['Why this, for you', plan.why],
    ['How it runs', plan.course],
    ['What to expect', plan.expect],
    ['Side effects, and what to do', plan.sideEffects],
    ['The habits that make it work', plan.habits],
  ];
  return (
    <section className="tip-card tip-plan stack">
      <div className="tip-plan__head">
        <OwnerAvatar name={plan.ownerName} size={64} />
        <div>
          <p className="eyebrow">Your Prick Plan</p>
          <h2 className="display tip-h2">From {plan.ownerName}, {sa(plan.sentAt)}</h2>
        </div>
      </div>
      {pens.length > 0 && (
        <div className="tip-plan__pens">
          {pens.map((t) => (
            <Link key={t.id} href={`/pens/${t.slug}`} className="tip-plan__pen">
              <strong>{t.name}</strong>
              <span className="small">{t.summary}</span>
            </Link>
          ))}
        </div>
      )}
      {sections
        .filter(([, body]) => body.trim())
        .map(([h, body]) => (
          <div key={h}>
            <h3>{h}</h3>
            <p className="tip-plan__body">{body}</p>
          </div>
        ))}
      {plan.nextStep.trim() && (
        <div className="tip-plan__next">
          <h3>Your next step</h3>
          <p className="tip-plan__body">{plan.nextStep}</p>
          {!onboarded && (
            <Link className="btn" href={pens[0] ? `/start?pen=${pens[0].slug}` : '/start'}>
              Do my health screening
            </Link>
          )}
        </div>
      )}
      <p className="small muted">A doctor still decides on any pen after your screening. No yes, no prick.</p>
    </section>
  );
}

function ProofCard({ onStart }: { onStart: () => void }) {
  const { workspace } = useWorkspace();
  const { store, actor } = workspace;
  const journey = journeyOf(store, actor.uid)!;
  const baseline = baselineScore(store, actor.uid)!;
  const proof = latestProof(store, actor.uid);
  const due = proofDueOn(store, journey);
  const today = localDate(new Date());
  const ready = Boolean(due && today >= due);
  const ids = [...baseline.photos, ...(proof?.photos ?? [])].map((p) => p.documentId);
  const { photos } = useTipPhotos(proof ? ids : []);
  return (
    <section className="tip-card tip-proofcard stack">
      <p className="eyebrow">Proof in the Prick</p>
      {proof ? (
        <>
          <h2 className="display tip-h2">Before and now.</h2>
          <ProofCompare before={baseline} now={proof} photos={photos} />
          <p className="small muted">
            {ready ? 'Time for your next one.' : due ? `Your next Proof in the Prick opens ${sa(`${due}T12:00:00+02:00`)}.` : ''}
          </p>
        </>
      ) : (
        <>
          <h2 className="display tip-h2">{ready ? 'It’s time. Show us the proof.' : 'A month in, we compare.'}</h2>
          <p>
            Same photos, same check-in, side by side with where you started.{' '}
            {due && !ready && <>It opens on {sa(`${due}T12:00:00+02:00`)}: a month after your pen arrives.</>}
          </p>
        </>
      )}
      {ready && (
        <button type="button" onClick={onStart}>
          {proof ? 'Do my next Proof in the Prick' : 'Start Proof in the Prick'}
        </button>
      )}
    </section>
  );
}
