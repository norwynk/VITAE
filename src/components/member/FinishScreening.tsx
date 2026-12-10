'use client';
import Link from 'next/link';
import { useState } from 'react';
import { type IntakeAnswers, NONE, intakeQuestion, isRepeatRoute, knownAnswers, medsText, validateIntake, screeningPath } from '@/domain/intake';
import { MENOPAUSE_STAGES, SA_PROVINCES } from '@/domain/model';
import { IntakeReview } from '../screening/IntakeReview';
import { clearPendingRequest, savePendingRequest, useScreening } from '@/hooks/useScreening';
import type { Address } from '@/domain/model';
import { PENDING_REQUEST_STATUSES } from '@/domain/model';
import { groupsFor } from '@/domain/penQuestions';
import { penBrand } from '@/brand/pens';
import { worldStyle } from '../brand/worldStyle';
import { Notice, formValues } from '../ui';
import { useWorkspace } from '../workspace-context';

const s = (a: IntakeAnswers, id: string) => (typeof a[id] === 'string' ? (a[id] as string) : '');
const list = (a: IntakeAnswers, id: string) => (Array.isArray(a[id]) ? (a[id] as string[]).filter((x) => x !== NONE) : []);

const MENOPAUSE: Record<string, (typeof MENOPAUSE_STAGES)[number]> = {
  'Before menopause': 'PRE',
  Perimenopause: 'PERI',
  'After menopause': 'POST',
  'Not sure': 'PREFER_NOT_TO_SAY',
  'Prefer not to say': 'PREFER_NOT_TO_SAY',
};
const ACTIVITY = { 'Mostly sitting': 'SEDENTARY', Light: 'LIGHT', Moderate: 'MODERATE', 'Very active': 'ACTIVE' } as const;

/** One-line diet summary for the lifestyle record. */
function diet(a: IntakeAnswers) {
  const parts = [
    ['Greens', 'dietVeg'],
    ['Fast food', 'dietFastFood'],
    ['Fried', 'dietFried'],
    ['Grains', 'dietGrains'],
    ['Sugar', 'dietSugar'],
  ]
    .filter(([, id]) => s(a, id))
    .map(([label, id]) => `${label}: ${s(a, id).toLowerCase()}`);
  return parts.join('; ').slice(0, 500);
}

/**
 * Last step, once they have an account: surname, ID, mobile and consent.
 * The questionnaire answers come from this device and are sent together.
 * Someone already onboarded (updating their answers) just checks and sends.
 */
