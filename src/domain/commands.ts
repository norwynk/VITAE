/**
 * Command contract and domain transitions.
 *
 * Every state change in demo and Firebase modes goes through `applyCommand()`:
 * parse with `commandSchema`, check role and business rules against a cloned
 * store, update related records and append an audit event. The UI never
 * duplicates these rules; hiding a button is not a control.
 */
import { z } from 'zod';
import {
  type Actor,
  type Address,
  type ApprovedTreatment,
  type AuditEvent,
  type ConsentType,
  type MessageThread,
  type NotificationRecord,
  type OrderStatus,
  type PenAnswer,
  type RepeatDelivery,
  type Role,
  type Store,
  type Treatment,
  CONSENT_VERSION,
  RENEWAL_LEAD_DAYS,
  MEASUREMENT_UNITS,
  MENOPAUSE_STAGES,
  OPERATIONS_TOPICS,
  OPTIONAL_CONSENTS,
  PENDING_REQUEST_STATUSES,
  REGULATORY_STATUSES,
  REQUIRED_CONSENTS,
  SA_PROVINCES,
  SCREENING_DRAFT_MAX_ANSWERS,
  THREAD_TOPICS,
  activeAssignedMemberIds,
  addDays,
  describeSchedule,
  ageOn,
  isApprovalCurrent,
  isScheduledOn,
  isValidDate,
  localDate,
  HORMONE_BLOODS_STATUSES,
  TIP_GOALS,
} from './model';
import { waitingOnClinician } from './waiting';
import { SLOT_TIMES, TIP_GOAL_SPECS, journeyOf, prickPlanId, scoreFrom, slotId, slotStartsAt, tipJourneyId } from './tip';
import { HH_BLOODS_NURSE, INTAKE_VERSION, type IntakeAnswers, isHappyHormones, validateIntake } from './intake';
import { invalidAnswer, isFlagged, penQuestion } from './penQuestions';

// ---------------------------------------------------------------------------
// Errors and context
// ---------------------------------------------------------------------------

export type DomainErrorCode =
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INVALID'
  | 'CONFLICT'
  | 'PRECONDITION';

export class DomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export type DataMode = 'demo' | 'live';

export interface CommandContext {
  now: Date;
  mode: DataMode;
  /** Produces a new unique id. Injected so tests are deterministic. */
  newId: (prefix: string) => string;
}

export function randomIdFactory(): (prefix: string) => string {
  return (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const text = (max: number) => z.string().trim().max(max);
const requiredText = (max: number) => z.string().trim().min(1).max(max);
const dateString = z.string().refine(isValidDate, 'Expected a valid YYYY-MM-DD date');
const timeString = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM');
const id = z.string().trim().min(1).max(128);

export const addressSchema = z.object({
  recipient: requiredText(120),
  line1: requiredText(160),
  line2: text(160).optional(),
  suburb: requiredText(80),
  city: requiredText(80),
  province: z.enum(SA_PROVINCES),
  postalCode: z.string().regex(/^\d{4}$/, 'South African postal codes have 4 digits'),
  phone: z.string().regex(/^\+?\d[\d ]{8,15}$/, 'Enter a valid phone number'),
});

export const scheduleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('DAILY') }),
  z.object({ kind: z.literal('WEEKLY'), weekday: z.number().int().min(0).max(6) }),
  z.object({
    kind: z.literal('WEEKDAYS'),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  }),
  z.object({ kind: z.literal('EVERY_N_DAYS'), interval: z.number().int().min(2).max(60) }),
  z.object({ kind: z.literal('CUSTOM'), dates: z.array(dateString).min(1).max(120) }),
]);

const consentFlags = z.object({
  privacy: z.boolean(),
  terms: z.boolean(),
  healthData: z.boolean(),
  clinicalService: z.boolean(),
  communications: z.boolean().default(false),
  marketing: z.boolean().default(false),
});

const onboardSchema = z.object({
  type: z.literal('onboard'),
  profile: z.object({
    firstName: requiredText(80),
    lastName: requiredText(80),
    dateOfBirth: dateString,
    identity: z.discriminatedUnion('type', [
      z.object({ type: z.literal('SA_ID'), number: z.string().regex(/^\d{13}$/, 'SA ID numbers have 13 digits') }),
      z.object({ type: z.literal('PASSPORT'), number: z.string().regex(/^[A-Za-z0-9]{6,20}$/) }),
    ]),
    phone: z.string().regex(/^\+?\d[\d ]{8,15}$/, 'Enter a valid phone number'),
    province: z.enum(SA_PROVINCES),
    city: requiredText(80),
  }),
  body: z.object({
    heightCm: z.number().min(100).max(250),
    weightKg: z.number().min(30).max(350),
  }),
  goals: z.object({
    goals: z.array(requiredText(80)).min(1).max(8),
    motivation: text(1000),
  }),
  health: z.object({
    conditions: z.array(requiredText(120)).max(30),
    medications: text(2000),
    allergies: text(1000),
    pregnancyOrBreastfeeding: z.boolean(),
    previousPeptideUse: z.boolean(),
    notes: text(2000),
    reproductiveHealth: z
      .object({
        pregnant: z.boolean(),
        breastfeeding: z.boolean(),
        planningPregnancy: z.boolean(),
        contraception: text(300),
        menopauseStage: z.enum(MENOPAUSE_STAGES),
      })
      .optional(),
  }),
  lifestyle: z.object({
    activityLevel: z.enum(['SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE']),
    sleepHours: z.number().min(0).max(24),
    smoking: z.boolean(),
    alcoholUnitsPerWeek: z.number().int().min(0).max(200),
    diet: text(500),
  }).optional(),
  testingInterest: z.boolean(),
  consents: consentFlags,
  /** The preparatory questionnaire; validated against domain/intake. */
  intake: z.record(z.string(), z.unknown()).optional(),
  /** Pen-specific answers: ids and answers only; the server supplies wording and flags. */
  penAnswers: z
    .array(z.object({ questionId: z.string().trim().min(1).max(60), answer: text(500) }))
    .max(40)
    .default([]),
});

/** A new screening from a member who is already onboarded: fresh health answers, plus any pens they chose. */
const rescreenSchema = z.object({
  type: z.literal('rescreen'),
  goals: onboardSchema.shape.goals.optional(),
  health: onboardSchema.shape.health,
  lifestyle: onboardSchema.shape.lifestyle,
  testingInterest: z.boolean(),
  intake: z.record(z.string(), z.unknown()),
  penAnswers: onboardSchema.shape.penAnswers,
  treatmentIds: z.array(id).max(6).default([]),
});

const checkinFields = {
  mood: z.number().int().min(1).max(5),
  energy: z.number().int().min(1).max(5),
  sideEffects: z.boolean(),
  needSupport: z.boolean(),
  notes: text(2000),
};

const repeatSchema = z.discriminatedUnion('action', [
  z.object({ type: z.literal('repeat'), action: z.literal('start'), treatmentId: id }),
  z.object({ type: z.literal('repeat'), action: z.enum(['pause', 'resume', 'skip']), repeatId: id }),
  z.object({ type: z.literal('repeat'), action: z.literal('cancel'), repeatId: id, reason: requiredText(300) }),
  z.object({ type: z.literal('repeat'), action: z.literal('renew'), repeatId: id, ...checkinFields }),
]);

/** Field names a draft may never hold: identity numbers are only sent on submit. */
const DRAFT_FORBIDDEN_FIELDS = new Set(['idNumber']);

const screeningDraftSchema = z.object({
  type: z.literal('screeningDraft'),
  step: z.number().int().min(0).max(10),
  answers: z
    .record(z.string().regex(/^[A-Za-z][\w:. -]{0,79}$/), z.union([z.string().max(2000), z.boolean()]))
    .refine((a) => Object.keys(a).length <= SCREENING_DRAFT_MAX_ANSWERS, 'Too many answers')
    .refine((a) => !Object.keys(a).some((k) => DRAFT_FORBIDDEN_FIELDS.has(k)), 'Identity numbers are not saved in drafts'),
});

const approvalSchema = z.object({
  quantity: z.number().int().min(1).max(12),
  dose: z.number().positive().max(10_000),
  doseUnit: requiredText(20),
  schedule: scheduleSchema,
  startDate: dateString,
  durationDays: z.number().int().min(1).max(365),
  reminderTime: timeString,
  instructions: text(1000),
});

const reviewSchema = z.object({
  type: z.literal('review'),
  requestId: id,
  memberId: id,
  decision: z.enum(['APPROVED', 'DECLINED', 'NEEDS_INFORMATION', 'ALTERNATIVE_RECOMMENDED']),
  note: requiredText(2000),
  reviewDate: dateString,
  approval: approvalSchema.optional(),
  alternativeTreatmentId: id.optional(),
});

const measurementSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('WEIGHT'), unit: z.literal('kg'), value: z.number().min(20).max(400) }),
  z.object({ kind: z.literal('SLEEP'), unit: z.literal('hours'), value: z.number().min(0).max(24) }),
  z.object({
    kind: z.literal('BLOOD_PRESSURE'),
    unit: z.literal('mmHg'),
    value: z.number().int().min(60).max(260),
    value2: z.number().int().min(30).max(160),
  }),
  z.object({ kind: z.literal('BODY_COMPOSITION'), unit: z.literal('percent'), value: z.number().min(2).max(75) }),
]);

