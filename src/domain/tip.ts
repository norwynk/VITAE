/**
 * Just the Tip: the owner-led paid way in, modelled on "sell the thing that sells the thing".
 * R399 buys a Prick Score (goal-specific photos, measurements and a scored check-in), a 30-minute
 * Pillow Talk with one of PRICK's two owners, a written Prick Plan, and Proof in the Prick a month in.
 * Everything here is shared by the server, the demo and the screens.
 */
import { type PillowSlot, type Store, type TipGoal, type TipJourney, type TipScore, addDays, localDate } from './model';

export const TIP_PRICE_RAND = 399;
export const PILLOW_TALK_MINUTES = 30;
/** Proof in the Prick is due this many days after the pen arrives (or after the plan, if no pen yet). */
export const PROOF_AFTER_DAYS = 30;
/** South Africa has no daylight saving: every Pillow Talk time is +02:00. */
export const SA_OFFSET = '+02:00';

export type PhotoFrame = 'body-front' | 'body-side' | 'body-back' | 'face-front' | 'face-left' | 'face-right' | 'close' | 'belly-side' | 'spot';

export interface PhotoSpec {
  id: string;
  label: string;
  how: string;
  frame: PhotoFrame;
  optional?: boolean;
}

export interface MeasureSpec {
  id: string;
  label: string;
  unit: string;
  how: string;
  min: number;
  max: number;
  optional?: boolean;
}

export interface RatingSpec {
  id: string;
  label: string;
  /** What 0 means. */
  low: string;
  /** What 10 means. 10 is always the good end. */
  high: string;
}

export interface TipGoalSpec {
  id: TipGoal;
  label: string;
  /** The cheeky line on the goal card. */
  line: string;
  colour: string;
  /** Range category whose pens the owner sees first when writing the plan. */
  categories: string[];
  photoIntro: string;
  /** How to take every photo for this goal, so the month-one set matches. */
  photoRules: string[];
  photos: PhotoSpec[];
  measures: MeasureSpec[];
  ratings: RatingSpec[];
  /** Prefilled into the Prick Plan's habits section. */
  habits: string;
}

const BODY_RULES = [
  'Fitted clothes, gym kit or underwear: whatever shows your shape.',
  'Stand about two metres from the phone, at waist height. Propping it on a shelf works.',
  'Arms slightly away from your body. Feet together. Relax: no sucking in.',
  'Same spot, same light, same time of day when you do it again in a month.',
];

const FACE_RULES = [
  'Clean face: no make-up, no filter, no beauty mode.',
  'Face a window in daylight. No overhead light, no flash.',
  'Hair back, glasses off, neutral face.',
  'Same window, same time of day when you do it again in a month.',
];

