'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { type Goal, GOALS, goalBySlug } from '@/brand/goals';
import { publicDataMode } from '@/config';
import {
  type IntakeAnswers,
  type IntakeQuestion,
  type IntakeSection,
  type IntakeValue,
  HAPPY_HORMONES,
  HH_ONLY_ANSWERS,
  HELP_OPTIONS,
  ROUTE_NEW,
  ROUTE_REPEAT,
  hhOptionsFor,
  isNewRoute,
  isRepeatRoute,
  problemWith,
  sectionsFor,
  knownAnswers,
  validateIntake,
  visibleQuestions,
} from '@/domain/intake';
import { SA_PROVINCES, ageOn, localDate } from '@/domain/model';
import { screeningSentBefore, useScreening } from '@/hooks/useScreening';
import { useSignedIn } from '@/hooks/useSignedIn';
import { useSide } from '@/hooks/useSide';
import { MEN_GOALS, goalForSide } from '@/brand/side';
import { demoRepository } from '@/services/repository';
import { FitMoment } from '../member/FitMoment';
import { PenMatches } from '../brand/PenMatches';
import { matchFromScreening } from '@/brand/match';
import RANGE from '@/brand/range.json';
import { groupsFor, invalidAnswer } from '@/domain/penQuestions';
import { PenField } from '../member/PenSafety';
import { HHHeader } from '../brand/HappyHormonesChrome';
import { SiteNav } from '../site/SiteNav';
import { Notice } from '../ui';
import { CONTACT } from '@/brand/contact';
import { Field } from './Fields';

/** Adults only: checked as soon as a date of birth is entered. */
export function underAge(dob: IntakeValue | undefined): boolean {
  return typeof dob === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dob) && ageOn(dob, localDate(new Date())) < 18;
}

/** Whether anything in the answers should be pointed out to the clinician first. */
function needsLook(answers: IntakeAnswers): boolean {
  return answers.pregnant === 'Yes' || answers.pregnant === 'Not sure' || answers.breastfeeding === 'Yes';
}

type Screen =
  | { kind: 'destination'; stop: number }
  | { kind: 'section'; stop: number; section: IntakeSection; questions: IntakeQuestion[]; part: number; parts: number }
  | { kind: 'arrive'; stop: number }
  | { kind: 'fit'; stop: number };

/**
 * How much of a phone screen a question takes. A screen holds SCREEN_ROOM;
 * quick taps share, tables and rankings get a screen to themselves, and
 * optional "tell us more" boxes are folded (see OptionalLong), so they're light.
 */
const SCREEN_ROOM = 4;
function room(q: IntakeQuestion): number {
  if (q.id === 'vision' || q.kind === 'meds' || q.kind === 'rank') return SCREEN_ROOM;
  if (q.kind === 'long') return q.required ? 2 : 1;
  if (q.kind === 'multi' || q.kind === 'tags' || q.kind === 'date') return 2;
  return 1;
}
function chunk(questions: IntakeQuestion[]): IntakeQuestion[][] {
  const out: IntakeQuestion[][] = [];
  let buf: IntakeQuestion[] = [];
  let used = 0;
  const flush = () => {
    if (buf.length) out.push(buf);
    buf = [];
    used = 0;
  };
  for (const q of questions) {
    const w = room(q);
    if (used + w > SCREEN_ROOM) flush();
    buf.push(q);
    used += w;
    if (used >= SCREEN_ROOM) flush();
  }
  flush();
  return out;
}

