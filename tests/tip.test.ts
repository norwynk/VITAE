import { describe, expect, it } from 'vitest';
import { type CommandInput, DomainError, applyCommand, diffStores } from '../src/domain/commands';
import { DEMO_ESTABLISHED_MEMBER, DEMO_USERS, createFixtureStore, demoActor } from '../src/domain/fixtures';
import { type Actor, type Store, visible } from '../src/domain/model';
import { TIP_GOAL_SPECS, freeSlots, journeyOf, proofDueOn, scoreFrom, slotStartsAt, tipStage } from '../src/domain/tip';
import { morningBrief } from '../src/domain/morning';

const NOW = new Date('2026-12-20T08:00:00Z'); // 10:00 in Johannesburg
const member = demoActor('MEMBER');
const other: Actor = { uid: DEMO_ESTABLISHED_MEMBER.uid, role: 'MEMBER' };
const clinician = demoActor('CLINICIAN');
const admin = demoActor('SUPER_ADMIN');
const ops = demoActor('OPERATIONS');

let n = 0;
function run(store: Store, actor: Actor, command: CommandInput, now = NOW) {
  const result = applyCommand(store, actor, command, { now, mode: 'demo', newId: (p) => `${p}_${++n}` });
  diffStores(store, result.store); // never deletes
  return result.store;
}

function expectError(fn: () => unknown, code: DomainError['code'], message?: RegExp) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DomainError);
    expect((e as DomainError).code).toBe(code);
    if (message) expect((e as DomainError).message).toMatch(message);
    return;
  }
  throw new Error('Expected a DomainError');
}

const start = (goal: 'WEIGHT' | 'ENERGY' = 'ENERGY'): CommandInput => ({
  type: 'tipStart',
  goal,
  firstName: 'Alex',
  lastName: 'Demo',
  phone: '082 123 4567',
  consents: { privacy: true, terms: true, healthData: true },
});

const energyScore: CommandInput = {
  type: 'tipScore',
  kind: 'BASELINE',
  ratings: { morning: 3, afternoon: 2, sleep: 4, refreshed: 3, focus: 5 },
  measures: { sleepHours: 6 },
  photos: [],
};

/** A fresh member with an energy Prick Score, and Dr Demo free tomorrow at 09:00 and 09:30. */
function scored(): Store {
  let s = createFixtureStore(NOW);
  s = run(s, member, start());
  s = run(s, member, energyScore);
  s = run(s, clinician, { type: 'slotsAdd', date: '2026-12-21', times: ['09:00', '09:30'] });
  return s;
}

const slot = (s: Store, time: string) => Object.values(s.pillowSlots).find((x) => x.startsAt === slotStartsAt('2026-12-21', time))!;