export const TIP_GOAL_SPECS: Record<TipGoal, TipGoalSpec> = {
  WEIGHT: {
    id: 'WEIGHT',
    label: 'Weight and body',
    line: 'The scale and you aren’t speaking.',
    colour: '#FF6A21',
    categories: ['Weight & Body'],
    photoIntro: 'Three full-body photos. They never leave your account, and only the two of us see them.',
    photoRules: BODY_RULES,
    photos: [
      { id: 'front', label: 'Front', how: 'Facing the camera, arms slightly out.', frame: 'body-front' },
      { id: 'side', label: 'Side', how: 'Turn to your right, arms relaxed at your sides.', frame: 'body-side' },
      { id: 'back', label: 'Back', how: 'Back to the camera, arms slightly out.', frame: 'body-back' },
    ],
    measures: [
      { id: 'weightKg', label: 'Weight', unit: 'kg', how: 'Morning, after the loo, before breakfast.', min: 30, max: 300 },
      { id: 'waistCm', label: 'Waist', unit: 'cm', how: 'Around your belly button, breathing out normally. Tape flat, not tight.', min: 40, max: 250 },
      { id: 'hipsCm', label: 'Hips', unit: 'cm', how: 'Around the widest part of your bum.', min: 50, max: 250, optional: true },
    ],
    ratings: [
      { id: 'cravings', label: 'Cravings', low: 'Food runs my day', high: 'I barely think about it' },
      { id: 'energy', label: 'Energy', low: 'Running on empty', high: 'Plenty all day' },
      { id: 'clothes', label: 'How your clothes fit', low: 'Nothing fits', high: 'Everything fits' },
      { id: 'confidence', label: 'Confidence in your body', low: 'I avoid mirrors', high: 'I like what I see' },
      { id: 'sleep', label: 'Sleep', low: 'Awful', high: 'Like a baby' },
    ],
    habits: 'Protein at every meal. Water before you reach for a snack. Move every day, even if it is a walk. Weigh in once a week, same day, same time, not every morning.',
  },
  SKIN: {
    id: 'SKIN',
    label: 'Skin',
    line: 'The mirror’s being rude.',
    colour: '#FF0F78',
    categories: ['Appearance & Skin'],
    photoIntro: 'Three face photos and one close-up of the bit that bugs you. Private to you and the two of us.',
    photoRules: FACE_RULES,
    photos: [
      { id: 'face-front', label: 'Straight on', how: 'Look straight into the lens, chin level.', frame: 'face-front' },
      { id: 'face-left', label: 'Left side', how: 'Turn your head halfway to your right, so we see your left cheek.', frame: 'face-left' },
      { id: 'face-right', label: 'Right side', how: 'Turn your head halfway to your left, so we see your right cheek.', frame: 'face-right' },
      { id: 'close', label: 'The bit that bugs you', how: 'A close-up, in focus: lines, marks, texture, whatever it is.', frame: 'close' },
    ],
    measures: [],
    ratings: [
      { id: 'texture', label: 'Texture', low: 'Rough and bumpy', high: 'Smooth' },
      { id: 'lines', label: 'Fine lines', low: 'They’re all I see', high: 'Barely there' },
      { id: 'glow', label: 'Glow', low: 'Dull and tired', high: 'Lit from within' },
      { id: 'tone', label: 'Even tone', low: 'Blotchy', high: 'Even' },
      { id: 'bare', label: 'Going bare-faced', low: 'Never', high: 'Happily' },
    ],
    habits: 'SPF every single morning, even when it is cloudy. Gentle cleanser, no scrubbing. Sleep on a clean pillowcase. Water, and less sugar than you think.',
  },
  ENERGY: {
    id: 'ENERGY',
    label: 'Energy and sleep',
    line: 'Tired. All the time.',
    colour: '#1267E8',
    categories: ['Energy, Sleep & Recovery'],
    photoIntro: 'No photos needed. Energy shows up in your numbers, not your selfies.',
    photoRules: [],
    photos: [],
    measures: [{ id: 'sleepHours', label: 'Sleep on a normal night', unit: 'hours', how: 'Roughly. Lights out to alarm.', min: 2, max: 14 }],
    ratings: [
      { id: 'morning', label: 'Mornings', low: 'Snooze, snooze, snooze', high: 'Up and ready' },
      { id: 'afternoon', label: 'The 3pm slump', low: 'I need a nap', high: 'What slump?' },
      { id: 'sleep', label: 'Sleep quality', low: 'Wired and waking', high: 'Out like a light' },
      { id: 'refreshed', label: 'Waking refreshed', low: 'Like I never slept', high: 'Fully charged' },
      { id: 'focus', label: 'Focus', low: 'Foggy', high: 'Sharp' },
    ],
    habits: 'Same bedtime and wake time, weekends too. Daylight in your eyes within an hour of waking. Caffeine stops at noon. Phone out of the bedroom.',
  },
  RECOVERY: {
    id: 'RECOVERY',
    label: 'Recovery and injury',
    line: 'Something still hurts.',
    colour: '#00A86B',
    categories: ['Energy, Sleep & Recovery'],
    photoIntro: 'One photo of the sore spot, if you can see it. Skip it if you can’t.',
    photoRules: ['Good light, in focus, the whole area in frame.', 'Same angle and light when you do it again in a month.'],
    photos: [{ id: 'spot', label: 'The sore spot', how: 'The whole area in frame, in good light.', frame: 'spot', optional: true }],
    measures: [],
    ratings: [
      { id: 'pain', label: 'Pain', low: 'Constant', high: 'None' },
      { id: 'movement', label: 'Range of movement', low: 'Stuck', high: 'Full' },
      { id: 'activity', label: 'Back to what you love', low: 'Can’t do it', high: 'Doing it' },
      { id: 'stiffness', label: 'Morning stiffness', low: 'Like a plank', high: 'None' },
      { id: 'sleep', label: 'Sleep', low: 'Pain keeps me up', high: 'Sleeping fine' },
    ],
    habits: 'Do your rehab exercises, even the boring ones. Sleep is when you repair, so protect it. Protein every meal. Ease back in: ten percent more each week, not all at once.',
  },
  HORMONES: {
    id: 'HORMONES',
    label: 'Hormones, mood and libido',
    line: 'Not feeling like yourself.',
    colour: '#B874FF',
    categories: ['Hormones, Intimacy & Mind'],
    photoIntro: 'No photos needed. This one is about how you feel.',
    photoRules: [],
    photos: [],
    measures: [],
    ratings: [
      { id: 'mood', label: 'Mood', low: 'Low and snappy', high: 'Steady and good' },
      { id: 'energy', label: 'Energy', low: 'Flat', high: 'Plenty' },
      { id: 'libido', label: 'Libido', low: 'Gone', high: 'Very much here' },
      { id: 'sleep', label: 'Sleep', low: 'Broken', high: 'Solid' },
      { id: 'yourself', label: 'Feeling like yourself', low: 'Who is this?', high: 'Totally me' },
    ],
    habits: 'Strength training two or three times a week. Sleep before midnight. Go easy on the alcohol. Talk to your partner: half of this is in your head, and that is allowed.',
  },
  MIND: {
    id: 'MIND',
    label: 'Focus and brain fog',
    line: 'Where did I put my brain?',
    colour: '#00B5C8',
    categories: ['Hormones, Intimacy & Mind'],
    photoIntro: 'No photos needed. Your score tells the story.',
    photoRules: [],
    photos: [],
    measures: [],
    ratings: [
      { id: 'focus', label: 'Focus', low: 'Squirrel!', high: 'Locked in' },
      { id: 'memory', label: 'Memory', low: 'Why did I walk in here?', high: 'Sharp as a tack' },
      { id: 'mental', label: 'Mental energy', low: 'Drained by lunch', high: 'Going strong' },
      { id: 'mood', label: 'Mood', low: 'Low', high: 'Good' },
      { id: 'sleep', label: 'Sleep', low: 'Awful', high: 'Great' },
    ],
    habits: 'One thing at a time: notifications off while you work. Move before you sit down to think. Sleep is your brain’s cleaning shift. Water before coffee.',
  },
  GUT: {
    id: 'GUT',
    label: 'Gut and bloating',
    line: 'Your gut has opinions.',
    colour: '#C6E000',
    categories: ['Hormones, Intimacy & Mind', 'Energy, Sleep & Recovery'],
    photoIntro: 'One side-on photo of your belly shows the bloat better than words. Optional.',
    photoRules: ['Same time of day, ideally late afternoon when the bloat shows.', 'Side on, top lifted, relaxed: no sucking in.'],
    photos: [{ id: 'belly-side', label: 'Belly, side on', how: 'Side on to the camera, top lifted, relaxed.', frame: 'belly-side', optional: true }],
    measures: [],
    ratings: [
      { id: 'bloating', label: 'Bloating', low: 'Six months pregnant by dinner', high: 'Flat all day' },
      { id: 'comfort', label: 'Comfort after meals', low: 'Every meal hurts', high: 'No drama' },
      { id: 'regular', label: 'Regularity', low: 'All over the place', high: 'Like clockwork' },
      { id: 'energy', label: 'Energy', low: 'Flat', high: 'Plenty' },
      { id: 'mood', label: 'Mood', low: 'Low', high: 'Good' },
    ],
    habits: 'Eat slowly and stop at eighty percent full. Keep a simple food diary for two weeks. More plants, less ultra-processed. Notice what your gut does after alcohol.',
  },
};