/** The route: why, who you are, your health, the rest of your life. Treatments and their safety checks come afterwards, in the account. */
function buildRoute(
  sections: IntakeSection[],
  answers: IntakeAnswers,
  askDestination: boolean,
  askRoute: boolean,
  quick: boolean,
) {
  const stops: string[] = [];
  // Only asked when nothing upstream (home goal cards, the quiz, a pen page) already told us.
  const screens: Screen[] = [];
  const addSection = (s: IntakeSection) => {
    // The way in already said new or repeat: don't ask again.
    if (s.id === 'start' && !askRoute) return;
    // Chunk every question, then hide the ones that don't apply, so a follow-up appearing never moves another question.
    const visible = new Set(visibleQuestions(s, answers).filter((q) => q.id !== 'pathway'));
    const parts = chunk(s.questions)
      .map((c) => c.filter((q) => visible.has(q)))
      .filter((c) => c.length)
      // The quick version: only screens with something the clinician needs. Optional questions on those screens stay.
      .filter((c) => !quick || c.some((q) => onScreen(q).required));
    if (!parts.length) return;
    // The opening question (new, or repeating a script) comes before the route itself.
    const stop = s.id === 'start' ? -1 : stops.push(stopLabel(s)) - 1;
    parts.forEach((questions, part) => screens.push({ kind: 'section', stop, section: s, questions, part, parts: parts.length }));
  };
  for (const s of sections) {
    addSection(s);
    // New here: what's going on, unless we already know.
    if (s.id === 'start' && askDestination && isNewRoute(answers)) screens.push({ kind: 'destination', stop: -1 });
  }
  screens.push({ kind: 'arrive', stop: stops.length }, { kind: 'fit', stop: stops.length });
  return { stops, screens };
}

/** The first stop reads as what it is, not "Your why". */
function stopLabel(s: IntakeSection): string {
  return s.id === 'why' ? 'What’s going on' : s.label;
}

/** Happy Hormones' own destination on the route, in its own colours and photo. */
const HH_GOAL = {
  title: 'Happier hormones',
  destination: 'happier hormones',
  colour: '#f2457f',
  image: '/hormones/life-6.webp',
  picture: 'Your bloods, read properly, by a doctor who explains them.',
};

/**
 * The health questionnaire as a journey, before any account. It starts with
 * where they're heading and keeps that destination in view; every stop says
 * why it matters. Saved on this device as they go. At the end: a short
 * "arriving" moment, the good-fit result, then an account to send it.
 */