const treatmentEditable = z.object({
  name: requiredText(120),
  summary: requiredText(400),
  clinicalDescription: text(4000),
  category: requiredText(60),
  outcomes: z.array(requiredText(160)).max(10),
  requiresPrescription: z.boolean(),
  requiresClinicianApproval: z.boolean(),
  regulatoryStatus: z.enum(REGULATORY_STATUSES),
  regulatoryReference: text(120),
  active: z.boolean(),
  public: z.boolean(),
  purchasable: z.boolean(),
  priceCents: z.number().int().min(0).max(10_000_000),
  billing: z.enum(['ONE_OFF', 'MONTHLY']),
  supplyDays: z.number().int().min(1).max(365),
  unitsPerPack: z.number().int().min(1).max(100),
  administration: z.object({
    device: z.enum(['PEN', 'OTHER']),
    route: requiredText(60),
    instructions: text(2000),
  }),
  requiredAssessment: z.boolean(),
  requiredLabs: z.array(requiredText(80)).max(20),
  followUpDays: z.number().int().min(1).max(365),
  certificateOfAnalysisUrl: z.string().trim().url().max(500).regex(/^https:\/\//, 'Use an https link'),
  productTruth: z
    .object({
      activeIngredient: text(200),
      brandName: text(120),
      supplierName: text(120),
      supplierStrength: text(80),
      productClass: text(300),
      mechanism: text(2000),
      evidence: text(2000),
      contentStatus: text(1000),
    })
    .partial(),
  clinicalTruth: z
    .object({
      approvalStatus: text(2000),
      reviewNote: text(2000),
      approvedIndication: text(2000),
      eligibility: text(2000),
      route: text(300),
      dosing: text(2000),
      warnings: text(4000),
      contraindications: text(4000),
    })
    .partial(),
});

export const commandSchema = z.discriminatedUnion('type', [
  onboardSchema,
  rescreenSchema,
  z.object({
    type: z.literal('request'),
    treatmentId: id,
    reason: text(1000).default(''),
    /** The pen's own safety check, answered when it was asked for. */
    penAnswers: onboardSchema.shape.penAnswers,
  }),
  reviewSchema,
  z.object({
    type: z.literal('adherence'),
    approvalId: id,
    dueDate: dateString,
    action: z.enum(['TAKEN', 'MISSED', 'SNOOZED']),
    snoozeMinutes: z.number().int().optional(),
  }),
  z.object({ type: z.literal('notificationTime'), reminderId: id, time: timeString }),
  z.object({ type: z.literal('measurement'), measurement: measurementSchema }),
  z.object({
    type: z.literal('checkout'),
    treatmentId: id,
    quantity: z.number().int().min(1).max(6),
    address: addressSchema.optional(),
  }),
  z.object({ type: z.literal('deliveryAddress'), address: addressSchema }),
  z.object({
    type: z.literal('message'),
    threadId: id.optional(),
    memberId: id.optional(),
    topic: z.enum(THREAD_TOPICS).optional(),
    subject: text(120).optional(),
    body: requiredText(4000),
  }),
  z.object({ type: z.literal('note'), memberId: id, body: requiredText(8000) }),
  z.object({ type: z.literal('logCall'), memberId: id, outcome: z.enum(['SPOKE', 'NO_ANSWER']) }),
  z.object({
    type: z.literal('nutrition'),
    memberId: id,
    calorieTarget: z.number().int().min(800).max(6000),
    proteinTargetG: z.number().int().min(10).max(400),
    carbTargetG: z.number().int().min(0).max(900).optional(),
    fatTargetG: z.number().int().min(0).max(400).optional(),
    notes: text(2000),
  }),
  z.object({
    type: z.literal('checkin'),
    ...checkinFields,
  }),
  z.discriminatedUnion('action', [
    z.object({
      type: z.literal('followup'),
      action: z.literal('schedule'),
      memberId: id,
      dueDate: dateString,
      reason: requiredText(500),
      approvalId: id.optional(),
    }),
    z.object({
      type: z.literal('followup'),
      action: z.literal('complete'),
      memberId: id,
      followUpId: id,
      outcome: requiredText(2000),
    }),
  ]),
  z.object({ type: z.literal('catalogue'), treatmentId: id, changes: treatmentEditable.partial() }),
  z.object({
    type: z.literal('catalogueCreate'),
    slug: z.string().regex(/^[a-z0-9-]{3,60}$/, 'Use lowercase letters, numbers and hyphens'),
    name: requiredText(120),
    summary: requiredText(400),
    category: requiredText(60),
    inventorySku: z.string().regex(/^[A-Z0-9-]{3,40}$/, 'Use uppercase letters, numbers and hyphens'),
  }),
  z.object({ type: z.literal('stockAdjust'), sku: id, onHand: z.number().int().min(0).max(100_000) }),
  z.object({
    type: z.literal('withdrawConsent'),
    consentType: z.enum([...REQUIRED_CONSENTS, ...OPTIONAL_CONSENTS]),
    reason: text(1000).default(''),
  }),
  z.object({
    type: z.literal('orderStatus'),
    orderId: id,
    memberId: id,
    status: z.enum(['PAID', 'PREPARING', 'DISPENSED', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
    courierReference: text(80).optional(),
  }),
  z.object({ type: z.literal('readNotification'), notificationId: id }),
  screeningDraftSchema,
  repeatSchema,
  z.object({ type: z.literal('releaseSent'), memberId: id, releaseId: id, courierReference: requiredText(80) }),
  z.object({ type: z.literal('releaseDelivered'), memberId: id, releaseId: id }),
  z.object({ type: z.literal('penReceived'), releaseId: id }),
  z.object({ type: z.literal('summonsStatus'), summonsId: id, status: z.enum(['PHONED', 'BOOKED', 'NOT_GOING_AHEAD']) }),
  z.object({
    type: z.literal('tipStart'),
    goal: z.enum(TIP_GOALS),
    firstName: requiredText(60),
    lastName: text(60).default(''),
    phone: z.string().trim().regex(/^[+\d\s()-]{9,24}$/, 'Enter a number we can phone'),
    consents: z.object({ privacy: z.literal(true), terms: z.literal(true), healthData: z.literal(true) }),
  }),
  z.object({
    type: z.literal('tipScore'),
    kind: z.enum(['BASELINE', 'PROOF']),
    ratings: z.record(z.string().max(40), z.number().int().min(0).max(10)),
    measures: z.record(z.string().max(40), z.number().min(0).max(400)).default({}),
    photos: z.array(z.object({ angle: z.string().max(40), documentId: id })).max(8).default([]),
  }),
  z.object({ type: z.literal('tipBook'), slotId: id }),
  z.object({ type: z.literal('tipPaid'), memberId: id }),
  z.object({ type: z.literal('tipCallDone'), memberId: id }),
  z.object({
    type: z.literal('tipPlan'),
    memberId: id,
    treatmentIds: z.array(id).max(3),
    why: requiredText(3000),
    course: text(3000),
    expect: text(3000),
    sideEffects: text(3000),
    habits: text(3000),
    nextStep: text(1000),
  }),
  z.object({ type: z.literal('slotsAdd'), date: dateString, times: z.array(z.enum(SLOT_TIMES as [string, ...string[]])).min(1).max(28) }),
  z.object({ type: z.literal('slotRemove'), slotId: id }),
  z.object({ type: z.literal('prickListLeave'), entryId: id }),
  z.object({ type: z.literal('hormoneBloods'), memberId: id, status: z.enum(HORMONE_BLOODS_STATUSES) }),
]);

export type Command = z.infer<typeof commandSchema>;
export type CommandInput = z.input<typeof commandSchema>;
export type CommandType = Command['type'];

/** Drops null fields: Firebase callables send a missing (undefined) field as null, and no command field is ever null. */
function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null).map(([k, v]) => [k, withoutNulls(v)]));
  }
  return value;
}

export function parseCommand(input: unknown): Command {
  const parsed = commandSchema.safeParse(withoutNulls(input));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    throw new DomainError('INVALID', `${where}${issue?.message ?? 'Invalid command'}`);
  }
  return parsed.data;
}

// ---------------------------------------------------------------------------
// Role policy
// ---------------------------------------------------------------------------

const COMMAND_ROLES: Record<CommandType, readonly Role[]> = {
  onboard: ['MEMBER'],
  rescreen: ['MEMBER'],
  request: ['MEMBER'],
  review: ['CLINICIAN'],
  adherence: ['MEMBER'],
  notificationTime: ['MEMBER'],
  measurement: ['MEMBER'],
  checkout: ['MEMBER'],
  deliveryAddress: ['MEMBER'],
  message: ['MEMBER', 'CLINICIAN', 'OPERATIONS', 'SUPER_ADMIN'],
  note: ['CLINICIAN'],
  nutrition: ['CLINICIAN'],
  checkin: ['MEMBER'],
  followup: ['CLINICIAN', 'OPERATIONS'],
  catalogue: ['SUPER_ADMIN'],
  catalogueCreate: ['SUPER_ADMIN'],
  stockAdjust: ['SUPER_ADMIN', 'OPERATIONS'],
  withdrawConsent: ['MEMBER'],
  orderStatus: ['OPERATIONS', 'FULFILMENT'],
  readNotification: ['MEMBER'],
  screeningDraft: ['MEMBER'],
  repeat: ['MEMBER'],
  releaseSent: ['SUPER_ADMIN', 'OPERATIONS'],
  releaseDelivered: ['SUPER_ADMIN', 'OPERATIONS'],
  penReceived: ['MEMBER'],
  logCall: ['CLINICIAN'],
  summonsStatus: ['SUPER_ADMIN'],
  tipStart: ['MEMBER'],
  tipScore: ['MEMBER'],
  tipBook: ['MEMBER'],
  tipPaid: ['SUPER_ADMIN', 'CLINICIAN'],
  tipCallDone: ['SUPER_ADMIN', 'CLINICIAN'],
  tipPlan: ['SUPER_ADMIN', 'CLINICIAN'],
  slotsAdd: ['SUPER_ADMIN', 'CLINICIAN'],
  slotRemove: ['SUPER_ADMIN', 'CLINICIAN'],
  prickListLeave: ['SUPER_ADMIN'],
  hormoneBloods: ['SUPER_ADMIN', 'OPERATIONS'],
};

export function allowedRoles(type: CommandType): readonly Role[] {
  return COMMAND_ROLES[type];
}

/**
 * Explicit order transition graph and who may perform each transition.
 * PAYMENT_PENDING -> PAID is deliberately absent: only a verified payment
 * provider webhook may confirm payment, and none is integrated yet.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, Partial<Record<OrderStatus, readonly Role[]>>> = {
  PAYMENT_PENDING: { CANCELLED: ['OPERATIONS'] },
  PAID: { PREPARING: ['OPERATIONS', 'FULFILMENT'], CANCELLED: ['OPERATIONS'] },
  PREPARING: { DISPENSED: ['FULFILMENT'] },
  DISPENSED: { SHIPPED: ['FULFILMENT'] },
  SHIPPED: { DELIVERED: ['OPERATIONS', 'FULFILMENT'] },
  DELIVERED: {},
  CANCELLED: {},
};

/**
 * Member whose records a command touches. Firebase uses this to scope the
 * transactional read; it returns undefined for catalogue-level commands.
 */
export function commandMemberId(command: Command, actor: Actor): string | undefined {
  switch (command.type) {
    case 'review':
    case 'releaseSent':
    case 'releaseDelivered':
    case 'note':
    case 'logCall':
    case 'nutrition':
    case 'followup':
    case 'orderStatus':
    case 'hormoneBloods':
    case 'tipPaid':
    case 'tipCallDone':
    case 'tipPlan':
      return command.memberId;
    case 'message':
      return actor.role === 'MEMBER' ? actor.uid : command.memberId;
    case 'catalogue':
    case 'catalogueCreate':
    case 'stockAdjust':
    case 'summonsStatus':
    case 'prickListLeave':
    case 'slotsAdd':
    case 'slotRemove':
      return undefined;
    default:
      return actor.uid;
  }
}