export function tipGoalSpec(goal: TipGoal): TipGoalSpec {
  return TIP_GOAL_SPECS[goal];
}

/** 0 to 100: the average of the 0 to 10 ratings, times ten. */
export function scoreFrom(goal: TipGoal, ratings: Record<string, number>): number {
  const specs = TIP_GOAL_SPECS[goal].ratings;
  const total = specs.reduce((n, r) => n + (ratings[r.id] ?? 0), 0);
  return Math.round((total / specs.length) * 10);
}

/** A word for the score, so it reads like a result, not a grade. */
export function scoreWord(score: number): string {
  if (score >= 80) return 'Thriving';
  if (score >= 60) return 'Getting there';
  if (score >= 40) return 'Room to grow';
  return 'Plenty to gain';
}

// ---------------------------------------------------------------------------
// Where someone is
// ---------------------------------------------------------------------------

export const TIP_STAGES = ['STARTED', 'SCORED', 'BOOKED', 'TALKED', 'PLANNED', 'ON_A_PEN', 'PROVEN'] as const;
export type TipStage = (typeof TIP_STAGES)[number];

export const TIP_STAGE_LABEL: Record<TipStage, string> = {
  STARTED: 'Started',
  SCORED: 'Prick Score in',
  BOOKED: 'Pillow Talk booked',
  TALKED: 'Call done, plan to write',
  PLANNED: 'Prick Plan sent',
  ON_A_PEN: 'On a pen',
  PROVEN: 'Proof in the Prick done',
};