export function FinishScreening({ again = false }: { again?: boolean }) {
  const { run, busy, workspace } = useWorkspace();
  const [sending, setSending] = useState(false);
  const me = workspace.store.members[workspace.actor.uid];
  const needsAddress = !me?.deliveryAddress;
  const { state, done } = useScreening();
  const [idType, setIdType] = useState<'SA_ID' | 'PASSPORT'>('SA_ID');
  const [problem, setProblem] = useState<{ text: string; stop?: string } | null>(null);
  const a = state.answers;
  const female = s(a, 'sex') === 'Female';
  const repeat = isRepeatRoute(a);
  const pens = 'Your clinician has it from here.';
  // The pen they chose at the end of the screening: requested in the same tap.
  const penSlug = repeat ? undefined : state.pens?.[0];
  const treatment = Object.values(workspace.store.treatments).find((t) => t.slug === penSlug && t.active && t.public);
  const alreadyAsked = Boolean(
    treatment &&
      Object.values(workspace.store.treatmentRequests).some((r) => r.memberId === workspace.actor.uid && r.treatmentId === treatment.id && PENDING_REQUEST_STATUSES.includes(r.status)),
  );
  const penAnswerList = () => {
    if (!treatment) return [];
    const ids = new Set(groupsFor([treatment]).flatMap((g) => g.questions.map((q) => q.id)));
    return Object.entries(state.penAnswers)
      .filter(([id, answer]) => ids.has(id) && answer)
      .map(([questionId, answer]) => ({ questionId, answer }));
  };
  // After the screening lands: the address, then the pen request. A request that fails is kept so the account can send it.
  const afterSend = async (address: Address | null) => {
    if (address) await run({ type: 'deliveryAddress', address }, 'Delivery address saved');
    if (treatment && !alreadyAsked) {
      const penAnswers = penAnswerList();
      const ok = await run(
        { type: 'request', treatmentId: treatment.id, reason: 'Recommended from my screening', penAnswers },
        `Your request for ${treatment.name} is in. A doctor will review it within 48 hours.`,
      );
      if (ok) clearPendingRequest();
      else savePendingRequest({ slug: treatment.slug, penAnswers: Object.fromEntries(penAnswers.map((p) => [p.questionId, p.answer])) });
    }
    done();
  };
  if (sending) {
    return (
      <div className="finish__sending" aria-live="polite">
        <p className="eyebrow">Sending</p>
        <h1 className="display finish__title">Sending your request…</h1>
        <p className="muted">Your screening{treatment ? `, your request for ${treatment.name}` : ''} and your delivery address. A few seconds.</p>
      </div>
    );
  }

  return (
    <form
      className="stack screening finish"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        for (const field of form.querySelectorAll<HTMLInputElement>('input, select')) {
          if (!field.checkValidity()) {
            field.reportValidity();
            return;
          }
        }
        setProblem(null);
        // Checked here exactly as the server checks it, so a gap is named and one tap away, never a dead end.
        const gap = validateIntake(knownAnswers(a), SA_PROVINCES);
        if (gap.problem) {
          setProblem({ text: gap.problem, stop: gap.questionId && intakeQuestion(gap.questionId)?.s.id });
          return;
        }
        const v = formValues(form);
        const address: Address | null = needsAddress
          ? {
              recipient: `${s(a, 'firstName')} ${again ? (me?.lastName ?? '') : v.lastName}`.trim(),
              line1: v.addrLine1,
              line2: v.addrLine2 || undefined,
              suburb: v.addrSuburb,
              city: v.addrCity,
              province: v.addrProvince as Address['province'],
              postalCode: v.addrPostal,
              phone: (again ? me?.phone : v.phone) ?? v.phone,
            }
          : null;
        setSending(true);
        const screening = {
          health: {
            conditions: list(a, 'conditions').slice(0, 30),
            medications: medsText(a.medications),
            allergies: list(a, 'allergies').join(', ') || NONE,
            pregnancyOrBreastfeeding: female && (s(a, 'pregnant') !== 'No' || s(a, 'breastfeeding') === 'Yes'),
            previousPeptideUse: s(a, 'previousPeptides') === 'Yes',
            notes: s(a, 'healthNotes'),
            ...(female
              ? {
                  reproductiveHealth: {
                    pregnant: s(a, 'pregnant') !== 'No',
                    breastfeeding: s(a, 'breastfeeding') === 'Yes',
                    planningPregnancy: s(a, 'planningPregnancy') === 'Yes',
                    contraception: s(a, 'contraception'),
                    menopauseStage: MENOPAUSE[s(a, 'menopauseStage')] ?? 'PREFER_NOT_TO_SAY',
                  },
                }
              : {}),
          },
          ...(repeat
            ? {}
            : {
                lifestyle: {
                  activityLevel: ACTIVITY[s(a, 'activity') as keyof typeof ACTIVITY] ?? 'LIGHT',
                  sleepHours: Number(s(a, 'sleepHours')),
                  smoking: s(a, 'smoking') === 'Yes',
                  alcoholUnitsPerWeek: s(a, 'alcohol') === 'None' ? 0 : Math.round(Number(s(a, 'alcoholUnits') || 0)),
                  diet: diet(a),
                },
              }),
          testingInterest: s(a, 'testingInterest') === 'Yes',
          intake: knownAnswers(a),
        };
        // The repeat-script route skips goals and lifestyle: it's about verifying an existing protocol.
        const goals = repeat
          ? { goals: ['Repeat an existing script'], motivation: s(a, 'protocol').slice(0, 1000) }
          : { goals: list(a, 'goals'), motivation: s(a, 'reason').slice(0, 1000) };
        if (again) {
          // Already a member: the new answers go to the clinician.
          const sent = await run(
            { type: 'rescreen', ...screening, ...(goals.goals.length ? { goals } : {}) },
            `Your new answers are in. ${pens}`,
          );
          if (!sent) {
            setSending(false);
            setProblem({ text: 'This didn’t send. Your answers are still saved on this device, so nothing is lost. Please try again in a minute.' });
            return;
          }
          await afterSend(address);
          return;
        }
        const ok = await run(
          {
            type: 'onboard',
            profile: {
              firstName: s(a, 'firstName'),
              lastName: v.lastName,
              dateOfBirth: s(a, 'dateOfBirth'),
              identity: { type: idType, number: v.idNumber.replace(/\s/g, '') },
              phone: v.phone,
              province: s(a, 'province') as (typeof SA_PROVINCES)[number],
              city: s(a, 'city'),
            },
            body: { heightCm: Number(s(a, 'heightCm')), weightKg: Number(s(a, 'weightKg')) },
            goals,
            ...screening,
            consents: {
              privacy: v.checked('consentPrivacy'),
              terms: v.checked('consentTerms'),
              healthData: v.checked('consentHealthData'),
              clinicalService: v.checked('consentClinical'),
              communications: v.checked('consentCommunications'),
              marketing: v.checked('consentMarketing'),
            },
          },
          `Your screening is in. ${pens}`,
        );
        if (!ok) {
          setSending(false);
          setProblem({ text: 'This didn’t send. Your answers are still saved on this device, so nothing is lost. Please try again in a minute.' });
          return;
        }
        await afterSend(address);
      }}
    >
      <div className="screening__head">
        <p className="eyebrow">Final stop</p>
        <h1 className="display finish__title">
          Nearly there{s(a, 'firstName') ? `, ${s(a, 'firstName')}` : ''}.
          <span className="serif-i">{again ? 'Your new answers are saved. Send them to your doctor.' : 'One last step, then your request goes to a doctor.'}</span>
        </h1>
      </div>
      {treatment && (
        <div className="finish__pen" style={worldStyle(penBrand(treatment).colours)}>
          <span>
            <span className="eyebrow">Your request</span>
            <strong>{treatment.name}</strong>
            {alreadyAsked && <span className="small">Already with your doctor</span>}
          </span>
          <Link href={`${screeningPath(a)}?stop=pen&back=1`} className="link-arrow">
            Change pen
          </Link>
        </div>
      )}

      {/* Someone already onboarded gave these already; a disabled field is never checked. */}
      <fieldset hidden={again} disabled={again}>
        <legend>Your details</legend>
        <p className="muted small" style={{ marginTop: 0 }}>
          Your clinician needs these to prescribe safely and lawfully. Your ID number is never shown to delivery or support staff.
        </p>
        <div className="form-grid">
          <label>
            Last name
            <input name="lastName" required autoComplete="family-name" maxLength={80} />
          </label>
          <label>
            Identity document
            <select value={idType} onChange={(e) => setIdType(e.target.value as 'SA_ID' | 'PASSPORT')}>
              <option value="SA_ID">South African ID</option>
              <option value="PASSPORT">Passport</option>
            </select>
          </label>
          <label>
            {idType === 'SA_ID' ? 'ID number' : 'Passport number'}
            <input name="idNumber" required inputMode={idType === 'SA_ID' ? 'numeric' : 'text'} autoComplete="off" />
          </label>
          <label>
            Mobile number
            <input name="phone" type="tel" required autoComplete="tel" placeholder="+27 82 000 0000" />
          </label>
        </div>
      </fieldset>

      {needsAddress && (
        <fieldset>
          <legend>Where should we deliver it?</legend>
          <p className="muted small" style={{ marginTop: 0 }}>
            Nothing is sent or charged until a doctor approves your pen. This just means it can go out the moment they do.
          </p>
          <div className="form-grid">
            <label>
              Street address
              <input name="addrLine1" required autoComplete="address-line1" maxLength={160} />
            </label>
            <label>
              Complex or building (optional)
              <input name="addrLine2" autoComplete="address-line2" maxLength={160} />
            </label>
            <label>
              Suburb
              <input name="addrSuburb" required maxLength={80} />
            </label>
            <label>
              City
              <input name="addrCity" required defaultValue={s(a, 'city')} autoComplete="address-level2" maxLength={80} />
            </label>
            <label>
              Province
              <select name="addrProvince" required defaultValue={s(a, 'province')}>
                <option value="" disabled>
                  Choose…
                </option>
                {SA_PROVINCES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              Postal code
              <input name="addrPostal" required inputMode="numeric" pattern="\d{4}" maxLength={4} autoComplete="postal-code" title="4 digits" />
            </label>
          </div>
        </fieldset>
      )}

      <fieldset hidden={again} disabled={again}>
        <legend>Consent</legend>
        <label className="check">
          {/* One span per sentence: the label is a flex row, so loose text and links would become columns. */}
          <input type="checkbox" name="consentPrivacy" required />
          <span>
            I have read the{' '}
            <a href="/privacy" target="_blank" rel="noopener">
              privacy notice
            </a>{' '}
            (required)
          </span>
        </label>
        <label className="check">
          <input type="checkbox" name="consentTerms" required />
          <span>
            I accept the{' '}
            <a href="/terms" target="_blank" rel="noopener">
              terms of use
            </a>{' '}
            (required)
          </span>
        </label>
        <label className="check">
          <input type="checkbox" name="consentHealthData" required /> I consent to my health information being processed for my care
          (required)
        </label>
        <label className="check">
          <input type="checkbox" name="consentClinical" required /> I understand a clinician decides whether any treatment is appropriate
          (required)
        </label>
        <p className="small muted" style={{ margin: 0 }}>
          We&apos;ll always email you when your doctor decides on your request. The two boxes below are only for reminders and news.
        </p>
        <label className="check">
          <input type="checkbox" name="consentCommunications" /> Send me service updates and reminders by email (optional)
        </label>
        <label className="check">
          <input type="checkbox" name="consentMarketing" /> Send me news and offers (optional)
        </label>
      </fieldset>

      {problem && (
        <Notice tone="error">
          {problem.text}{' '}
          {problem.stop && (
            <Link href={`${screeningPath(a)}?stop=${problem.stop}&back=1`} className="link-arrow">
              Fix it now
            </Link>
          )}
        </Notice>
      )}
      <div className="row">
        <button type="submit" disabled={busy}>
          {treatment && !alreadyAsked ? 'Send my request' : 'Send to my doctor'}
        </button>
      </div>
      <details className="finish__review">
        <summary className="link-arrow">Review my answers</summary>
        <p className="small muted">Everything you told us. Tap Change to fix a part; you’ll come straight back here.</p>
        <IntakeReview answers={a} open={['why']} changeHref={(id) => `${screeningPath(a)}?stop=${id}&back=1`} />
      </details>
    </form>
  );
}