export function Questionnaire({
  initialPen,
  initialGoal,
  initialRoute,
  initialStop,
  back,
  pathway,
}: {
  /** Came from a pen's "Get this pen": that pen is their request. */
  initialPen?: string;
  initialGoal?: string;
  initialRoute?: string;
  /** Open at this part (a section id), e.g. "Change" from the review before sending. */
  initialStop?: string;
  /** Came from the send screen: offer the way straight back to it. */
  back?: boolean;
  /** Came in through Happy Hormones, the hormone-care sister brand: its own look, and bloods first. */
  pathway?: 'happy-hormones';
}) {
  const { state, update, clear } = useScreening();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const signedIn = useSignedIn();
  // Already sent a screening from here: don't walk them through it all again by accident.
  const [sentBefore, setSentBefore] = useState(false);
  const [again, setAgain] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSentBefore(screeningSentBefore());
  }, []);

  // The way in decides the route: "Repeat your script" means a script; a goal card means new.
  // It replaces an answer left on this device by an earlier visit, and starts the route again if it changed.
  const hhEntry = pathway === 'happy-hormones';
  const entryRoute = hhEntry ? ROUTE_NEW : initialRoute === 'repeat' ? ROUTE_REPEAT : initialGoal ? ROUTE_NEW : undefined;
  // The address decides the brand: /happy-hormones/start is Happy Hormones, /start is always PRICK.
  // Answers left on this device by the other one are carried over, minus anything that only belongs there.
  useEffect(() => {
    if (hhEntry) update((s) => (s.answers.pathway === HAPPY_HORMONES ? {} : { answers: { ...s.answers, pathway: HAPPY_HORMONES }, step: 0, completedAt: undefined }));
    else
      update((s) => {
        if (s.answers.pathway === undefined) return {};
        const answers = Object.fromEntries(Object.entries(s.answers).filter(([k]) => !HH_ONLY_ANSWERS.includes(k)));
        // Happy Hormones chose "hormones" for them; PRICK asks what's going on itself.
        const fromHH = s.destination === 'hormones' && s.destinationFrom === 'known';
        return { answers, step: 0, completedAt: undefined, ...(fromHH ? { destination: undefined, destinationFrom: undefined } : {}) };
      });
  }, [hhEntry, update]);
  useEffect(() => {
    if (entryRoute) update((s) => (s.answers.route === entryRoute ? {} : { answers: { ...s.answers, route: entryRoute }, step: 0, completedAt: undefined }));
  }, [entryRoute, update]);

  const { side } = useSide();
  // What's going on is already known if they came from a goal card: never ask twice.
  const known = goalBySlug(hhEntry ? 'hormones' : initialGoal);
  const destination = known?.slug ?? state.destination;
  const baseGoal = goalBySlug(destination);
  const sideGoal = baseGoal && goalForSide(baseGoal, side);
  const hhNow = hhEntry;
  const goal = sideGoal && hhNow ? { ...sideGoal, ...HH_GOAL } : sideGoal;
  const knownSlug = known?.slug;
  const storedDestination = state.destination;
  useEffect(() => {
    const g = goalBySlug(knownSlug);
    if (!g || storedDestination === g.slug) return;
    update((s) => ({
      destination: g.slug,
      destinationFrom: s.destinationFrom ?? 'known',
      answers: Array.isArray(s.answers.goals) && s.answers.goals.length ? s.answers : { ...s.answers, goals: goalForSide(g, side).intakeGoals },
    }));
  }, [storedDestination, knownSlug, side, update]);
  // From a pen page: that pen is the request, and its category is where they're heading.
  useEffect(() => {
    const p = RANGE.products.find((x) => x.id === initialPen);
    if (!p) return;
    update((s) => {
      const goal = GOALS.find((g) => g.category === p.category);
      return {
        pens: [p.id],
        ...(s.destination || !goal ? {} : { destination: goal.slug, destinationFrom: 'known' as const, answers: { ...s.answers, goals: goalForSide(goal, side).intakeGoals } }),
      };
    });
  }, [initialPen, side, update]);
  const helpOptions = HELP_OPTIONS[side === 'men' ? 'men' : 'women'];
  const firstName = typeof state.answers.firstName === 'string' ? state.answers.firstName : '';
  const hh = hhNow;

  const sections = sectionsFor(state.answers);
  // PRICK's new screenings offer the quick version. Happy Hormones (bloods first) and repeat scripts keep every question.
  const canBeQuick = !hhEntry && !isRepeatRoute(state.answers);
  const { stops, screens } = buildRoute(
    sections,
    state.answers,
    // Once asked here it stays on the route.
    state.destinationFrom === 'asked' || (state.destinationFrom !== 'known' && !known),
    !entryRoute,
    canBeQuick && !state.full,
  );
  const step = Math.min(state.step, screens.length - 1);
  const screen = screens[step];
  // Endowed progress: the route starts a little way along.
  const progress = Math.round(8 + (92 * step) / (screens.length - 1));

  const setAnswer = (id: string, v: IntakeValue | undefined) =>
    update((s) => {
      const answers = { ...s.answers };
      if (v === undefined) delete answers[id];
      else answers[id] = v;
      return { answers, completedAt: undefined };
    });

  // Quick or full: stay on the same question, or the first screen of the same part.
  const switchLength = (full: boolean) => {
    const here = screen.kind === 'section' ? screen : null;
    const next = buildRoute(sections, state.answers, state.destinationFrom === 'asked' || (state.destinationFrom !== 'known' && !known), !entryRoute, canBeQuick && !full).screens;
    const same = here ? next.findIndex((sc) => sc.kind === 'section' && sc.questions.includes(here.questions[0])) : -1;
    const sameSection = here ? next.findIndex((sc) => sc.kind === 'section' && sc.section.id === here.section.id) : -1;
    const later = here ? next.findIndex((sc, i) => i > 0 && sc.kind !== 'section') : -1;
    update({ full, step: same >= 0 ? same : sameSection >= 0 ? sameSection : here ? Math.max(later, 0) : Math.min(step, next.length - 1) });
  };

  const go = (n: number) => {
    setProblem(null);
    update({ step: n, ...(screens[n]?.kind === 'fit' ? { completedAt: new Date().toISOString() } : {}) });
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const check = (sc: Screen = screen): string | null => {
    switch (sc.kind) {
      case 'destination':
        return destination ? null : 'Choose where you’re heading. You can change it later.';
      case 'section': {
        for (const q of sc.questions) {
          const p = problemWith(onScreen(q), state.answers[q.id], SA_PROVINCES);
          if (p) return p;
          if (q.id === 'dateOfBirth' && underAge(state.answers.dateOfBirth)) return `${hh ? 'Happy Hormones' : 'PRICK'} is only for adults aged 18 and over.`;
        }
        return null;
      }
      default:
        return null;
    }
  };

  // The whole screening, checked the way the server will check it, so nothing missed early surfaces at the very end.
  const firstGap = (): { at: number; problem: string; full?: boolean } | null => {
    for (let i = 0; i < screens.length; i++) {
      const p = check(screens[i]);
      if (p) return { at: i, problem: p };
    }
    const server = validateIntake(knownAnswers(state.answers), SA_PROVINCES);
    if (!server.problem) return null;
    const at = screens.findIndex((sc) => sc.kind === 'section' && sc.questions.some((q) => q.id === server.questionId));
    if (at < 0 && canBeQuick && !state.full) {
      // An answer on a screen the quick version skips (left from an older visit): open the full version there.
      const full = buildRoute(sections, state.answers, state.destinationFrom === 'asked' || (state.destinationFrom !== 'known' && !known), !entryRoute, false).screens;
      const there = full.findIndex((sc) => sc.kind === 'section' && sc.questions.some((q) => q.id === server.questionId));
      return { at: Math.max(there, 0), problem: server.problem, full: true };
    }
    return { at: Math.max(at, 0), problem: server.problem };
  };
  // Takes them to the first thing that needs an answer, and says what. Returns true if there was one.
  const sendToGap = () => {
    const gap = firstGap();
    if (!gap) return false;
    if (gap.full) update({ full: true });
    go(gap.at);
    setProblem(gap.problem);
    return true;
  };

  const next = () => {
    const p = check();
    if (p) {
      setProblem(p);
      return;
    }
    // Leaving the questions for the result: everything must be answered first.
    if (screens[step + 1]?.kind === 'arrive' && sendToGap()) return;
    go(step + 1);
  };
  // Back to the send screen, only once everything is answered.
  const backToSend = () => {
    if (sendToGap()) return;
    const gap = penGap();
    if (gap) {
      setProblem(gap);
      return;
    }
    if (choosesPen && chosenPen && !state.pens?.length) update({ pens: [chosenPen] });
    router.push('/app');
  };

  // "Change" from the review opens the right part, once.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !initialStop) return;
    const at = initialStop === 'pen' ? screens.findIndex((sc) => sc.kind === 'fit') : screens.findIndex((sc) => sc.kind === 'section' && sc.section.id === initialStop);
    if (at < 0) return;
    opened.current = true;
    update({ step: at });
  });
  // Arriving at the result with something unanswered (an older visit, a changed question): straight back to it.
  const atEnd = screen.kind === 'arrive' || screen.kind === 'fit';
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (atEnd) sendToGap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atEnd]);
  // Single-tap screens move on by themselves; the ref always sees the latest answers.
  const nextRef = useRef(next);
  const stepRef = useRef(step);
  useEffect(() => {
    nextRef.current = next;
    stepRef.current = step;
  });
  // Only if they're still on the screen they tapped: a quick "Next" click must not skip one.
  const autoAdvance = (v: unknown) => {
    const from = step;
    if (v) window.setTimeout(() => stepRef.current === from && nextRef.current(), 380);
  };

  const chooseDestination = (slug: string) => {
    const found = goalBySlug(slug);
    const g = found && goalForSide(found, side);
    update((s) => {
      const goals = Array.isArray(s.answers.goals) && s.answers.goals.length ? s.answers.goals : g?.intakeGoals;
      return { destination: slug, destinationFrom: 'asked', answers: goals ? { ...s.answers, goals } : s.answers };
    });
    autoAdvance(slug);
  };

  // The pen they're requesting: their choice, or the top recommendation. Asked about once, here, with its safety questions.
  const choosesPen = !hh && !isRepeatRoute(state.answers);
  const goalsAnswered = Array.isArray(state.answers.goals) ? state.answers.goals.filter((g): g is string => typeof g === 'string') : [];
  const recommended = matchFromScreening({ goals: goalsAnswered, destination, men: side === 'men' });
  const chosenPen = state.pens?.[0] ?? recommended[0];
  const penOptions = chosenPen && !recommended.includes(chosenPen) ? [chosenPen, ...recommended].slice(0, 3) : recommended;
  const chosenFacts = RANGE.products.find((p) => p.id === chosenPen);
  const penQuestions = chosenFacts ? groupsFor([{ slug: chosenFacts.id, category: chosenFacts.category }]).flatMap((g) => g.questions).filter((q) => q.required) : [];
  const choosePen = (slug: string) => update({ pens: [slug] });
  const answerPen = (id: string, v: string) => update((s) => ({ penAnswers: { ...s.penAnswers, [id]: v } }));
  const penGap = () => {
    if (!choosesPen) return null;
    if (!chosenPen) return 'Choose the pen you’d like to request.';
    for (const q of penQuestions) {
      const p = invalidAnswer(q, state.penAnswers[q.id] ?? '');
      if (p) return p;
    }
    return null;
  };

  const createAccount = async () => {
    const gap = penGap();
    if (gap) {
      setProblem(gap);
      return;
    }
    if (choosesPen && chosenPen && !state.pens?.length) update({ pens: [chosenPen] });
    setBusy(true);
    try {
      if (publicDataMode() === 'demo') {
        await demoRepository.startSession('MEMBER', 'signup');
        router.push('/app');
      } else router.push('/app?signup=1');
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  };

  const accent = { '--accent': hh ? '#f2457f' : (goal?.colour ?? 'var(--pink)') } as React.CSSProperties;
  const stopIndex = screen.stop;
  const firstOfStop = screens.findIndex((s) => s.stop === stopIndex) === step;
  const cheer =
    screen.kind === 'section' && screen.part === 0 && firstOfStop
      ? stopIndex === Math.floor(stops.length / 2)
        ? `Halfway there${firstName ? `, ${firstName}` : ''}. The hardest part is behind you.`
        : stopIndex === stops.length - 1
          ? 'Last stop. Nearly there.'
          : null
      : null;

  if (sentBefore && !again && !back && !initialStop && !hhEntry && typeof state.answers.firstName !== 'string') {
    return (
      <>
        <SiteNav cta={false} />
        <main className="intake" style={accent}>
          <div className="container narrow stop-head" style={{ paddingTop: 'var(--space-5)' }}>
            <p className="eyebrow">Already done</p>
            <h1 className="display intake__title">You&apos;ve already done your screening.</h1>
            <p className="intake__lead">Your doctor has it. Your likely pens, and anything you&apos;ve asked about, are waiting in your account.</p>
            <div className="row" style={{ gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
              <Link href="/app" className="btn">
                See my pens
              </Link>
              <button type="button" className="link-arrow" onClick={() => setAgain(true)}>
                Something’s changed: update my answers
              </button>
            </div>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      {hh ? <HHHeader cta={false} /> : <SiteNav cta={false} />}
      <main className={hh ? 'intake hh hh-intake' : 'intake'} style={accent}>
        <div className="container narrow" ref={topRef}>
          <Route stops={stops} current={stopIndex} progress={progress} goal={goal} />

          <section className="intake__screen" key={step}>
            {screen.kind === 'destination' && (
              <Destination chosen={destination} onChoose={chooseDestination} goals={GOALS.filter((g) => side !== 'men' || MEN_GOALS.some((m) => m.slug === g.slug)).map((g) => goalForSide(g, side))} men={side === 'men'} />
            )}

            {screen.kind === 'section' && (
              <>
                {cheer && <p className="intake__cheer">{cheer}</p>}
                {screen.section.id === 'why' && screen.part === 0 && goal ? (
                  // The first screen opens on their picture and its line, then straight into the questions.
                  <PictureIt goal={goal} />
                ) : screen.part === 0 ? (
                  <StopHead
                    eyebrow={stopLabel(screen.section)}
                    title={screen.section.id === 'why' ? 'Tell us what’s going on.' : screen.section.title}
                    lead={screen.section.lead}
                  />
                ) : (
                  <p className="eyebrow">
                    {stopLabel(screen.section)} · {screen.part + 1} of {screen.parts}
                  </p>
                )}
                <div className="intake__fields">
                  {screen.questions.map((q) => (
                    <Field
                      key={q.id}
                      q={
                        q.id === 'vision' && goal
                          ? { ...q, placeholder: `For example: “${goal.visionExample}”` }
                          : q.id === 'goals'
                            ? { ...q, options: withChosen(helpOptions, state.answers.goals) }
                            : q.id === 'hhFor'
                              ? { ...q, options: withChosen(hhOptionsFor(state.answers), state.answers.hhFor) }
                              : onScreen(q)
                      }
                      value={state.answers[q.id]}
                      onChange={(v) => {
                        setAnswer(q.id, v);
                        if (screen.questions.length === 1 && q.kind === 'choice') autoAdvance(v);
                      }}
                      options={q.id === 'province' ? SA_PROVINCES : undefined}
                    />
                  ))}
                </div>
              </>
            )}

            {screen.kind === 'arrive' && <Arriving goal={goal} repeat={isRepeatRoute(state.answers)} bloods={hh} onDone={() => go(step + 1)} />}

            {screen.kind === 'fit' && (
              <>
                <FitMoment
                  goal={goal}
                  firstName={firstName}
                  vision={typeof state.answers.vision === 'string' ? state.answers.vision : ''}
                  needsLook={needsLook(state.answers)}
                  tooYoung={underAge(state.answers.dateOfBirth)}
                  repeat={isRepeatRoute(state.answers)}
                />
                {choosesPen && !underAge(state.answers.dateOfBirth) && penOptions.length > 0 && (
                  <section className="pen-choice" aria-labelledby="pen-choice-title">
                    <div>
                      <p className="eyebrow">Your pen</p>
                      <h2 id="pen-choice-title" className="display pen-choice__title">
                        {chosenFacts ? (state.pens?.length ? `Your pen: ${chosenFacts.name}.` : `We recommend ${chosenFacts.name}.`) : 'Your recommended pen.'}
                      </h2>
                      <p className="likely-pens__lead">
                        Chosen from your answers. It&apos;s what we&apos;ll ask your doctor to approve. They may suggest a different one if it suits you better.
                      </p>
                    </div>
                    <PenMatches slugs={penOptions} men={side === 'men'} chosen={chosenPen} onChoose={choosePen} />
                    {penQuestions.length > 0 && chosenFacts && (
                      <div className="pen-choice__check">
                        <h3>{penQuestions.length === 1 ? 'One last question' : `${penQuestions.length} last questions`} for {chosenFacts.name}</h3>
                        <p className="small muted" style={{ margin: 0 }}>Only this pen needs these. Then you&apos;re done.</p>
                        <div className="intake__pen-qs">
                          {penQuestions.map((q) => (
                            <PenField key={q.id} q={q} value={state.penAnswers[q.id] ?? ''} onChange={(v) => answerPen(q.id, v)} />
                          ))}
                        </div>
                      </div>
                    )}
                  </section>
                )}
                {signedIn ? (
                  // Already signed in: no account question, straight on to the last stop.
                  <div className="intake__account">
                    <h2 className="display">One last stop.</h2>
                    <p>Check your details and send your request. Then it’s with a doctor.</p>
                    <div className="row">
                      <button type="button" onClick={backToSend} disabled={underAge(state.answers.dateOfBirth)}>
                        Continue
                      </button>
                    </div>
                  </div>
                ) : (
                <div className="intake__account">
                  <h2 className="display">Send your request.</h2>
                  <p>
                    Make your account. Then one last step: your surname, ID, delivery address and consent. Your screening and your
                    request for {chosenFacts?.name ?? 'your pen'} go to a doctor together.
                  </p>
                  <div className="row">
                    <button type="button" onClick={createAccount} disabled={busy || underAge(state.answers.dateOfBirth)}>
                      Create my account
                    </button>
                    <Link href="/app" className="link-arrow">
                      I already have an account
                    </Link>
                  </div>
                </div>
                )}
              </>
            )}
          </section>

          {problem && <Notice tone="error">{problem}</Notice>}
          {screen.kind !== 'arrive' && (
            <div className="intake__nav">
              {step > 0 && (
                <button type="button" className="secondary" onClick={() => go(screen.kind === 'fit' ? step - 2 : step - 1)}>
                  Back
                </button>
              )}
              {screen.kind !== 'fit' && screen.kind !== 'destination' && (
                <button type="button" onClick={next}>
                  {screens[step + 1]?.kind === 'arrive' ? 'See where I stand' : 'Next'}
                </button>
              )}
              {back && (
                <button type="button" className="secondary" onClick={backToSend}>
                  Save and go back to send
                </button>
              )}
              {(step > 0 || Object.keys(state.answers).length > 0) && (
                <button
                  type="button"
                  className="link-arrow intake__clear"
                  onClick={() => {
                    if (window.confirm('Start over? This clears your answers from this device.')) {
                      clear();
                      setProblem(null);
                      // A clean start: forget the way they came in too, so the opening question is asked.
                      router.replace(hh ? '/happy-hormones/start' : '/start');
                    }
                  }}
                >
                  Clear my answers
                </button>
              )}
            </div>
          )}
          {screen.kind === 'section' && canBeQuick && (
            <p className="small intake__length">
              {state.full ? (
                <>
                  You&apos;re answering everything.{' '}
                  <button type="button" className="link-arrow" onClick={() => switchLength(false)}>
                    Just the essentials
                  </button>
                </>
              ) : (
                <>
                  Quick version: just what your doctor needs, about 5 minutes.{' '}
                  <button type="button" className="link-arrow" onClick={() => switchLength(true)}>
                    Tell them everything instead
                  </button>
                </>
              )}
            </p>
          )}
          <p className="muted small intake__privacy">Private. Only your clinician sees your answers. Saved on this device as you go, and sent only when you finish.</p>
          <p className="muted small intake__privacy">
            Rather ask first? Call us on <a href={`tel:${CONTACT.tel}`}>{CONTACT.display}</a>.
          </p>
        </div>
      </main>
    </>
  );
}

/** Where they are on the way, with the destination always in view. */
function Route({ stops, current, progress, goal }: { stops: string[]; current: number; progress: number; goal?: Goal }) {
  return (
    <div className="route" aria-label="Your progress">
      <div className="route__bar" aria-hidden="true">
        <span style={{ width: `${progress}%` }} />
      </div>
      <div className="route__meta">
        <span className="small">
          {current < 0 ? 'Getting started' : current >= stops.length ? 'Arriving' : `Stop ${current + 1} of ${stops.length} · ${stops[current]}`}
        </span>
        {goal && <span className="route__flag">Heading for: {goal.title}</span>}
      </div>
    </div>
  );
}

function StopHead({ eyebrow, title, lead }: { eyebrow: string; title: string; lead?: string }) {
  return (
    <div className="stop-head">
      <p className="eyebrow">{eyebrow}</p>
      <h1 className="display intake__title">{title}</h1>
      {lead && <p className="intake__lead">{lead}</p>}
    </div>
  );
}

/** First stop: where they want to end up. One tap, and it colours everything after it. */
/** The men's side shows colour instead of the photos. */
function Destination({ chosen, onChoose, goals, men }: { chosen?: string; onChoose: (slug: string) => void; goals: Goal[]; men: boolean }) {
  return (
    <>
      <div className="stop-head">
        <p className="eyebrow">Your assessment starts here</p>
        <h1 className="display intake__title">
          What&apos;s going on?
          <span className="serif-i">Pick the one that matters most right now.</span>
        </h1>
      </div>
      <div className="destinations" role="radiogroup" aria-label="What’s going on?">
        {goals.map((g) => (
          <button
            key={g.slug}
            type="button"
            role="radio"
            aria-checked={chosen === g.slug}
            className="destination"
            style={{ '--goal': g.colour, backgroundImage: men ? undefined : `url(${g.image})` } as React.CSSProperties}
            onClick={() => onChoose(g.slug)}
          >
            <span className="destination__title">{g.title}</span>
            <span className="destination__covers">{g.covers}</span>
          </button>
        ))}
      </div>
      <button type="button" className="link-arrow intake__unsure" aria-pressed={chosen === 'unsure'} onClick={() => onChoose('unsure')}>
        Not sure yet. That’s what the doctor’s for.
      </button>
    </>
  );
}

/** What it's like to finally say it out loud. */
function PictureIt({ goal }: { goal: Goal }) {
  const image = goal.image || undefined;
  return (
    <figure className="picture-it" style={{ '--goal': goal.colour, backgroundImage: image ? `url(${image})` : undefined } as React.CSSProperties}>
      <figcaption>
        <h1 className="picture-it__line">{goal.picture}</h1>
      </figcaption>
    </figure>
  );
}

/** The options to show, plus anything already ticked that isn't one of them (so nothing is ticked out of sight). */
function withChosen(options: string[], value: IntakeValue | undefined): string[] {
  const extra = Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !options.includes(v)) : [];
  return [...options, ...extra];
}

/** A short, honest "working on it" moment: each line is a check that really runs. */
function Arriving({ goal, repeat, bloods, onDone }: { goal?: Goal; repeat: boolean; bloods: boolean; onDone: () => void }) {
  const lines = [
    'Reading your answers',
    ...(repeat ? ['Checking your script details'] : []),
    ...(repeat ? [] : [`Mapping your route to ${goal?.destination ?? 'your goal'}`]),
    ...(bloods ? ['Lining up your bloods'] : []),
    'Getting your file ready for your clinician',
  ];
  const [done, setDone] = useState(0);
  const finish = useRef(onDone);
  useEffect(() => {
    finish.current = onDone;
  });
  useEffect(() => {
    if (done >= lines.length) {
      const t = window.setTimeout(() => finish.current(), 500);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setDone((n) => n + 1), 650);
    return () => window.clearTimeout(t);
  }, [done, lines.length]);
  return (
    <div className="arriving" aria-live="polite">
      <p className="eyebrow">Arriving</p>
      <h1 className="display intake__title">Putting it all together.</h1>
      <ul className="plain arriving__list">
        {lines.map((l, i) => (
          <li key={l} className={i < done ? 'is-done' : i === done ? 'is-now' : ''}>
            {l}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The opening fork is optional on the server (older screenings never had it),
 * but on screen an answer is needed to choose the route.
 */
function onScreen(q: IntakeQuestion): IntakeQuestion {
  return q.id === 'route' ? { ...q, required: true } : q;
}