export function tipScores(store: Store, memberId: string, kind?: TipScore['kind']): TipScore[] {
  return Object.values(store.tipScores)
    .filter((s) => s.memberId === memberId && (!kind || s.kind === kind))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function baselineScore(store: Store, memberId: string): TipScore | undefined {
  return tipScores(store, memberId, 'BASELINE').at(-1);
}

export function latestProof(store: Store, memberId: string): TipScore | undefined {
  return tipScores(store, memberId, 'PROOF').at(-1);
}

export function journeyOf(store: Store, memberId: string): TipJourney | undefined {
  return store.tipJourneys[tipJourneyId(memberId)];
}

export function tipJourneyId(memberId: string): string {
  return `tip_${memberId}`;
}

export function prickPlanId(memberId: string): string {
  return `plan_${memberId}`;
}

/** The first pen that has reached them, or been approved, since they started. */
function penStart(store: Store, journey: TipJourney): string | undefined {
  const received = Object.values(store.penReleases)
    .filter((r) => r.memberId === journey.memberId)
    .map((r) => r.memberConfirmedAt ?? r.deliveredAt)
    .filter((d): d is string => Boolean(d) && (d as string) >= journey.startedAt)
    .sort();
  return received[0];
}

/** A pen approved for them since they started (a pen release exists once a doctor says yes). */
export function onAPen(store: Store, journey: TipJourney): boolean {
  return Object.values(store.penReleases).some((r) => r.memberId === journey.memberId && r.approvedAt >= journey.startedAt);
}

export function tipStage(store: Store, journey: TipJourney): TipStage {
  if (latestProof(store, journey.memberId)) return 'PROVEN';
  if (journey.planSentAt && onAPen(store, journey)) return 'ON_A_PEN';
  if (journey.planSentAt) return 'PLANNED';
  if (journey.callDoneAt) return 'TALKED';
  if (journey.slotId) return 'BOOKED';
  if (baselineScore(store, journey.memberId)) return 'SCORED';
  return 'STARTED';
}

/** The local date Proof in the Prick is due: a month after the pen arrives, or after the plan if there's no pen yet. */
export function proofDueOn(store: Store, journey: TipJourney): string | undefined {
  if (!journey.planSentAt) return undefined;
  const from = penStart(store, journey) ?? journey.planSentAt;
  const last = latestProof(store, journey.memberId);
  const base = localDate(new Date(last ? last.createdAt : from));
  return addDays(base, PROOF_AFTER_DAYS);
}

// ---------------------------------------------------------------------------
// Pillow Talk times
// ---------------------------------------------------------------------------

/** Half-hour starts an owner can pick from, 07:00 to 20:30. */
export const SLOT_TIMES = Array.from({ length: 28 }, (_, i) => {
  const minutes = 7 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${minutes % 60 ? '30' : '00'}`;
});

/** ISO time of a local South African date and time. */
export function slotStartsAt(date: string, time: string): string {
  return new Date(`${date}T${time}:00${SA_OFFSET}`).toISOString();
}

/** One id per owner per start time, so the same time can't be added twice. */
export function slotId(ownerId: string, startsAt: string): string {
  return `ps_${ownerId}_${startsAt.replace(/\D/g, '').slice(0, 12)}`;
}

export function freeSlots(store: Store, now: Date): PillowSlot[] {
  const from = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  return Object.values(store.pillowSlots)
    .filter((s) => !s.memberId && !s.removedAt && s.startsAt >= from)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

const saTime = new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit', hour12: false });
const saDay = new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', weekday: 'long', day: 'numeric', month: 'long' });

export function slotTime(iso: string): string {
  return saTime.format(new Date(iso));
}

export function slotDay(iso: string): string {
  return saDay.format(new Date(iso));
}

// ---------------------------------------------------------------------------
// The Prick Plan template
// ---------------------------------------------------------------------------

export interface PlanDraft {
  treatmentIds: string[];
  why: string;
  course: string;
  expect: string;
  sideEffects: string;
  habits: string;
  nextStep: string;
}

/** What the owner starts from after the call: their goal and score already in, the rest to make their own. */
export function planTemplate(goal: TipGoal, firstName: string, score: number | undefined): PlanDraft {
  const spec = TIP_GOAL_SPECS[goal];
  return {
    treatmentIds: [],
    why: `${firstName || 'You'} came to us for ${spec.label.toLowerCase()}${score === undefined ? '' : `, starting from a Prick Score of ${score}`}. `,
    course: '',
    expect: 'The first couple of weeks are mostly about getting into a rhythm. Most people notice the first real changes from weeks three to six. Judge it at Proof in the Prick, not on day four.',
    sideEffects: 'Mild redness or itch where you inject is common and settles within a day: rotate your spots. Anything that worries you, message us in your account. Anything severe, stop and get medical help first, then tell us.',
    habits: spec.habits,
    nextStep: 'Do your health screening in your account so a doctor can approve your pen. Then it comes to your door, cold all the way.',
  };
}

/** Pillow Talk, step by step, so every call covers the same ground. Shown to the owner during the call. */
export const PILLOW_TALK_GUIDE: { step: string; points: string[] }[] = [
  { step: 'Hello (2 min)', points: ['Introduce yourself as one of the two owners.', 'Say how long you have: 30 minutes, and it is all theirs.', 'Ask what made them book.'] },
  { step: 'Their Prick Score (5 min)', points: ['Walk through their score, the lowest rating first.', 'Look at their photos together if they sent them.', 'Ask what “working” would look like for them in a month.'] },
  { step: 'Honest expectations (5 min)', points: ['What a pen can and can’t do for their goal.', 'How long before they should expect to notice anything.', 'If a pen isn’t right for them, say so. That is the trust.'] },
  { step: 'The pen (5 min)', points: ['Which pen you would suggest and why, in plain words.', 'A doctor still decides after their screening. No yes, no prick.'] },
  { step: 'How to prick (8 min)', points: ['Hold the pen up and show them: cap off, new needle on, inner cap off.', 'Prime it: dial the small test dose, point up, tap, press until a drop shows.', 'Dial their dose and show where the number reads.', 'Where to inject: belly two finger-widths from the belly button, or the front of the thigh. Rotate spots every time.', 'How: pinch, needle in at 90 degrees, press and count to ten, then out.', 'Used needles go straight in the sharps bin, never back in the box.', 'Storage: in the fridge, never frozen, away from light.'] },
  { step: 'What happens next (5 min)', points: ['Their Prick Plan lands in their account after the call.', 'Do the health screening so the doctor can approve the pen.', 'Proof in the Prick a month after their pen arrives.', 'Any questions now, or message us any time.'] },
];