// ---------------------------------------------------------------------------
// Purchase gate (shared by checkout and the UI status line)
// ---------------------------------------------------------------------------

export function isNontrivialReference(ref: string): boolean {
  const trimmed = ref.trim();
  if (trimmed.length < 6) return false;
  return !/^(n\/?a|tbd|tba|none|pending|unknown|todo|x+|0+|-+)$/i.test(trimmed);
}

export type PurchaseBlock =
  | 'INACTIVE'
  | 'NOT_PURCHASABLE'
  | 'NOT_VERIFIED'
  | 'APPROVAL_REQUIRED'
  | 'APPROVAL_QUANTITY'
  | 'OUT_OF_STOCK';

export const PURCHASE_BLOCK_MESSAGES: Record<PurchaseBlock, string> = {
  INACTIVE: 'This pathway is not currently offered.',
  NOT_PURCHASABLE: 'This treatment is not available to order yet.',
  NOT_VERIFIED: 'Regulatory status has not been verified, so it cannot be ordered.',
  APPROVAL_REQUIRED: 'A current clinician approval is required before ordering.',
  APPROVAL_QUANTITY: 'Your approval does not cover this quantity.',
  OUT_OF_STOCK: 'There is not enough stock to fill this order.',
};

export function currentApproval(
  store: Store,
  memberId: string,
  treatmentId: string,
  today: string,
): ApprovedTreatment | undefined {
  return Object.values(store.approvedTreatments).find(
    (a) => a.memberId === memberId && a.treatmentId === treatmentId && isApprovalCurrent(a, today),
  );
}

export function purchaseBlocks(
  store: Store,
  memberId: string,
  treatment: Treatment,
  quantity: number,
  today: string,
): PurchaseBlock[] {
  const blocks: PurchaseBlock[] = [];
  if (!treatment.active) blocks.push('INACTIVE');
  if (!treatment.purchasable) blocks.push('NOT_PURCHASABLE');
  if (treatment.regulatoryStatus !== 'VERIFIED' || !isNontrivialReference(treatment.regulatoryReference)) {
    blocks.push('NOT_VERIFIED');
  }
  if (treatment.requiresPrescription || treatment.requiresClinicianApproval) {
    const approval = currentApproval(store, memberId, treatment.id, today);
    if (!approval) blocks.push('APPROVAL_REQUIRED');
    else if (approval.remainingQuantity < quantity) blocks.push('APPROVAL_QUANTITY');
  }
  const stock = store.inventory[treatment.inventorySku];
  if (!stock || stock.onHand - stock.reserved < quantity) blocks.push('OUT_OF_STOCK');
  return blocks;
}

// ---------------------------------------------------------------------------
// applyCommand
// ---------------------------------------------------------------------------

export interface CommandResult {
  store: Store;
  /** Primary record created or changed, for the caller's convenience. */
  resultId?: string;
  auditEventId: string;
}

function fail(code: DomainErrorCode, message: string): never {
  throw new DomainError(code, message);
}

function requireMember(store: Store, memberId: string) {
  const member = store.members[memberId];
  if (!member) fail('NOT_FOUND', 'Member not found');
  return member;
}

function requireOnboarded(store: Store, memberId: string) {
  const member = requireMember(store, memberId);
  if (!member.onboardedAt) fail('PRECONDITION', 'Complete onboarding first');
  return member;
}

function requireAssignedClinician(store: Store, actor: Actor, memberId: string) {
  if (actor.role !== 'CLINICIAN' || !activeAssignedMemberIds(store, actor.uid).has(memberId)) {
    fail('FORBIDDEN', 'You are not the assigned clinician for this member');
  }
}

function hasCompleteAssessment(store: Store, memberId: string): boolean {
  return Object.values(store.healthAssessments).some(
    (a) => a.memberId === memberId && a.kind === 'INTAKE' && a.status === 'COMPLETE',
  );
}

function touchProfile(store: Store, memberId: string, at: string) {
  const profile = store.operationalProfiles[memberId];
  if (profile) profile.lastActivityAt = at;
}

/** Pen-specific answers with the server's own wording and safety flags. */
function checkedPenAnswers(answers: { questionId: string; answer: string }[]): PenAnswer[] {
  const penAnswers: PenAnswer[] = [];
  const seen = new Set<string>();
  for (const { questionId, answer } of answers) {
    const q = penQuestion(questionId);
    if (!q) fail('INVALID', 'Unknown screening question');
    if (seen.has(questionId)) fail('INVALID', 'Each screening question can be answered once');
    seen.add(questionId);
    const problem = invalidAnswer(q, answer);
    if (problem) fail('INVALID', problem);
    if (answer) penAnswers.push({ questionId, question: q.question, answer, flagged: isFlagged(q, answer) });
  }
  return penAnswers;
}

function checkedIntake(answers: Record<string, unknown>): { version: string; answers: IntakeAnswers } {
  const checked = validateIntake(answers, SA_PROVINCES);
  if (checked.problem) fail('INVALID', checked.problem);
  return { version: INTAKE_VERSION, answers: checked.answers };
}

/**
 * Happy Hormones screenings need bloods before anything can be prescribed. The
 * admin's list gets the route they chose (nurse visit or their own results),
 * never any health detail. A new screening with the same route keeps its progress.
 */
function noteHormoneBloods(store: Store, memberId: string, intake: { answers: IntakeAnswers } | undefined, at: string) {
  const profile = store.operationalProfiles[memberId];
  if (!profile || !intake || !isHappyHormones(intake.answers)) return;
  const route = intake.answers.hhBloods === HH_BLOODS_NURSE ? 'NURSE_VISIT' : 'OWN_RESULTS';
  if (profile.hormoneBloods?.route === route && profile.hormoneBloods.status !== 'RESULTS_IN') return;
  profile.hormoneBloods = { route, status: 'TO_ARRANGE', askedAt: at, updatedAt: at };
}

function refreshOpenRequestCount(store: Store, memberId: string) {
  const profile = store.operationalProfiles[memberId];
  if (!profile) return;
  profile.openRequestCount = Object.values(store.treatmentRequests).filter(
    (r) => r.memberId === memberId && PENDING_REQUEST_STATUSES.includes(r.status),
  ).length;
  const since = waitingOnClinician(store, memberId)[0]?.since;
  if (since) profile.waitingSince = since;
  else delete profile.waitingSince;
}

function notify(
  store: Store,
  ctx: CommandContext,
  memberId: string,
  kind: NotificationRecord['kind'],
  title: string,
  body: string,
): string {
  const nid = ctx.newId('ntf');
  store.notifications[nid] = {
    id: nid,
    memberId,
    kind,
    title,
    body,
    read: false,
    createdAt: ctx.now.toISOString(),
  };
  return nid;
}

function openThread(
  store: Store,
  ctx: CommandContext,
  memberId: string,
  topic: MessageThread['topic'],
  subject: string,
): MessageThread {
  const at = ctx.now.toISOString();
  const thread: MessageThread = {
    id: ctx.newId('thr'),
    memberId,
    topic,
    subject: subject || defaultSubject(topic),
    escalated: topic === 'SIDE_EFFECT_CONCERN',
    escalatedAt: topic === 'SIDE_EFFECT_CONCERN' ? at : undefined,
    createdAt: at,
    lastMessageAt: at,
  };
  store.messageThreads[thread.id] = thread;
  return thread;
}

function defaultSubject(topic: MessageThread['topic']): string {
  return {
    GENERAL: 'General question',
    ORDER_DELIVERY: 'Order or delivery',
    CLINICAL: 'Clinical question',
    SIDE_EFFECT_CONCERN: 'Side effect or concern',
  }[topic];
}

function postMessage(store: Store, ctx: CommandContext, actor: Actor, thread: MessageThread, body: string): string {
  const mid = ctx.newId('msg');
  const at = ctx.now.toISOString();
  store.messages[mid] = {
    id: mid,
    threadId: thread.id,
    memberId: thread.memberId,
    topic: thread.topic,
    authorId: actor.uid,
    authorRole: actor.role,
    body,
    createdAt: at,
  };
  thread.lastMessageAt = at;
  return mid;
}

/**
 * Places an order after the same checks for every path (manual checkout and
 * On repeat renewals): purchase gates, approval quantity, stock and address.
 * Returns the order id; pushes every touched record onto `targets`.
 */
function placeOrder(
  store: Store,
  ctx: CommandContext,
  memberId: string,
  treatment: Treatment,
  quantity: number,
  addressOverride: Address | undefined,
  today: string,
  targets: string[],
): string {
  const at = ctx.now.toISOString();
  const member = requireOnboarded(store, memberId);
  const blocks = purchaseBlocks(store, memberId, treatment, quantity, today);
  if (blocks.length) fail('PRECONDITION', PURCHASE_BLOCK_MESSAGES[blocks[0]]);
  const address: Address | undefined = addressOverride ?? member.deliveryAddress;
  if (!address) fail('INVALID', 'A delivery address is required');

  const stock = store.inventory[treatment.inventorySku];
  stock.reserved += quantity;
  stock.updatedAt = at;
  let approvalId: string | undefined;
  if (treatment.requiresPrescription || treatment.requiresClinicianApproval) {
    const approval = currentApproval(store, memberId, treatment.id, today)!;
    approval.remainingQuantity -= quantity;
    approvalId = approval.id;
    targets.push(approval.id);
  }
  const simulated = ctx.mode === 'demo';
  const status: OrderStatus = simulated ? 'PAID' : 'PAYMENT_PENDING';
  const total = treatment.priceCents * quantity;
  const orderId = ctx.newId('ord');
  store.orders[orderId] = {
    id: orderId,
    memberId,
    treatmentId: treatment.id,
    approvalId,
    status,
    quantity,
    totalCents: total,
    currency: 'ZAR',
    deliveryAddress: address,
    simulated,
    statusHistory: [{ status, at, by: memberId }],
    createdAt: at,
    updatedAt: at,
  };
  const itemId = ctx.newId('itm');
  store.orderItems[itemId] = {
    id: itemId,
    orderId,
    memberId,
    treatmentId: treatment.id,
    sku: treatment.inventorySku,
    quantity,
    unitPriceCents: treatment.priceCents,
  };
  const paymentId = ctx.newId('pay');
  store.payments[paymentId] = {
    id: paymentId,
    orderId,
    memberId,
    provider: simulated ? 'DEMO_SIMULATION' : 'NONE',
    status: simulated ? 'SIMULATED_PAID' : 'AWAITING_PROVIDER',
    amountCents: total,
    currency: 'ZAR',
    createdAt: at,
    updatedAt: at,
  };
  targets.push(orderId, itemId, paymentId, stock.id);
  targets.push(
    notify(
      store,
      ctx,
      memberId,
      'ORDER',
      simulated ? 'Demo order created (no payment taken)' : 'Order created: payment not yet available',
      simulated
        ? 'This is a simulated demo order. No money was charged.'
        : 'Online payment is not connected yet, so this order is waiting for payment.',
    ),
  );
  touchProfile(store, memberId, at);
  return orderId;
}