describe('Just the Tip', () => {
  it('starts with a goal, a name, a number and consent', () => {
    const s = run(createFixtureStore(NOW), member, start('WEIGHT'));
    const j = journeyOf(s, member.uid)!;
    expect(j.goal).toBe('WEIGHT');
    expect(s.members[member.uid].phone).toBe('082 123 4567');
    expect(s.consents[`${member.uid}_HEALTH_DATA`].granted).toBe(true);
    expect(tipStage(s, j)).toBe('STARTED');
  });

  it('refuses a start without consent', () => {
    expectError(() => run(createFixtureStore(NOW), member, { ...start(), consents: { privacy: true, terms: true, healthData: false } } as never), 'INVALID');
  });

  it('scores 0 to 100 from the check-in and needs every rating', () => {
    expect(scoreFrom('ENERGY', { morning: 3, afternoon: 2, sleep: 4, refreshed: 3, focus: 5 })).toBe(34);
    let s = run(createFixtureStore(NOW), member, start());
    expectError(() => run(s, member, { ...energyScore, ratings: { morning: 3 } } as CommandInput), 'INVALID', /afternoon|slump/i);
    s = run(s, member, energyScore);
    expect(Object.values(s.tipScores)[0].score).toBe(34);
  });

  it('needs the required photos for goals you can see', () => {
    const s = run(createFixtureStore(NOW), member, start('WEIGHT'));
    expectError(
      () => run(s, member, { type: 'tipScore', kind: 'BASELINE', ratings: { cravings: 5, energy: 5, clothes: 5, confidence: 5, sleep: 5 }, measures: { weightKg: 80, waistCm: 90 }, photos: [] }),
      'INVALID',
      /front photo/i,
    );
    // Someone else's photo, or one that isn't a clean progress photo, never counts.
    expectError(
      () =>
        run(s, member, {
          type: 'tipScore',
          kind: 'BASELINE',
          ratings: { cravings: 5, energy: 5, clothes: 5, confidence: 5, sleep: 5 },
          measures: { weightKg: 80, waistCm: 90 },
          photos: TIP_GOAL_SPECS.WEIGHT.photos.map((p) => ({ angle: p.id, documentId: 'nope' })),
        }),
      'INVALID',
    );
  });

  it('books a time with an owner, moves it, and frees the old one', () => {
    let s = scored();
    s = run(s, member, { type: 'tipBook', slotId: slot(s, '09:00').id });
    let j = journeyOf(s, member.uid)!;
    expect(j.ownerId).toBe(clinician.uid);
    expect(tipStage(s, j)).toBe('BOOKED');
    expect(freeSlots(s, NOW).map((x) => x.id)).toEqual([slot(s, '09:30').id]);

    s = run(s, member, { type: 'tipBook', slotId: slot(s, '09:30').id });
    j = journeyOf(s, member.uid)!;
    expect(j.slotId).toBe(slot(s, '09:30').id);
    expect(slot(s, '09:00').memberId).toBeUndefined();
  });

  it('never double-books, and needs the Prick Score first', () => {
    let s = scored();
    s = run(s, member, { type: 'tipBook', slotId: slot(s, '09:00').id });
    s = run(s, other, start());
    expectError(() => run(s, other, { type: 'tipBook', slotId: slot(s, '09:30').id }), 'PRECONDITION', /Prick Score first/);
    s = run(s, other, energyScore);
    expectError(() => run(s, other, { type: 'tipBook', slotId: slot(s, '09:00').id }), 'CONFLICT');
  });

  it('refuses times too soon, and owners can only take back free times', () => {
    let s = createFixtureStore(NOW);
    expectError(() => run(s, clinician, { type: 'slotsAdd', date: '2026-12-20', times: ['07:00', '10:30'] }), 'INVALID');
    s = scored();
    expectError(() => run(s, clinician, { type: 'slotsAdd', date: '2026-12-21', times: ['09:00'] }), 'INVALID', /already/);
    s = run(s, member, { type: 'tipBook', slotId: slot(s, '09:00').id });
    expectError(() => run(s, clinician, { type: 'slotRemove', slotId: slot(s, '09:00').id }), 'PRECONDITION');
    expectError(() => run(s, admin, { type: 'slotRemove', slotId: 'ps_missing' }), 'NOT_FOUND');
    s = run(s, clinician, { type: 'slotRemove', slotId: slot(s, '09:30').id });
    expect(freeSlots(s, NOW)).toEqual([]);
    // The same time can be offered again.
    s = run(s, clinician, { type: 'slotsAdd', date: '2026-12-21', times: ['09:30'] });
    expect(freeSlots(s, NOW)).toHaveLength(1);
    expectError(() => run(s, ops, { type: 'slotsAdd', date: '2026-12-22', times: ['09:00'] }), 'FORBIDDEN');
  });

  it('goes paid, talked and planned, and the plan reaches the member', () => {
    let s = scored();
    s = run(s, member, { type: 'tipBook', slotId: slot(s, '09:00').id });
    s = run(s, admin, { type: 'tipPaid', memberId: member.uid });
    expectError(() => run(s, admin, { type: 'tipPaid', memberId: member.uid }), 'CONFLICT');
    s = run(s, clinician, { type: 'tipCallDone', memberId: member.uid });
    expect(tipStage(s, journeyOf(s, member.uid)!)).toBe('TALKED');
    expect(morningBrief(visible(s, admin), NOW).actions.some((a) => a.tab === 'Just the Tip' && /Prick Plan/.test(a.text))).toBe(true);
    s = run(s, clinician, { type: 'tipPlan', memberId: member.uid, treatmentIds: [], why: 'Energy.', course: '', expect: '', sideEffects: '', habits: 'Sleep.', nextStep: 'Screening.' });
    const j = journeyOf(s, member.uid)!;
    expect(tipStage(s, j)).toBe('PLANNED');
    expect(proofDueOn(s, j)).toBe('2027-01-19');
    expect(Object.values(visible(s, member).prickPlans)).toHaveLength(1);
    expect(Object.values(s.notifications).some((x) => x.memberId === member.uid && /Prick Plan/.test(x.title))).toBe(true);
    // Proof in the Prick opens after the plan.
    s = run(s, member, { ...energyScore, kind: 'PROOF', ratings: { morning: 6, afternoon: 6, sleep: 7, refreshed: 6, focus: 7 } } as CommandInput);
    expect(tipStage(s, journeyOf(s, member.uid)!)).toBe('PROVEN');
  });

  it('keeps the Prick Score locked once they have talked, and the plan until they have booked', () => {
    let s = scored();
    expectError(() => run(s, admin, { type: 'tipPlan', memberId: member.uid, treatmentIds: [], why: 'x', course: '', expect: '', sideEffects: '', habits: '', nextStep: '' }), 'PRECONDITION');
    s = run(s, member, { type: 'tipBook', slotId: slot(s, '09:00').id });
    s = run(s, admin, { type: 'tipCallDone', memberId: member.uid });
    expectError(() => run(s, member, energyScore), 'CONFLICT');
    expectError(() => run(s, member, { ...energyScore, kind: 'PROOF' } as CommandInput), 'PRECONDITION');
  });

  it('shows each person only what is theirs', () => {
    let s = scored();
    s = run(s, member, { type: 'tipBook', slotId: slot(s, '09:00').id });
    s = run(s, other, start());
    const theirs = visible(s, other);
    expect(Object.keys(theirs.tipJourneys)).toEqual([`tip_${other.uid}`]);
    expect(Object.values(theirs.tipScores)).toEqual([]);
    // Free times only: never who booked the others.
    expect(Object.values(theirs.pillowSlots).map((x) => x.memberId)).toEqual([undefined]);
    const doc = visible(s, clinician);
    expect(Object.values(doc.pillowSlots)).toHaveLength(2);
    const founder = visible(s, admin);
    expect(Object.keys(founder.tipJourneys)).toHaveLength(2);
    expect(Object.values(founder.tipScores)).toHaveLength(1);
    // The founder still never sees screening answers.
    expect(founder.healthAssessments).toEqual({});
    expect(visible(s, ops).tipJourneys).toEqual({});
    expect(visible(s, ops).pillowSlots).toEqual({});
  });

  it('only lets an owner act on people they look after', () => {
    let s = scored();
    s = run(s, member, { type: 'tipBook', slotId: slot(s, '09:00').id });
    expectError(() => run(s, { uid: 'other-clinician', role: 'CLINICIAN' }, { type: 'tipPaid', memberId: member.uid }), 'FORBIDDEN');
    expectError(() => run(s, member, { type: 'tipPaid', memberId: member.uid }), 'FORBIDDEN');
    expect(DEMO_USERS.MEMBER.uid).toBe(member.uid);
  });
});