/** Records a health check-in; asking for support opens a clinical thread. */
function recordCheckIn(
  store: Store,
  ctx: CommandContext,
  actor: Actor,
  answers: { mood: number; energy: number; sideEffects: boolean; needSupport: boolean; notes: string },
  repeatId: string | undefined,
  targets: string[],
): string {
  const at = ctx.now.toISOString();
  const cid = ctx.newId('chk');
  store.healthAssessments[cid] = {
    id: cid,
    memberId: actor.uid,
    kind: 'CHECKIN',
    status: 'COMPLETE',
    checkin: {
      mood: answers.mood,
      energy: answers.energy,
      sideEffects: answers.sideEffects,
      needSupport: answers.needSupport,
      notes: answers.notes,
    },
    ...(repeatId ? { repeatId } : {}),
    completedAt: at,
  };
  targets.push(cid);
  if (answers.needSupport) {
    const thread = openThread(store, ctx, actor.uid, 'SIDE_EFFECT_CONCERN', 'Support requested from check-in');
    const body = answers.notes || 'I asked for support in my health check-in.';
    targets.push(thread.id, postMessage(store, ctx, actor, thread, body));
  }
  touchProfile(store, actor.uid, at);
  return cid;
}

/** Last date the latest order of this treatment would run out, if it was ever ordered. */
function lastSupplyEnds(store: Store, memberId: string, treatment: Treatment): string | undefined {
  const last = Object.values(store.orders)
    .filter((o) => o.memberId === memberId && o.treatmentId === treatment.id && o.status !== 'CANCELLED')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return last ? addDays(localDate(new Date(last.createdAt)), treatment.supplyDays * last.quantity) : undefined;
}

function requireRepeat(store: Store, memberId: string, repeatId: string): RepeatDelivery {
  const repeat = store.repeatDeliveries[repeatId];
  if (!repeat || repeat.memberId !== memberId) fail('NOT_FOUND', 'Repeat delivery not found');
  return repeat;
}

function cloneStore(store: Store): Store {
  return structuredClone(store);
}

/**
 * Apply a command to a copy of `current`. Throws `DomainError` on any
 * violation; the input store is never mutated.
 */
export function applyCommand(current: Store, actor: Actor, input: unknown, ctx: CommandContext): CommandResult {
  const command = parseCommand(input);
  if (!COMMAND_ROLES[command.type].includes(actor.role)) {
    fail('FORBIDDEN', `Role ${actor.role} cannot perform ${command.type}`);
  }

  const store = cloneStore(current);
  const at = ctx.now.toISOString();
  const today = localDate(ctx.now);
  const memberId = commandMemberId(command, actor);
  const targets: string[] = [];
  let resultId: string | undefined;

  switch (command.type) {
    case 'onboard': {
      const member = requireMember(store, actor.uid);
      if (member.onboardedAt) fail('CONFLICT', 'Onboarding is already complete');
      const { profile, body, goals, health, lifestyle, consents } = command;
      if (profile.dateOfBirth > today) fail('INVALID', 'Date of birth cannot be in the future');
      if (ageOn(profile.dateOfBirth, today) < 18) fail('PRECONDITION', 'This service is only available to adults aged 18 or over');
      const required: Record<(typeof REQUIRED_CONSENTS)[number], boolean> = {
        PRIVACY: consents.privacy,
        TERMS: consents.terms,
        HEALTH_DATA: consents.healthData,
        CLINICAL_SERVICE: consents.clinicalService,
      };
      const missing = REQUIRED_CONSENTS.filter((c) => !required[c]);
      if (missing.length) fail('PRECONDITION', `Required consent missing: ${missing.join(', ')}`);

      Object.assign(member, {
        firstName: profile.firstName,
        lastName: profile.lastName,
        dateOfBirth: profile.dateOfBirth,
        identity: profile.identity,
        phone: profile.phone,
        province: profile.province,
        city: profile.city,
        heightCm: body.heightCm,
        onboardedAt: at,
        updatedAt: at,
      });
      targets.push(member.id);

      const goalId = ctx.newId('goal');
      store.memberGoals[goalId] = { id: goalId, memberId: member.id, goals: goals.goals, motivation: goals.motivation, createdAt: at };
      const penAnswers = checkedPenAnswers(command.penAnswers);
      const intake = command.intake ? checkedIntake(command.intake) : undefined;
      const assessmentId = ctx.newId('asmt');
      store.healthAssessments[assessmentId] = {
        id: assessmentId,
        memberId: member.id,
        kind: 'INTAKE',
        status: 'COMPLETE',
        testingInterest: command.testingInterest,
        ...(penAnswers.length ? { penAnswers } : {}),
        ...(intake ? { intake } : {}),
        completedAt: at,
      };
      // Keep the combined flag consistent with the detailed answers.
      const pregnancyOrBreastfeeding =
        health.pregnancyOrBreastfeeding || Boolean(health.reproductiveHealth?.pregnant || health.reproductiveHealth?.breastfeeding);
      store.medicalHistories[member.id] = { id: member.id, memberId: member.id, ...health, pregnancyOrBreastfeeding, updatedAt: at };
      if (lifestyle) store.lifestyleProfiles[member.id] = { id: member.id, memberId: member.id, ...lifestyle, updatedAt: at };
      const weightId = ctx.newId('meas');
      store.measurements[weightId] = {
        id: weightId,
        memberId: member.id,
        kind: 'WEIGHT',
        value: body.weightKg,
        unit: 'kg',
        recordedAt: at,
        source: 'ONBOARDING',
      };
      const consentValues: Record<ConsentType, boolean> = {
        ...required,
        COMMUNICATIONS: consents.communications,
        MARKETING: consents.marketing,
      };
      for (const [type, granted] of Object.entries(consentValues) as [ConsentType, boolean][]) {
        const cid = `${member.id}_${type}`;
        store.consents[cid] = { id: cid, memberId: member.id, type, granted, version: CONSENT_VERSION, recordedAt: at };
      }
      const profileRecord = store.operationalProfiles[member.id];
      store.operationalProfiles[member.id] = {
        id: member.id,
        memberId: member.id,
        displayName: `${profile.firstName} ${profile.lastName.charAt(0)}.`,
        onboardingStatus: 'COMPLETE',
        province: profile.province,
        hasDeliveryAddress: Boolean(member.deliveryAddress),
        openRequestCount: profileRecord?.openRequestCount ?? 0,
        consentWithdrawn: false,
        lastActivityAt: at,
      };
      noteHormoneBloods(store, member.id, intake, at);
      targets.push(goalId, assessmentId, weightId);
      if (store.screeningDrafts[member.id]) {
        store.screeningDrafts[member.id] = { ...store.screeningDrafts[member.id], status: 'SUBMITTED', answers: {}, updatedAt: at };
        targets.push(member.id);
      }
      resultId = assessmentId;
      break;
    }

    case 'rescreen': {
      const member = requireOnboarded(store, actor.uid);
      const penAnswers = checkedPenAnswers(command.penAnswers);
      const intake = checkedIntake(command.intake);
      const assessmentId = ctx.newId('asmt');
      store.healthAssessments[assessmentId] = {
        id: assessmentId,
        memberId: member.id,
        kind: 'INTAKE',
        status: 'COMPLETE',
        testingInterest: command.testingInterest,
        ...(penAnswers.length ? { penAnswers } : {}),
        intake,
        completedAt: at,
      };
      noteHormoneBloods(store, member.id, intake, at);
      targets.push(assessmentId);
      const { health } = command;
      const pregnancyOrBreastfeeding =
        health.pregnancyOrBreastfeeding || Boolean(health.reproductiveHealth?.pregnant || health.reproductiveHealth?.breastfeeding);
      store.medicalHistories[member.id] = { id: member.id, memberId: member.id, ...health, pregnancyOrBreastfeeding, updatedAt: at };
      if (command.lifestyle) store.lifestyleProfiles[member.id] = { id: member.id, memberId: member.id, ...command.lifestyle, updatedAt: at };
      if (command.goals) {
        const goalId = ctx.newId('goal');
        store.memberGoals[goalId] = { id: goalId, memberId: member.id, goals: command.goals.goals, motivation: command.goals.motivation, createdAt: at };
        targets.push(goalId);
      }
      // Each chosen pen goes to the clinician with these answers; one already waiting is left as it is.
      for (const treatmentId of new Set(command.treatmentIds)) {
        const treatment = store.treatments[treatmentId];
        if (!treatment || !treatment.active || !treatment.public) fail('NOT_FOUND', 'This pathway is not available');
        const waiting = Object.values(store.treatmentRequests).some(
          (r) => r.memberId === member.id && r.treatmentId === treatment.id && PENDING_REQUEST_STATUSES.includes(r.status),
        );
        if (waiting) continue;
        const rid = ctx.newId('req');
        store.treatmentRequests[rid] = { id: rid, memberId: member.id, treatmentId: treatment.id, status: 'OPEN', reason: 'Chosen in a new screening', createdAt: at };
        targets.push(rid);
      }
      refreshOpenRequestCount(store, member.id);
      member.updatedAt = at;
      resultId = assessmentId;
      break;
    }

    case 'request': {
      requireOnboarded(store, actor.uid);
      const treatment = store.treatments[command.treatmentId];
      if (!treatment || !treatment.active || !treatment.public) fail('NOT_FOUND', 'This pathway is not available');
      const duplicate = Object.values(store.treatmentRequests).some(
        (r) => r.memberId === actor.uid && r.treatmentId === treatment.id && PENDING_REQUEST_STATUSES.includes(r.status),
      );
      if (duplicate) fail('CONFLICT', 'You already have a request in progress for this pathway');
      const penAnswers = checkedPenAnswers(command.penAnswers);
      if (penAnswers.length) {
        // Kept with the screenings, so the clinician sees the answers and their flags with the request.
        const checkId = ctx.newId('asmt');
        store.healthAssessments[checkId] = { id: checkId, memberId: actor.uid, kind: 'INTAKE', status: 'COMPLETE', penAnswers, completedAt: at };
        targets.push(checkId);
      }
      const rid = ctx.newId('req');
      store.treatmentRequests[rid] = {
        id: rid,
        memberId: actor.uid,
        treatmentId: treatment.id,
        status: 'OPEN',
        reason: command.reason,
        createdAt: at,
      };
      refreshOpenRequestCount(store, actor.uid);
      targets.push(rid);
      resultId = rid;
      break;
    }

    case 'review': {
      requireAssignedClinician(store, actor, command.memberId);
      const request = store.treatmentRequests[command.requestId];
      if (!request || request.memberId !== command.memberId) fail('NOT_FOUND', 'Request not found');
      if (!PENDING_REQUEST_STATUSES.includes(request.status)) fail('CONFLICT', 'This request has already been resolved');
      if (!hasCompleteAssessment(store, request.memberId)) fail('PRECONDITION', 'A complete health assessment is required before review');
      if (command.reviewDate <= today) fail('INVALID', 'Review date must be in the future');
      const treatment = store.treatments[request.treatmentId];
      if (!treatment) fail('NOT_FOUND', 'Treatment not found');

      request.status = command.decision;
      request.reviewedBy = actor.uid;
      request.reviewedAt = at;
      request.decisionNote = command.note;
      targets.push(request.id);

      if (command.decision === 'ALTERNATIVE_RECOMMENDED') {
        const alt = command.alternativeTreatmentId && store.treatments[command.alternativeTreatmentId];
        if (!alt || alt.id === treatment.id) fail('INVALID', 'Choose a different pathway to recommend');
        request.alternativeTreatmentId = alt.id;
      } else if (command.alternativeTreatmentId) {
        fail('INVALID', 'An alternative is only recorded when recommending one');
      }

      if (command.decision === 'APPROVED') {
        const plan = command.approval;
        if (!plan) fail('INVALID', 'Approval details are required');
        if (!treatment.active) fail('PRECONDITION', 'Inactive pathways cannot be approved');
        if (plan.startDate < today) fail('INVALID', 'Start date cannot be in the past');
        const expiresOn = addDays(plan.startDate, plan.durationDays - 1);
        if (plan.schedule.kind === 'CUSTOM' && plan.schedule.dates.some((d) => d < plan.startDate || d > expiresOn)) {
          fail('INVALID', 'Custom dates must fall within the approval period');
        }
        // Supersede any previous active approval for the same treatment.
        for (const prev of Object.values(store.approvedTreatments)) {
          if (prev.memberId === request.memberId && prev.treatmentId === treatment.id && prev.status === 'ACTIVE') {
            prev.status = 'SUPERSEDED';
            prev.supersededAt = at;
            targets.push(prev.id);
            for (const r of Object.values(store.reminders)) {
              if (r.approvalId === prev.id && r.active) {
                r.active = false;
                r.updatedAt = at;
                targets.push(r.id);
              }
            }
            for (const g of Object.values(store.regimens)) {
              if (g.approvalId === prev.id) g.active = false;
            }
          }
        }
        const approvalId = ctx.newId('apr');
        store.approvedTreatments[approvalId] = {
          id: approvalId,
          memberId: request.memberId,
          treatmentId: treatment.id,
          requestId: request.id,
          clinicianId: actor.uid,
          status: 'ACTIVE',
          approvedQuantity: plan.quantity,
          remainingQuantity: plan.quantity,
          startDate: plan.startDate,
          expiresOn,
          reviewDate: command.reviewDate,
          createdAt: at,
        };
        const regimenId = ctx.newId('rgm');
        store.regimens[regimenId] = {
          id: regimenId,
          memberId: request.memberId,
          approvalId,
          treatmentId: treatment.id,
          dose: plan.dose,
          doseUnit: plan.doseUnit,
          schedule: plan.schedule,
          startDate: plan.startDate,
          endDate: expiresOn,
          instructions: plan.instructions,
          active: true,
        };
        const reminderId = ctx.newId('rmd');
        store.reminders[reminderId] = {
          id: reminderId,
          memberId: request.memberId,
          regimenId,
          approvalId,
          time: plan.reminderTime,
          active: true,
          createdAt: at,
          updatedAt: at,
        };
        const followUpId = ctx.newId('fu');
        store.followUps[followUpId] = {
          id: followUpId,
          memberId: request.memberId,
          approvalId,
          dueDate: command.reviewDate,
          reason: `Review of ${treatment.name}`,
          status: 'SCHEDULED',
          createdBy: actor.uid,
          createdAt: at,
        };
        // What the team needs to send the pen: never the screening answers.
        const m = store.members[request.memberId];
        const releaseId = ctx.newId('rel');
        store.penReleases[releaseId] = {
          id: releaseId,
          memberId: request.memberId,
          approvalId,
          treatmentId: treatment.id,
          treatmentName: treatment.name,
          memberName: m ? `${m.firstName} ${m.lastName}`.trim() : 'Member',
          ...(m?.phone ? { phone: m.phone } : {}),
          ...(m?.email ? { email: m.email } : {}),
          ...(m?.deliveryAddress ? { deliveryAddress: m.deliveryAddress } : {}),
          quantity: plan.quantity,
          dose: `${plan.dose} ${plan.doseUnit}, ${describeSchedule(plan.schedule).toLowerCase()}`,
          instructions: plan.instructions,
          startDate: plan.startDate,
          approvedBy: actor.uid,
          approvedByName: store.users[actor.uid]?.displayName || 'Your clinician',
          approvedAt: at,
          status: 'TO_SEND',
        };
        targets.push(approvalId, regimenId, reminderId, followUpId, releaseId);
        resultId = approvalId;
      } else if (command.approval) {
        fail('INVALID', 'Approval details are only accepted with an approval');
      }

      const titles: Record<typeof command.decision, string> = {
        APPROVED: 'Your clinician has approved a treatment plan',
        DECLINED: 'Your clinician has reviewed your request',
        NEEDS_INFORMATION: 'Your clinician needs more information',
        ALTERNATIVE_RECOMMENDED: 'Your clinician has recommended a different pathway',
      };
      targets.push(notify(store, ctx, request.memberId, 'DECISION', titles[command.decision], 'Open your dashboard to see the details.'));
      refreshOpenRequestCount(store, request.memberId);
      touchProfile(store, request.memberId, at);
      resultId ??= request.id;
      break;
    }

    case 'releaseSent': {
      const release = store.penReleases[command.releaseId];
      if (!release || release.memberId !== command.memberId) fail('NOT_FOUND', 'Release not found');
      if (release.status === 'SENT') fail('CONFLICT', 'This pen is already marked as sent');
      Object.assign(release, { status: 'SENT', sentAt: at, sentBy: actor.uid, courierReference: command.courierReference });
      targets.push(release.id);
      targets.push(notify(store, ctx, release.memberId, 'ORDER', `Your ${release.treatmentName} is on its way`, 'Your care team has sent your pen. Open your dashboard for your plan.'));
      touchProfile(store, release.memberId, at);
      resultId = release.id;
      break;
    }

    case 'releaseDelivered': {
      const release = store.penReleases[command.releaseId];
      if (!release || release.memberId !== command.memberId) fail('NOT_FOUND', 'Release not found');
      if (release.status !== 'SENT') fail('PRECONDITION', 'Mark this pen as sent first');
      if (release.deliveredAt) fail('CONFLICT', 'This pen is already marked as delivered');
      Object.assign(release, { deliveredAt: at, deliveredBy: actor.uid });
      targets.push(release.id);
      touchProfile(store, release.memberId, at);
      resultId = release.id;
      break;
    }

    case 'penReceived': {
      const release = store.penReleases[command.releaseId];
      if (!release || release.memberId !== actor.uid) fail('NOT_FOUND', 'Release not found');
      if (release.status !== 'SENT') fail('PRECONDITION', 'This pen has not been sent yet');
      if (release.memberConfirmedAt) fail('CONFLICT', 'You have already confirmed this pen');
      release.memberConfirmedAt = at;
      if (!release.deliveredAt) Object.assign(release, { deliveredAt: at, deliveredBy: actor.uid });
      targets.push(release.id);
      touchProfile(store, release.memberId, at);
      resultId = release.id;
      break;
    }

    case 'adherence': {
      const approval = store.approvedTreatments[command.approvalId];
      if (!approval || approval.memberId !== actor.uid) fail('NOT_FOUND', 'Treatment plan not found');
      if (!isApprovalCurrent(approval, today)) fail('PRECONDITION', 'This treatment plan is not currently active');
      const regimen = Object.values(store.regimens).find((r) => r.approvalId === approval.id && r.active);
      if (!regimen) fail('PRECONDITION', 'No active regimen for this plan');
      if (command.dueDate > today) fail('INVALID', 'You can only record doses that are due');
      if (!isScheduledOn(regimen, command.dueDate)) fail('INVALID', 'No dose is scheduled for that date');
      const existing = Object.values(store.adherenceEvents).filter(
        (e) => e.approvalId === approval.id && e.dueDate === command.dueDate,
      );
      if (existing.some((e) => e.action === 'TAKEN' || e.action === 'MISSED')) {
        fail('CONFLICT', 'This dose has already been recorded');
      }
      let snoozeUntil: string | undefined;
      if (command.action === 'SNOOZED') {
        const m = command.snoozeMinutes;
        if (m === undefined || m < 15 || m > 120) fail('INVALID', 'Snooze must be between 15 and 120 minutes');
        snoozeUntil = new Date(ctx.now.getTime() + m * 60_000).toISOString();
      } else if (command.snoozeMinutes !== undefined) {
        fail('INVALID', 'Snooze minutes only apply to a snooze');
      }
      const eid = ctx.newId('adh');
      store.adherenceEvents[eid] = {
        id: eid,
        memberId: actor.uid,
        approvalId: approval.id,
        regimenId: regimen.id,
        dueDate: command.dueDate,
        action: command.action,
        snoozeUntil,
        recordedAt: at,
      };
      targets.push(eid);
      resultId = eid;
      break;
    }

    case 'notificationTime': {
      const reminder = store.reminders[command.reminderId];
      if (!reminder || reminder.memberId !== actor.uid) fail('NOT_FOUND', 'Reminder not found');
      if (!reminder.active) fail('PRECONDITION', 'This reminder is no longer active');
      reminder.time = command.time;
      reminder.updatedAt = at;
      targets.push(reminder.id);
      resultId = reminder.id;
      break;
    }

    case 'measurement': {
      requireMember(store, actor.uid);
      const m = command.measurement;
      if (m.kind === 'BLOOD_PRESSURE' && m.value2 >= m.value) fail('INVALID', 'Diastolic must be lower than systolic');
      if (m.unit !== MEASUREMENT_UNITS[m.kind]) fail('INVALID', 'Unit does not match measurement');
      const mid = ctx.newId('meas');
      store.measurements[mid] = {
        id: mid,
        memberId: actor.uid,
        kind: m.kind,
        value: m.value,
        value2: m.kind === 'BLOOD_PRESSURE' ? m.value2 : undefined,
        unit: m.unit,
        recordedAt: at,
        source: 'MEMBER',
      };
      targets.push(mid);
      resultId = mid;
      break;
    }

    case 'deliveryAddress': {
      const member = requireMember(store, actor.uid);
      member.deliveryAddress = command.address;
      member.updatedAt = at;
      const profile = store.operationalProfiles[member.id];
      if (profile) profile.hasDeliveryAddress = true;
      targets.push(member.id);
      resultId = member.id;
      break;
    }

    case 'checkout': {
      const treatment = store.treatments[command.treatmentId];
      if (!treatment) fail('NOT_FOUND', 'Treatment not found');
      resultId = placeOrder(store, ctx, actor.uid, treatment, command.quantity, command.address, today, targets);
      break;
    }

    case 'message': {
      if (actor.role !== 'MEMBER' && !command.memberId) fail('INVALID', 'Choose a member to message');
      let thread: MessageThread;
      if (command.threadId) {
        const existing = store.messageThreads[command.threadId];
        if (!existing) fail('NOT_FOUND', 'Conversation not found');
        thread = existing;
      } else {
        const topic = command.topic ?? 'GENERAL';
        const target = actor.role === 'MEMBER' ? actor.uid : command.memberId;
        if (!target) fail('INVALID', 'Choose a member to message');
        requireMember(store, target);
        thread = openThread(store, ctx, target, topic, command.subject ?? '');
      }
      if (actor.role === 'MEMBER' && thread.memberId !== actor.uid) fail('NOT_FOUND', 'Conversation not found');
      if (actor.role !== 'MEMBER' && command.memberId && command.memberId !== thread.memberId) {
        fail('INVALID', 'Conversation does not belong to this member');
      }
      if (actor.role === 'CLINICIAN') requireAssignedClinician(store, actor, thread.memberId);
      if ((actor.role === 'OPERATIONS' || actor.role === 'SUPER_ADMIN') && !OPERATIONS_TOPICS.includes(thread.topic)) {
        fail('FORBIDDEN', 'Operations can only handle general and order or delivery messages');
      }
      targets.push(thread.id, postMessage(store, ctx, actor, thread, command.body));
      if (actor.role !== 'MEMBER') {
        targets.push(notify(store, ctx, thread.memberId, 'MESSAGE', 'New message from your care team', 'Open your messages to read it.'));
      }
      refreshOpenRequestCount(store, thread.memberId);
      touchProfile(store, thread.memberId, at);
      resultId = thread.id;
      break;
    }

    case 'note': {
      requireAssignedClinician(store, actor, command.memberId);
      const nid = ctx.newId('note');
      store.clinicalNotes[nid] = { id: nid, memberId: command.memberId, clinicianId: actor.uid, body: command.body, createdAt: at };
      targets.push(nid);
      resultId = nid;
      break;
    }

    case 'logCall': {
      requireAssignedClinician(store, actor, command.memberId);
      requireMember(store, command.memberId);
      const callId = ctx.newId('call');
      store.phoneCalls[callId] = { id: callId, memberId: command.memberId, clinicianId: actor.uid, outcome: command.outcome, calledAt: at };
      targets.push(callId);
      refreshOpenRequestCount(store, command.memberId);
      touchProfile(store, command.memberId, at);
      resultId = callId;
      break;
    }

    case 'prickListLeave': {
      const entry = store.prickList[command.entryId];
      if (!entry) fail('NOT_FOUND', 'That person is no longer on the list');
      store.prickList[command.entryId] = { ...entry, status: 'OUT', updatedAt: at };
      targets.push(command.entryId);
      resultId = command.entryId;
      break;
    }

    case 'hormoneBloods': {
      const profile = store.operationalProfiles[command.memberId];
      if (!profile?.hormoneBloods) fail('NOT_FOUND', 'This member has no bloods to arrange');
      profile.hormoneBloods = { ...profile.hormoneBloods, status: command.status, updatedAt: at };
      targets.push(command.memberId);
      resultId = command.memberId;
      break;
    }

    case 'summonsStatus': {
      const summons = store.royalSummons[command.summonsId];
      if (!summons) fail('NOT_FOUND', 'That summons no longer exists');
      store.royalSummons[command.summonsId] = { ...summons, status: command.status, updatedAt: at, ...(command.status === 'PHONED' ? { phonedAt: at } : {}) };
      targets.push(command.summonsId);
      resultId = command.summonsId;
      break;
    }

    case 'tipStart': {
      const member = requireMember(store, actor.uid);
      const jid = tipJourneyId(member.id);
      const existing = store.tipJourneys[jid];
      if (existing && Object.values(store.tipScores).some((x) => x.memberId === member.id)) {
        fail('CONFLICT', 'Your Just the Tip has already started');
      }
      // Their screening fills these properly later; until then the owners need a name and a number.
      if (!member.onboardedAt) {
        Object.assign(member, { firstName: command.firstName, lastName: command.lastName || member.lastName, phone: command.phone, updatedAt: at });
      } else if (!member.phone) {
        Object.assign(member, { phone: command.phone, updatedAt: at });
      }
      targets.push(member.id);
      for (const type of ['PRIVACY', 'TERMS', 'HEALTH_DATA'] as const) {
        const cid = `${member.id}_${type}`;
        if (store.consents[cid]?.granted && !store.consents[cid]?.withdrawnAt) continue;
        store.consents[cid] = { id: cid, memberId: member.id, type, granted: true, version: CONSENT_VERSION, recordedAt: at };
        targets.push(cid);
      }
      store.tipJourneys[jid] = existing ? { ...existing, goal: command.goal, updatedAt: at } : { id: jid, memberId: member.id, goal: command.goal, startedAt: at, updatedAt: at };
      targets.push(jid);
      touchProfile(store, member.id, at);
      resultId = jid;
      break;
    }

    case 'tipScore': {
      const member = requireMember(store, actor.uid);
      const journey = journeyOf(store, member.id);
      if (!journey) fail('PRECONDITION', 'Start Just the Tip first');
      const spec = TIP_GOAL_SPECS[journey.goal];
      if (command.kind === 'BASELINE' && journey.callDoneAt) fail('CONFLICT', 'Your Prick Score is locked in once you have had your Pillow Talk');
      if (command.kind === 'PROOF' && !journey.planSentAt) fail('PRECONDITION', 'Proof in the Prick opens once your Prick Plan is in');
      const ratings: Record<string, number> = {};
      for (const r of spec.ratings) {
        const v = command.ratings[r.id];
        if (v === undefined) fail('INVALID', `Rate your ${r.label.toLowerCase()}`);
        ratings[r.id] = v;
      }
      const measures: Record<string, number> = {};
      for (const m of spec.measures) {
        const v = command.measures[m.id];
        if (v === undefined) {
          if (!m.optional) fail('INVALID', `Add your ${m.label.toLowerCase()}`);
          continue;
        }
        if (v < m.min || v > m.max) fail('INVALID', `Check your ${m.label.toLowerCase()}: ${m.min} to ${m.max} ${m.unit}`);
        measures[m.id] = Math.round(v * 10) / 10;
      }
      const photos: { angle: string; documentId: string }[] = [];
      for (const p of spec.photos) {
        const sent = command.photos.find((x) => x.angle === p.id);
        if (!sent) {
          if (!p.optional) fail('INVALID', `Add your ${p.label.toLowerCase()} photo`);
          continue;
        }
        const doc = store.documents[sent.documentId];
        if (!doc || doc.memberId !== member.id || doc.category !== 'PROGRESS_PHOTO' || doc.scanStatus !== 'CLEAN') fail('INVALID', `Upload your ${p.label.toLowerCase()} photo again`);
        photos.push({ angle: p.id, documentId: doc.id });
      }
      const sid = ctx.newId('tsc');
      store.tipScores[sid] = {
        id: sid,
        memberId: member.id,
        journeyId: journey.id,
        kind: command.kind,
        goal: journey.goal,
        ratings,
        measures,
        photos,
        score: scoreFrom(journey.goal, ratings),
        createdAt: at,
      };
      store.tipJourneys[journey.id] = { ...journey, updatedAt: at };
      targets.push(sid, journey.id);
      touchProfile(store, member.id, at);
      resultId = sid;
      break;
    }

    case 'tipBook': {
      const member = requireMember(store, actor.uid);
      const journey = journeyOf(store, member.id);
      if (!journey) fail('PRECONDITION', 'Start Just the Tip first');
      if (!Object.values(store.tipScores).some((x) => x.memberId === member.id && x.kind === 'BASELINE')) fail('PRECONDITION', 'Send your Prick Score first, so your owner can read it before the call');
      if (journey.callDoneAt) fail('CONFLICT', 'You have already had your Pillow Talk');
      const slot = store.pillowSlots[command.slotId];
      if (!slot || slot.removedAt) fail('NOT_FOUND', 'That time has gone. Pick another one.');
      if (slot.memberId && slot.memberId !== member.id) fail('CONFLICT', 'Someone just took that time. Pick another one.');
      if (slot.startsAt <= new Date(ctx.now.getTime() + 60 * 60 * 1000).toISOString()) fail('PRECONDITION', 'That time is too soon. Pick one at least an hour away.');
      // Moving to a new time frees the old one for someone else.
      if (journey.slotId && journey.slotId !== slot.id) {
        const old = store.pillowSlots[journey.slotId];
        if (old && old.memberId === member.id) {
          const { memberId: _m, bookedAt: _b, ...free } = old;
          store.pillowSlots[old.id] = free;
          targets.push(old.id);
        }
      }
      store.pillowSlots[slot.id] = { ...slot, memberId: member.id, bookedAt: at };
      store.tipJourneys[journey.id] = { ...journey, ownerId: slot.ownerId, ownerName: slot.ownerName, slotId: slot.id, callAt: slot.startsAt, updatedAt: at };
      targets.push(slot.id, journey.id);
      touchProfile(store, member.id, at);
      resultId = slot.id;
      break;
    }

    case 'tipPaid':
    case 'tipCallDone': {
      if (actor.role === 'CLINICIAN') requireAssignedClinician(store, actor, command.memberId);
      const journey = journeyOf(store, command.memberId);
      if (!journey) fail('NOT_FOUND', 'They have not started Just the Tip');
      if (command.type === 'tipPaid') {
        if (journey.paidAt) fail('CONFLICT', 'Already marked as paid');
        store.tipJourneys[journey.id] = { ...journey, paidAt: at, updatedAt: at };
      } else {
        if (!journey.slotId) fail('PRECONDITION', 'They have not booked their Pillow Talk yet');
        if (journey.callDoneAt) fail('CONFLICT', 'Already marked as done');
        store.tipJourneys[journey.id] = { ...journey, callDoneAt: at, updatedAt: at };
      }
      targets.push(journey.id);
      resultId = journey.id;
      break;
    }

    case 'tipPlan': {
      if (actor.role === 'CLINICIAN') requireAssignedClinician(store, actor, command.memberId);
      const journey = journeyOf(store, command.memberId);
      if (!journey) fail('NOT_FOUND', 'They have not started Just the Tip');
      if (!journey.slotId) fail('PRECONDITION', 'Their plan comes after their Pillow Talk');
      for (const tid of command.treatmentIds) if (!store.treatments[tid]) fail('INVALID', 'Pick pens from the range');
      const pid = prickPlanId(command.memberId);
      const existing = store.prickPlans[pid];
      const owner = store.users[actor.uid];
      const ownerName = owner?.displayName || journey.ownerName || 'PRICK';
      const { type: _t, memberId: _m, ...draft } = command;
      store.prickPlans[pid] = {
        id: pid,
        memberId: command.memberId,
        journeyId: journey.id,
        ownerId: actor.uid,
        ownerName,
        ...draft,
        sentAt: existing?.sentAt ?? at,
        updatedAt: at,
      };
      store.tipJourneys[journey.id] = { ...journey, callDoneAt: journey.callDoneAt ?? at, planSentAt: journey.planSentAt ?? at, updatedAt: at };
      const nid = ctx.newId('ntf');
      store.notifications[nid] = {
        id: nid,
        memberId: command.memberId,
        kind: 'GENERAL',
        title: existing ? 'Your Prick Plan was updated' : 'Your Prick Plan is in',
        body: `${ownerName} has written up your Prick Plan. It is in your account.`,
        read: false,
        createdAt: at,
      };
      targets.push(pid, journey.id, nid);
      resultId = pid;
      break;
    }

    case 'slotsAdd': {
      const owner = store.users[actor.uid];
      const ownerName = owner?.displayName?.trim() || 'A PRICK owner';
      const soon = new Date(ctx.now.getTime() + 60 * 60 * 1000).toISOString();
      let added = 0;
      for (const time of command.times) {
        const startsAt = slotStartsAt(command.date, time);
        if (startsAt <= soon) continue;
        const sid = slotId(actor.uid, startsAt);
        if (store.pillowSlots[sid] && !store.pillowSlots[sid].removedAt) continue;
        store.pillowSlots[sid] = { id: sid, ownerId: actor.uid, ownerName, startsAt, createdAt: at };
        targets.push(sid);
        added++;
      }
      if (!added) fail('INVALID', 'Those times are already in, or have passed');
      resultId = targets[0];
      break;
    }

    case 'slotRemove': {
      const slot = store.pillowSlots[command.slotId];
      if (!slot || slot.removedAt) fail('NOT_FOUND', 'That time has already gone');
      if (slot.ownerId !== actor.uid && actor.role !== 'SUPER_ADMIN') fail('FORBIDDEN', 'You can only remove your own times');
      if (slot.memberId) fail('PRECONDITION', 'Someone has booked this time. Ask them to move it first.');
      store.pillowSlots[slot.id] = { ...slot, removedAt: at };
      targets.push(slot.id);
      resultId = slot.id;
      break;
    }

    case 'nutrition': {
      requireAssignedClinician(store, actor, command.memberId);
      requireMember(store, command.memberId);
      store.nutritionProfiles[command.memberId] = {
        id: command.memberId,
        memberId: command.memberId,
        calorieTarget: command.calorieTarget,
        proteinTargetG: command.proteinTargetG,
        carbTargetG: command.carbTargetG,
        fatTargetG: command.fatTargetG,
        notes: command.notes,
        updatedBy: actor.uid,
        updatedAt: at,
      };
      targets.push(command.memberId);
      resultId = command.memberId;
      break;
    }

    case 'checkin': {
      requireOnboarded(store, actor.uid);
      resultId = recordCheckIn(store, ctx, actor, command, undefined, targets);
      break;
    }

    case 'followup': {
      requireMember(store, command.memberId);
      if (actor.role === 'CLINICIAN') requireAssignedClinician(store, actor, command.memberId);
      if (command.action === 'schedule') {
        if (command.dueDate < today) fail('INVALID', 'Follow-up date cannot be in the past');
        if (command.approvalId) {
          const approval = store.approvedTreatments[command.approvalId];
          if (!approval || approval.memberId !== command.memberId) fail('NOT_FOUND', 'Treatment plan not found');
        }
        const fid = ctx.newId('fu');
        store.followUps[fid] = {
          id: fid,
          memberId: command.memberId,
          approvalId: command.approvalId,
          dueDate: command.dueDate,
          reason: command.reason,
          status: 'SCHEDULED',
          createdBy: actor.uid,
          createdAt: at,
        };
        targets.push(fid);
        resultId = fid;
      } else {
        if (actor.role !== 'CLINICIAN') fail('FORBIDDEN', 'Only the assigned clinician can complete a clinical follow-up');
        const followUp = store.followUps[command.followUpId];
        if (!followUp || followUp.memberId !== command.memberId) fail('NOT_FOUND', 'Follow-up not found');
        if (followUp.status === 'COMPLETED') fail('CONFLICT', 'Follow-up already completed');
        followUp.status = 'COMPLETED';
        followUp.completedBy = actor.uid;
        followUp.completedAt = at;
        followUp.outcome = command.outcome;
        targets.push(followUp.id);
        // A renewal held for this follow-up can go ahead again.
        for (const repeat of Object.values(store.repeatDeliveries)) {
          if (repeat.holdFollowUpId !== followUp.id) continue;
          delete repeat.holdFollowUpId;
          repeat.updatedAt = at;
          targets.push(repeat.id);
          targets.push(
            notify(store, ctx, repeat.memberId, 'DECISION', 'Your clinician has reviewed your check-in', 'Open your plan to send your next pen.'),
          );
        }
        resultId = followUp.id;
      }
      break;
    }

    case 'catalogue': {
      const treatment = store.treatments[command.treatmentId];
      if (!treatment) fail('NOT_FOUND', 'Treatment not found');
      const next: Treatment = {
        ...treatment,
        ...command.changes,
        administration: { ...treatment.administration, ...command.changes.administration },
        updatedAt: at,
      };
      if (next.purchasable) {
        if (next.regulatoryStatus !== 'VERIFIED') fail('PRECONDITION', 'Only regulatorily verified treatments can be purchasable');
        if (!isNontrivialReference(next.regulatoryReference)) fail('PRECONDITION', 'A valid registration reference is required to make this purchasable');
        if (!next.active) fail('PRECONDITION', 'Inactive treatments cannot be purchasable');
      }
      store.treatments[treatment.id] = next;
      targets.push(treatment.id);
      resultId = treatment.id;
      break;
    }

    case 'catalogueCreate': {
      if (Object.values(store.treatments).some((t) => t.slug === command.slug)) fail('CONFLICT', 'A pathway with this slug already exists');
      if (store.inventory[command.inventorySku]) fail('CONFLICT', 'This SKU already exists');
      const tid = ctx.newId('trt');
      store.treatments[tid] = {
        id: tid,
        slug: command.slug,
        name: command.name,
        summary: command.summary,
        clinicalDescription: '',
        category: command.category,
        outcomes: [],
        requiresPrescription: true,
        requiresClinicianApproval: true,
        regulatoryStatus: 'UNCONFIRMED',
        regulatoryReference: '',
        active: false,
        public: false,
        purchasable: false,
        priceCents: 0,
        currency: 'ZAR',
        billing: 'ONE_OFF',
        supplyDays: 28,
        unitsPerPack: 1,
        administration: { device: 'PEN', route: 'Subcutaneous', instructions: '' },
        requiredAssessment: true,
        requiredLabs: [],
        followUpDays: 28,
        inventorySku: command.inventorySku,
        demoFictional: ctx.mode === 'demo',
        createdAt: at,
        updatedAt: at,
      };
      store.inventory[command.inventorySku] = {
        id: command.inventorySku,
        sku: command.inventorySku,
        treatmentId: tid,
        onHand: 0,
        reserved: 0,
        updatedAt: at,
      };
      targets.push(tid, command.inventorySku);
      resultId = tid;
      break;
    }

    case 'stockAdjust': {
      const stock = store.inventory[command.sku];
      if (!stock) fail('NOT_FOUND', 'SKU not found');
      if (command.onHand < stock.reserved) fail('INVALID', `On-hand stock cannot be below the ${stock.reserved} units reserved for orders`);
      stock.onHand = command.onHand;
      stock.updatedAt = at;
      targets.push(stock.id);
      resultId = stock.id;
      break;
    }

    case 'withdrawConsent': {
      const cid = `${actor.uid}_${command.consentType}`;
      const consent = store.consents[cid];
      if (!consent || !consent.granted || consent.withdrawnAt) fail('PRECONDITION', 'There is no active consent of this type to withdraw');
      consent.granted = false;
      consent.withdrawnAt = at;
      const required = (REQUIRED_CONSENTS as readonly string[]).includes(command.consentType);
      const profile = store.operationalProfiles[actor.uid];
      if (profile && required) profile.consentWithdrawn = true;
      targets.push(
        consent.id,
        notify(
          store,
          ctx,
          actor.uid,
          'CONSENT',
          'Your care team has been notified',
          required
            ? 'You withdrew a consent the service relies on. Your care team will contact you about what this means for your care.'
            : 'Your preference has been updated.',
        ),
      );
      touchProfile(store, actor.uid, at);
      resultId = consent.id;
      break;
    }

    case 'orderStatus': {
      const order = store.orders[command.orderId];
      if (!order || order.memberId !== command.memberId) fail('NOT_FOUND', 'Order not found');
      const allowed = ORDER_TRANSITIONS[order.status][command.status];
      if (!allowed) fail('CONFLICT', `An order cannot move from ${order.status} to ${command.status}`);
      if (!allowed.includes(actor.role)) fail('FORBIDDEN', `Role ${actor.role} cannot move an order to ${command.status}`);
      if (command.status === 'CANCELLED' && order.status === 'PAID' && !order.simulated) {
        fail('PRECONDITION', 'Paid orders need a refund, and refunds are not integrated yet');
      }
      const item = Object.values(store.orderItems).find((i) => i.orderId === order.id);
      const stock = item && store.inventory[item.sku];
      if (command.status === 'CANCELLED') {
        if (stock) {
          stock.reserved = Math.max(0, stock.reserved - order.quantity);
          stock.updatedAt = at;
          targets.push(stock.id);
        }
        const approval = order.approvalId ? store.approvedTreatments[order.approvalId] : undefined;
        if (approval) {
          approval.remainingQuantity = Math.min(approval.approvedQuantity, approval.remainingQuantity + order.quantity);
          targets.push(approval.id);
        }
        for (const p of Object.values(store.payments)) {
          if (p.orderId === order.id) {
            p.status = 'VOID';
            p.updatedAt = at;
            targets.push(p.id);
          }
        }
      }
      if (command.status === 'DISPENSED') {
        if (!stock) fail('PRECONDITION', 'No inventory record for this order');
        stock.onHand -= order.quantity;
        stock.reserved = Math.max(0, stock.reserved - order.quantity);
        stock.updatedAt = at;
        const sid = `shp_${order.id}`;
        store.shipments[sid] = { id: sid, orderId: order.id, memberId: order.memberId, status: 'READY', deliveryAddress: order.deliveryAddress, updatedAt: at };
        targets.push(stock.id, sid);
      }
      if (command.status === 'SHIPPED' || command.status === 'DELIVERED') {
        const shipment = store.shipments[`shp_${order.id}`];
        if (!shipment) fail('PRECONDITION', 'Shipment record missing');
        shipment.status = command.status === 'SHIPPED' ? 'IN_TRANSIT' : 'DELIVERED';
        if (command.courierReference) shipment.courierReference = command.courierReference;
        shipment.updatedAt = at;
        targets.push(shipment.id);
      }
      order.status = command.status;
      order.updatedAt = at;
      order.statusHistory.push({ status: command.status, at, by: actor.uid });
      targets.push(order.id);
      const labels: Partial<Record<OrderStatus, string>> = {
        CANCELLED: 'Your order was cancelled',
        DISPENSED: 'Your order has been dispensed',
        SHIPPED: 'Your order is on its way',
        DELIVERED: 'Your order was delivered',
      };
      const label = labels[command.status];
      if (label) targets.push(notify(store, ctx, order.memberId, 'ORDER', label, 'Open your orders for details.'));
      resultId = order.id;
      break;
    }

    case 'repeat': {
      requireOnboarded(store, actor.uid);
      if (command.action === 'start') {
        const treatment = store.treatments[command.treatmentId];
        if (!treatment) fail('NOT_FOUND', 'Treatment not found');
        const approval = currentApproval(store, actor.uid, treatment.id, today);
        if (!approval) fail('PRECONDITION', PURCHASE_BLOCK_MESSAGES.APPROVAL_REQUIRED);
        if (approval.remainingQuantity < 1) fail('PRECONDITION', 'You have no approved packs left. Your clinician will review your plan.');
        const existing = Object.values(store.repeatDeliveries).some(
          (r) => r.memberId === actor.uid && r.treatmentId === treatment.id && (r.status === 'ACTIVE' || r.status === 'PAUSED'),
        );
        if (existing) fail('CONFLICT', `${treatment.name} is already on repeat`);
        const runsOut = lastSupplyEnds(store, actor.uid, treatment);
        if (!runsOut) fail('PRECONDITION', 'Order your first pen, then put it on repeat');
        const nextShipDate = runsOut < today ? addDays(today, RENEWAL_LEAD_DAYS) : runsOut;
        const rid = ctx.newId('rpt');
        store.repeatDeliveries[rid] = {
          id: rid,
          memberId: actor.uid,
          treatmentId: treatment.id,
          approvalId: approval.id,
          status: 'ACTIVE',
          intervalDays: treatment.supplyDays,
          nextShipDate,
          checkInOpensOn: addDays(nextShipDate, -RENEWAL_LEAD_DAYS),
          renewals: 0,
          createdAt: at,
          updatedAt: at,
        };
        targets.push(rid);
        resultId = rid;
        break;
      }

      const repeat = requireRepeat(store, actor.uid, command.repeatId);
      const treatment = store.treatments[repeat.treatmentId];
      targets.push(repeat.id);
      resultId = repeat.id;
      repeat.updatedAt = at;
      switch (command.action) {
        case 'pause':
          if (repeat.status !== 'ACTIVE') fail('CONFLICT', 'Only an active repeat can be paused');
          repeat.status = 'PAUSED';
          break;
        case 'resume':
          if (repeat.status !== 'PAUSED') fail('CONFLICT', 'Only a paused repeat can be resumed');
          repeat.status = 'ACTIVE';
          // A window that passed while paused reopens now, never in the past.
          if (repeat.checkInOpensOn < today) {
            repeat.nextShipDate = addDays(today, RENEWAL_LEAD_DAYS);
            repeat.checkInOpensOn = today;
          }
          break;
        case 'skip':
          if (repeat.status !== 'ACTIVE') fail('CONFLICT', 'Only an active repeat can skip a delivery');
          repeat.nextShipDate = addDays(repeat.nextShipDate, repeat.intervalDays);
          repeat.checkInOpensOn = addDays(repeat.nextShipDate, -RENEWAL_LEAD_DAYS);
          break;
        case 'cancel':
          if (repeat.status === 'CANCELLED' || repeat.status === 'ENDED') fail('CONFLICT', 'This repeat has already stopped');
          repeat.status = 'CANCELLED';
          repeat.cancelReason = command.reason;
          break;
        case 'renew': {
          if (repeat.status !== 'ACTIVE') fail('PRECONDITION', 'This repeat is not active');
          if (repeat.holdFollowUpId) fail('PRECONDITION', 'Your clinician is reviewing your last check-in first');
          if (today < repeat.checkInOpensOn) fail('PRECONDITION', `Your renewal check-in opens on ${repeat.checkInOpensOn}`);
          const { mood, energy, sideEffects, needSupport, notes } = command;
          recordCheckIn(store, ctx, actor, { mood, energy, sideEffects, needSupport, notes }, repeat.id, targets);
          if (sideEffects || needSupport) {
            // Nothing ships until the clinician has looked at this check-in.
            const fid = ctx.newId('fu');
            store.followUps[fid] = {
              id: fid,
              memberId: actor.uid,
              approvalId: repeat.approvalId,
              dueDate: today,
              reason: `Renewal check-in for ${treatment.name} flagged ${sideEffects ? 'side effects' : 'a support request'}. Next pen is on hold.`,
              status: 'SCHEDULED',
              createdBy: actor.uid,
              createdAt: at,
            };
            repeat.holdFollowUpId = fid;
            targets.push(fid);
            break;
          }
          placeOrder(store, ctx, actor.uid, treatment, 1, undefined, today, targets);
          repeat.renewals += 1;
          repeat.nextShipDate = addDays(repeat.nextShipDate < today ? today : repeat.nextShipDate, repeat.intervalDays);
          repeat.checkInOpensOn = addDays(repeat.nextShipDate, -RENEWAL_LEAD_DAYS);
          const approval = store.approvedTreatments[repeat.approvalId];
          if (approval && approval.remainingQuantity < 1) {
            // Last approved pack: the clinician reviews the plan before it runs out.
            repeat.status = 'ENDED';
            repeat.endedReason = 'LAST_PACK';
            const fid = ctx.newId('fu');
            store.followUps[fid] = {
              id: fid,
              memberId: actor.uid,
              approvalId: repeat.approvalId,
              dueDate: repeat.checkInOpensOn,
              reason: `Last approved pack of ${treatment.name} has shipped. Review the plan before it runs out.`,
              status: 'SCHEDULED',
              createdBy: actor.uid,
              createdAt: at,
            };
            targets.push(fid);
            targets.push(
              notify(store, ctx, actor.uid, 'GENERAL', 'That was your last approved pack', 'Your clinician will review your plan before this pen runs out.'),
            );
          }
          break;
        }
      }
      break;
    }

    case 'screeningDraft': {
      const member = requireMember(store, actor.uid);
      if (member.onboardedAt) fail('CONFLICT', 'Your screening is already submitted');
      store.screeningDrafts[member.id] = {
        id: member.id,
        memberId: member.id,
        status: 'IN_PROGRESS',
        step: command.step,
        answers: command.answers,
        updatedAt: at,
      };
      targets.push(member.id);
      resultId = member.id;
      break;
    }

    case 'readNotification': {
      const n = store.notifications[command.notificationId];
      if (!n || n.memberId !== actor.uid) fail('NOT_FOUND', 'Notification not found');
      n.read = true;
      targets.push(n.id);
      resultId = n.id;
      break;
    }
  }

  const auditEventId = ctx.newId('aud');
  const event: AuditEvent = {
    id: auditEventId,
    actorId: actor.uid,
    actorRole: actor.role,
    action: command.type,
    memberId,
    targets: [...new Set(targets)],
    at,
  };
  if (event.memberId === undefined) delete event.memberId;
  store.auditEvents[auditEventId] = event;
  return { store, resultId, auditEventId };
}

/** Records that differ between two stores, for transactional persistence. */
export function diffStores(before: Store, after: Store): { collection: keyof Store; id: string; data: unknown }[] {
  const changes: { collection: keyof Store; id: string; data: unknown }[] = [];
  for (const collection of Object.keys(after) as (keyof Store)[]) {
    const prev = before[collection] as Record<string, unknown>;
    const next = after[collection] as Record<string, unknown>;
    for (const [rid, data] of Object.entries(next)) {
      if (JSON.stringify(prev[rid]) !== JSON.stringify(data)) changes.push({ collection, id: rid, data });
    }
    for (const rid of Object.keys(prev)) {
      if (!(rid in next)) throw new Error(`Domain commands never delete records (${collection}/${rid})`);
    }
  }
  return changes;
}

/** Strip `undefined` values so records are valid Firestore documents. */
export function toFirestoreData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
