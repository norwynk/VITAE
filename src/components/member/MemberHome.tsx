'use client';
import { useEffect, useState } from 'react';
import { PURCHASE_BLOCK_MESSAGES, currentApproval, purchaseBlocks } from '@/domain/commands';
import {
  type Address,
  type ConsentType,
  type MeasurementKind,
  type RequestStatus,
  type Store,
  type TreatmentRequest,
  MEASUREMENT_UNITS,
  PENDING_REQUEST_STATUSES,
  REQUIRED_CONSENTS,
  SA_PROVINCES,
  THREAD_TOPICS,
  addDays,
  describeSchedule,
  formatRand,
  isApprovalCurrent,
  localDate,
  nextScheduledDate,
  scheduledDates,
} from '@/domain/model';
import { GOALS } from '@/brand/goals';
import { penBrand } from '@/brand/pens';
import { salesOpen } from '@/config';
import { MAX_SHORTLIST } from '@/hooks/useShortlist';
import { paymentAdapterFor } from '@/services/payment';
import { PenStage } from '../brand/Pen';
import { PenMatches } from '../brand/PenMatches';
import { matchFromScreening } from '@/brand/match';
import { useSide } from '@/hooks/useSide';
import { worldStyle } from '../brand/worldStyle';
import { Badge, Card, Empty, Notice, fmtDateTime, formValues, humanise } from '../ui';
import { useWorkspace } from '../workspace-context';
import { FinishScreening } from './FinishScreening';
import { GoodToKnow, PenField } from './PenSafety';
import { penSafety } from '@/domain/penSafety';
import { groupsFor, invalidAnswer } from '@/domain/penQuestions';
import { latestPenAnswers } from '@/domain/safety';
import { clearPendingRequest, pendingRequest, useScreening } from '@/hooks/useScreening';
import { OnRepeat, renewalsDue } from './OnRepeat';
import { CONTACT } from '@/brand/contact';
import { PushReminders } from './PushReminders';
import { TipJourney, tipIntent } from '../tip/TipJourney';
import { journeyOf } from '@/domain/tip';

const TABS = ['Overview', 'Plan', 'Orders', 'Messages', 'My health'] as const;
type Tab = (typeof TABS)[number];

export function MemberHome() {
  const { workspace } = useWorkspace();
  const screening = useScreening();
  const [tab, setTab] = useState<Tab>('Overview');
  // A pen they opened in their account (?pen=) waits in "My pens", ready for its safety check.
  const [linked, setLinked] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('pen')));
  // "Request this pen" on a likely pen: open it in My pens, ready for its safety check.
  const ask = (slug: string) => {
    setTab('Overview');
    setLinked(slug);
    window.setTimeout(() => document.getElementById('my-pens')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  // Came in through Just the Tip (the page, or a link with ?tip=1): their account opens on it.
  const [wantsTip] = useState(tipIntent);

  const member = workspace.store.members[workspace.actor.uid];
  if (!member) return <Notice tone="error">Your member record could not be found.</Notice>;
  const tip = Boolean(journeyOf(workspace.store, member.id)) || wantsTip;

  if (!member.onboardedAt) {
    if (screening.complete) return <FinishScreening />;
    // Just the Tip starts with a person, not a form: the screening comes after Pillow Talk.
    if (tip) return <TipJourney />;
    return <ScreeningIntro resuming={Object.keys(screening.state.answers).length > 0} />;
  }

  // A finished screening on this device from someone already onboarded: send it before anything else.
  if (screening.complete) return <FinishScreening again />;

  // Plan and Orders mean nothing until a doctor has approved a pen: until then, just what matters now.
  const approvedOnce = Object.values(workspace.store.approvedTreatments).some((a) => a.memberId === member.id);
  const tabs = TABS.filter((t) => approvedOnce || (t !== 'Plan' && t !== 'Orders'));

  return (
    <div className="stack member">
      {tip && <TipJourney />}
      <FirstPrick />
      <UnsentRequest />
      <NextStep onGo={setTab} onAsk={ask} />
      <div className="member-tabs" role="tablist" aria-label="Your account">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" id={`tab-${t}`} aria-selected={tab === t} aria-controls={`panel-${t}`} className={tab === t ? 'is-current' : ''} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="panel-Overview" aria-labelledby="tab-Overview" hidden={tab !== 'Overview'} className="stack">
        <RenewalDue onGo={() => setTab('Orders')} />
        <MyPens key={linked ?? ''} linked={linked} />
        <Notifications />
      </div>
      <div role="tabpanel" id="panel-Plan" aria-labelledby="tab-Plan" hidden={tab !== 'Plan'} className="stack">
        <Plans />
        <div className="grid">
          <CheckIn />
          <Measurements />
        </div>
      </div>
      <div role="tabpanel" id="panel-Orders" aria-labelledby="tab-Orders" hidden={tab !== 'Orders'} className="stack">
        {salesOpen() ? (
          <>
            <OnRepeat />
            <div className="grid">
              <Ordering />
              <DeliveryAddress />
            </div>
            <Orders />
          </>
        ) : (
          <div className="grid">
            <Card title="Getting your pens">
              <p>
                Online ordering isn&apos;t open yet. Once your clinician approves a pen, your care team will be in touch to
                arrange it with you.
              </p>
              <p className="muted small">Saving your delivery address now makes that quicker. It doesn&apos;t place an order.</p>
            </Card>
            <DeliveryAddress />
          </div>
        )}
      </div>
      <div role="tabpanel" id="panel-Messages" aria-labelledby="tab-Messages" hidden={tab !== 'Messages'}>
        <Messages />
      </div>
      <div role="tabpanel" id="panel-My health" aria-labelledby="tab-My health" hidden={tab !== 'My health'} className="grid">
        <NutritionAndTesting />
        <Consents />
      </div>
      <p className="muted small member__call">
        Questions? Call us on <a href={`tel:${CONTACT.tel}`}>{CONTACT.display}</a>, or send a message here.
      </p>
    </div>
  );
}

/** Points at an open renewal check-in from the overview. */
function RenewalDue({ onGo }: { onGo: () => void }) {
  const { workspace } = useWorkspace();
  const due = renewalsDue(
    Object.values(workspace.store.repeatDeliveries).filter((r) => r.memberId === workspace.actor.uid),
    today(),
  );
  if (!due.length) return null;
  const names = due.map((r) => workspace.store.treatments[r.treatmentId]?.name ?? 'your pen').join(' and ');
  return (
    <Notice tone="info">
      <span className="row" style={{ justifyContent: 'space-between' }}>
        <span>Time for a quick check-in so your next {names} can ship.</span>
        <button type="button" className="small" onClick={onGo}>
          Check in
        </button>
      </span>
    </Notice>
  );
}

function ScreeningIntro({ resuming }: { resuming: boolean }) {
  return (
    <section className="screening-intro" style={{ '--accent': 'var(--pink)' } as React.CSSProperties}>
      <p className="eyebrow">Health assessment</p>
      <h1 className="display">
        Let&apos;s get to know each other first.
        <span className="serif-i">The important part is making sure anything we do is right for you.</span>
      </h1>
      <ol className="screening-intro__path">
        <li>
          <strong>A few calm questions</strong>
          <span>About you, your health, sleep and lifestyle. One topic at a time.</span>
        </li>
        <li>
          <strong>A clinician reviews</strong>
          <span>They decide what is right for you, and tell you here.</span>
        </li>
        <li>
          <strong>Your options</strong>
          <span>Once your assessment is in, your options open up in your account.</span>
        </li>
      </ol>
      <div className="trust-row">
        <span>Private</span>
        <span>Adults 18+</span>
        <span>Reviewed by a clinician</span>
        <span>Saved as you go</span>
      </div>
      <div>
        <a href="/start" className="btn">
          {resuming ? 'Pick up where you left off' : 'Begin screening'}
        </a>
      </div>
      <p className="small muted">
        Here for Just the Tip? <a href="/app?tip=1">Start your Prick Score instead</a>, and talk to one of the owners first.
      </p>
    </section>
  );
}

const REQUEST_LABEL: Record<RequestStatus, string> = {
  OPEN: 'Request received. A doctor reviews it within 48 hours',
  IN_REVIEW: 'A doctor is reviewing it now',
  NEEDS_INFORMATION: 'Your doctor has a question: see Messages',
  APPROVED: 'Approved',
  DECLINED: 'Not right for you right now',
  ALTERNATIVE_RECOMMENDED: 'Your clinician suggests another pen',
};

/** Latest request per pen, newest first. */
function latestRequests(store: Store): TreatmentRequest[] {
  const byPen = new Map<string, TreatmentRequest>();
  for (const r of Object.values(store.treatmentRequests).sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    if (!byPen.has(r.treatmentId)) byPen.set(r.treatmentId, r);
  }
  return [...byPen.values()];
}

/** The one thing to do now, worked out from where the member is. */
/** Where the QR code in the welcome pack lands: confirms the pen arrived and puts their plan in front of them. */
function FirstPrick() {
  const { workspace, run, busy } = useWorkspace();
  const { store } = workspace;
  const now = today();
  const release = Object.values(store.penReleases)
    .filter((r) => {
      const approval = store.approvedTreatments[r.approvalId];
      return r.status === 'SENT' && !r.memberConfirmedAt && approval?.status === 'ACTIVE' && now <= approval.expiresOn;
    })
    .sort((a, b) => (a.sentAt ?? '').localeCompare(b.sentAt ?? ''))[0];
  if (!release) return null;
  return (
    <Card title="Ready for your first prick?">
      <p style={{ marginTop: 0 }}>
        Your {release.treatmentName} is on its way to you. Once it&apos;s in your hands, tell us so your care team knows it landed.
      </p>
      <ul className="plain small">
        <li>Your dose: {release.dose}</li>
        <li>Starting: {release.startDate}</li>
        {release.instructions && <li>From your clinician: {release.instructions}</li>}
        {release.courierReference && <li>Courier reference: {release.courierReference}</li>}
      </ul>
      <button type="button" disabled={busy} onClick={() => void run({ type: 'penReceived', releaseId: release.id }, "Got it. Your care team knows it landed, and your plan is under the Plan tab.")}>
        I&apos;ve got my pen
      </button>
    </Card>
  );
}

/** A pen request that didn't send with the screening: one tap to send it now. */
function UnsentRequest() {
  const { workspace, run, busy } = useWorkspace();
  const [pending, setPending] = useState<ReturnType<typeof pendingRequest>>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPending(pendingRequest());
  }, []);
  const treatment = pending && Object.values(workspace.store.treatments).find((t) => t.slug === pending.slug);
  if (!pending || !treatment) return null;
  const asked = Object.values(workspace.store.treatmentRequests).some((r) => r.treatmentId === treatment.id && PENDING_REQUEST_STATUSES.includes(r.status));
  if (asked) {
    clearPendingRequest();
    return null;
  }
  return (
    <Notice tone="error">
      Your request for {treatment.name} didn&apos;t send.{' '}
      <button
        type="button"
        className="small"
        disabled={busy}
        onClick={async () => {
          const ok = await run(
            {
              type: 'request',
              treatmentId: treatment.id,
              reason: 'Recommended from my screening',
              penAnswers: Object.entries(pending.penAnswers).map(([questionId, answer]) => ({ questionId, answer })),
            },
            `Your request for ${treatment.name} is in. A doctor will review it within 48 hours.`,
          );
          if (ok) {
            clearPendingRequest();
            setPending(null);
          }
        }}
      >
        Send it now
      </button>
    </Notice>
  );
}

function NextStep({ onGo, onAsk }: { onGo: (tab: Tab) => void; onAsk: (slug: string) => void }) {
  const { side } = useSide();
  const { workspace } = useWorkspace();
  const { store, actor } = workspace;
  const member = store.members[actor.uid];
  const now = today();
  // The destination they chose at the start of screening, from the goals they sent.
  const chosenGoals = Object.values(store.memberGoals).find((g) => g.memberId === actor.uid)?.goals ?? [];
  const destination = GOALS.find((g) => g.intakeGoals.some((x) => chosenGoals.includes(x)));
  const approval = Object.values(store.approvedTreatments).find((a) => isApprovalCurrent(a, now));
  const requests = latestRequests(store);
  const pending = requests.filter((r) => PENDING_REQUEST_STATUSES.includes(r.status));
  const needsInfo = requests.find((r) => r.status === 'NEEDS_INFORMATION');
  const unread = Object.values(store.notifications).filter((n) => !n.read).length;
  const regimen = approval && Object.values(store.regimens).find((r) => r.approvalId === approval.id && r.active);
  const recordedToday = approval && Object.values(store.adherenceEvents).some((e) => e.approvalId === approval.id && e.dueDate === now && e.action !== 'SNOOZED');
  const nextDose = regimen && nextScheduledDate(regimen, recordedToday ? addDays(now, 1) : now);
  const hasOrder = Object.keys(store.orders).length > 0;
  // Sent in the last two days: it's probably still with the courier.
  const justSent = Boolean(
    approval &&
      Object.values(store.penReleases).some(
        (r) => r.approvalId === approval.id && r.status === 'SENT' && r.sentAt && r.sentAt.slice(0, 10) >= addDays(now, -1),
      ),
  );
  const awaitingPen = Boolean(
    approval && Object.values(store.penReleases).some((r) => r.approvalId === approval.id && r.status === 'TO_SEND'),
  );
  const focus = store.treatments[approval?.treatmentId ?? pending[0]?.treatmentId ?? requests[0]?.treatmentId ?? ''];
  const brand = focus ? penBrand(focus) : null;

  let title: string;
  let body: string;
  let action: { label: string; tab?: Tab; href?: string } | null = null;
  if (needsInfo) {
    title = 'Your clinician has a question.';
    body = `They need a little more information about ${treatmentName(store, needsInfo.treatmentId)}.`;
    action = { label: 'Read and reply', tab: 'Messages' };
  } else if (approval && awaitingPen) {
    // Approved, but the pen hasn't gone out yet: no dose prompts before they have it.
    title = "You're approved.";
    body = `Your clinician approved ${treatmentName(store, approval.treatmentId)}. Your care team is getting your pen ready and will be in touch.`;
    action = { label: 'See your plan', tab: 'Plan' };
  } else if (approval && justSent) {
    title = 'Your pen is on its way.';
    body = `Your care team has sent your ${treatmentName(store, approval.treatmentId)}. Your plan and reminders are ready in the Plan tab.`;
    action = { label: 'See your plan', tab: 'Plan' };
  } else if (approval && nextDose === now && !recordedToday) {
    title = "Today's dose.";
    body = `Log your ${treatmentName(store, approval.treatmentId)} dose once you've taken it.`;
    action = { label: 'Log it', tab: 'Plan' };
  } else if (approval && !hasOrder && !salesOpen()) {
    title = "You're approved.";
    body = `Your clinician approved ${treatmentName(store, approval.treatmentId)}. Your care team will be in touch to arrange your first pen.`;
    action = { label: 'See your plan', tab: 'Plan' };
  } else if (approval && !hasOrder) {
    title = "You're approved.";
    body = `Your clinician approved ${treatmentName(store, approval.treatmentId)}. Order your first pen when you're ready.`;
    action = { label: 'Order your pen', tab: 'Orders' };
  } else if (approval) {
    title = "You're on your plan.";
    body = nextDose ? `Next dose: ${nextDose === now ? 'today' : nextDose}.` : 'Your plan and reminders are in the Plan tab.';
    action = { label: 'See your plan', tab: 'Plan' };
  } else if (pending.length) {
    const names = pending.map((r) => treatmentName(store, r.treatmentId)).join(' and ');
    const first = pending.map((r) => r.createdAt).sort()[0];
    const by = first ? new Date(new Date(first).getTime() + 48 * 3600 * 1000) : null;
    title = `Got it${member?.firstName ? `, ${member.firstName}` : ''}. Your request is in.`;
    body = `A PRICK doctor is reviewing your screening and your request for ${names}. You'll hear back within 48 hours${by ? `, by ${by.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })}` : ''}: we'll email you the moment they decide, and it'll be right here too. If they need anything from you, they'll ask here first.`;
  } else if (requests.length) {
    title = 'Your clinician has replied.';
    body = 'See their decision on each pen below.';
  } else {
    title = 'Screening done. Pick your pen.';
    body = 'These are the pens your answers point to. Tap “Request this pen” and a doctor reviews it within 48 hours.';
  }
  // Nothing with the clinician yet: their likely pens, in full, right here. No second quiz.
  const matches = !approval && !requests.length ? matchFromScreening({ goals: chosenGoals, destination: destination?.slug, men: side === 'men' }) : [];

  return (
    <>
    <section className="next-step" style={brand ? worldStyle(brand.colours) : undefined}>
      <div className="next-step__copy">
        <p className="eyebrow">
          Hey, {member.firstName}.{destination ? ` Heading for: ${destination.title}` : ''}
        </p>
        <h1 className="display next-step__title">{title}</h1>
        <p className="next-step__body">{body}</p>
        <div className="row" style={{ gap: 'var(--space-2)' }}>
          {action?.tab && (
            <button type="button" className="btn light" onClick={() => action.tab && onGo(action.tab)}>
              {action.label}
            </button>
          )}
          {action?.href && (
            <a href={action.href} className="btn light">
              {action.label}
            </a>
          )}
          {unread > 0 && (
            <span className="badge">
              {unread} new update{unread === 1 ? '' : 's'}
            </span>
          )}
        </div>
        <ol className="journey" aria-label="Your progress">
          <li className="is-done">Screening</li>
          <li className={approval || requests.some((r) => !PENDING_REQUEST_STATUSES.includes(r.status)) ? 'is-done' : pending.length ? 'is-current' : ''}>Clinician review</li>
          <li className={approval ? 'is-current' : ''}>Your plan</li>
        </ol>
      </div>
      {brand && focus && (
        <div className="next-step__art" aria-hidden="true">
          <span className="flip-card__glow" style={{ opacity: 1 }} />
          <PenStage colours={brand.colours} label={brand.penLabel} botanical={brand.botanical} angle={-56} fit={0.9} />
        </div>
      )}
    </section>
    {matches.length > 0 && <PenMatches slugs={matches} men={side === 'men'} onAsk={onAsk} />}
    </>
  );
}

/** Every pen the member has asked about, with its status, plus room to add more. */
function MyPens({ linked }: { linked: string | null }) {
  const { workspace, run, busy } = useWorkspace();
  const { store } = workspace;
  const requests = latestRequests(store);
  const active = requests.filter((r) => PENDING_REQUEST_STATUSES.includes(r.status) || r.status === 'APPROVED');
  const asked = new Set(requests.filter((r) => r.status !== 'DECLINED').map((r) => r.treatmentId));
  const addable = Object.values(store.treatments).filter((t) => t.active && t.public && !asked.has(t.id));
  const [toAdd, setToAdd] = useState(() => addable.find((t) => t.slug === linked)?.id ?? '');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const room = active.length < MAX_SHORTLIST;
  // The pen's own safety check is asked every time, starting from their last answers.
  const adding = store.treatments[toAdd];
  const questions = adding ? groupsFor([adding]).flatMap((g) => g.questions) : [];
  const before = latestPenAnswers(store, workspace.actor.uid);
  const answer = (id: string) => answers[id] ?? before.get(id)?.answer ?? '';
  const choose = (id: string) => {
    setToAdd(id);
    setAnswers({});
    setProblem('');
  };
  return (
    <section className="card my-pens" id="my-pens">
      <h2>My pens</h2>
      {!requests.length && <Empty>No pens with your clinician yet.</Empty>}
      <ul className="plain my-pens__list">
        {requests.map((r) => {
          const t = store.treatments[r.treatmentId];
          if (!t) return null;
          const b = penBrand(t);
          return (
            <li key={r.id} className="my-pens__row" style={worldStyle(b.colours)}>
              <span className="my-pens__dot" />
              <div className="my-pens__main">
                <strong>{t.name}</strong>
                <span className="small">{REQUEST_LABEL[r.status]}</span>
                {r.decisionNote && <span className="small muted">“{r.decisionNote}”</span>}
                {r.alternativeTreatmentId && <span className="small">Suggested instead: {treatmentName(store, r.alternativeTreatmentId)}</span>}
              </div>
              {r.status === 'APPROVED' && <Badge tone="good">Approved</Badge>}
            </li>
          );
        })}
      </ul>
      {room && addable.length > 0 && (
        <details className="my-pens__more" open={!requests.length || Boolean(linked)}>
        <summary className="link-arrow">{requests.length ? 'Request another pen' : 'Request a pen'}</summary>
        <form
          className="row my-pens__add"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!toAdd) return;
            const gap = questions.map((q) => invalidAnswer(q, answer(q.id))).find(Boolean);
            if (gap) return setProblem(gap);
            const penAnswers = questions.map((q) => ({ questionId: q.id, answer: answer(q.id) }));
            if (await run({ type: 'request', treatmentId: toAdd, reason: 'Added from my account', penAnswers }, `Your request is in. A doctor will review it within 48 hours.`)) choose('');
          }}
        >
          <label style={{ flex: 1 }}>
            {requests.length ? 'Add another pen' : 'Choose a pen'}
            <select value={toAdd} onChange={(e) => choose(e.target.value)}>
              <option value="">Choose…</option>
              {addable.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          {adding && (questions.length > 0 || penSafety(adding.slug)) && (
            <div className="stack my-pens__safety" style={{ flexBasis: '100%' }}>
              {penSafety(adding.slug) && <GoodToKnow name={adding.name} safety={penSafety(adding.slug)!} />}
              <p className="small">
                <strong>{adding.name}: the safety check.</strong> Required, and your clinician reads every answer.
              </p>
              <div className="intake__pen-qs">
                {questions.map((q) => (
                  <PenField key={q.id} q={q} value={answer(q.id)} onChange={(v) => setAnswers((s) => ({ ...s, [q.id]: v }))} />
                ))}
              </div>
            </div>
          )}
          {problem && (
            <div style={{ flexBasis: '100%' }}>
              <Notice tone="error">{problem}</Notice>
            </div>
          )}
          <button type="submit" disabled={busy || !toAdd}>
            Request this pen
          </button>
        </form>
        </details>
      )}
      {!room && <p className="small muted">You can have up to {MAX_SHORTLIST} pens with your clinician at a time.</p>}
      <p className="small">
        <a href="/shop">See all the pens</a>.
      </p>
    </section>
  );
}

function today() {
  return localDate(new Date());
}

function treatmentName(store: Store, id: string) {
  return store.treatments[id]?.name ?? 'Treatment';
}

function Notifications() {
  const { workspace, run, busy } = useWorkspace();
  const unread = Object.values(workspace.store.notifications)
    .filter((n) => !n.read)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!unread.length) return null;
  return (
    <Card title={`Notifications (${unread.length})`}>
      <ul className="plain">
        {unread.map((n) => (
          <li key={n.id} className="row" style={{ justifyContent: 'space-between' }}>
            <span>
              <strong>{n.title}</strong> <span className="muted small">{fmtDateTime(n.createdAt)}</span>
              <br />
              <span className="small">{n.body}</span>
            </span>
            <button type="button" className="secondary" disabled={busy} onClick={() => run({ type: 'readNotification', notificationId: n.id }, 'Marked as read')}>
              Mark read
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Plans() {
  const { workspace, run, busy } = useWorkspace();
  const { store } = workspace;
  const now = today();
  const plans = Object.values(store.approvedTreatments).filter((a) => isApprovalCurrent(a, now));
  return (
    <Card title="Your treatment plans">
      {!plans.length && <Empty>No active plans. Plans appear here after a clinician approves one.</Empty>}
      {plans.length > 0 && <PushReminders />}
      {plans.map((a) => {
        const regimen = Object.values(store.regimens).find((r) => r.approvalId === a.id && r.active);
        const reminder = Object.values(store.reminders).find((r) => r.approvalId === a.id && r.active);
        if (!regimen) return null;
        const recorded = new Set(
          Object.values(store.adherenceEvents)
            .filter((e) => e.approvalId === a.id && e.action !== 'SNOOZED')
            .map((e) => e.dueDate),
        );
        const due = scheduledDates(regimen, addDays(now, -6), now).filter((d) => !recorded.has(d)).reverse();
        const next = nextScheduledDate(regimen, addDays(now, 1));
        return (
          <div key={a.id} className="stack">
            <div>
              <strong>{treatmentName(store, a.treatmentId)}</strong>
              <div className="small">
                {regimen.dose} {regimen.doseUnit} · {describeSchedule(regimen.schedule)} · valid until {a.expiresOn}
              </div>
              {regimen.instructions && <div className="small muted">{regimen.instructions}</div>}
              <div className="small muted">Set by your clinician. Contact your care team to change it.</div>
            </div>
            <div>
              <h3>Doses to record</h3>
              {!due.length && <Empty>Nothing to record{next ? `. Next dose: ${next}` : ''}.</Empty>}
              <ul className="plain">
                {due.map((d) => (
                  <li key={d} className="row">
                    <span style={{ minWidth: '7rem' }}>{d === now ? 'Today' : d}</span>
                    <button type="button" disabled={busy} onClick={() => run({ type: 'adherence', approvalId: a.id, dueDate: d, action: 'TAKEN' }, 'Dose recorded as taken')}>
                      Taken
                    </button>
                    <button type="button" className="secondary" disabled={busy} onClick={() => run({ type: 'adherence', approvalId: a.id, dueDate: d, action: 'MISSED' }, 'Dose recorded as missed')}>
                      Missed
                    </button>
                    {d === now && (
                      <button type="button" className="secondary" disabled={busy} onClick={() => run({ type: 'adherence', approvalId: a.id, dueDate: d, action: 'SNOOZED', snoozeMinutes: 30 }, 'Reminder snoozed for 30 minutes')}>
                        Snooze 30 min
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            {reminder && (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run({ type: 'notificationTime', reminderId: reminder.id, time: formValues(e.currentTarget).time }, 'Reminder time updated');
                }}
              >
                <label style={{ flexDirection: 'row', alignItems: 'center' }}>
                  Reminder time
                  <input name="time" type="time" defaultValue={reminder.time} required style={{ width: 'auto' }} />
                </label>
                <button type="submit" className="secondary" disabled={busy}>
                  Save time
                </button>
              </form>
            )}
          </div>
        );
      })}
    </Card>
  );
}

function Ordering() {
  const { workspace, run, busy } = useWorkspace();
  const { store, actor, mode } = workspace;
  const now = today();
  const member = store.members[actor.uid];
  const candidates = Object.values(store.treatments).filter(
    (t) =>
      t.active &&
      (currentApproval(store, actor.uid, t.id, now) || (!t.requiresPrescription && !t.requiresClinicianApproval && t.public)),
  );
  const payment = paymentAdapterFor(mode);
  return (
    <Card title="Order treatment">
      <Notice tone="warn">{payment.memberNotice}</Notice>
      {!candidates.length && <Empty>Nothing is available to order. Orders open only after a clinician approves a plan.</Empty>}
      {candidates.map((t) => {
        const approval = currentApproval(store, actor.uid, t.id, now);
        // Stock is checked by the server; members do not see inventory levels.
        const blocks = purchaseBlocks(store, actor.uid, t, 1, now).filter((b) => b !== 'OUT_OF_STOCK');
        return (
          <form
            key={t.id}
            className="stack"
            style={{ marginTop: '0.75rem' }}
            onSubmit={(e) => {
              e.preventDefault();
              const qty = Number(formValues(e.currentTarget).quantity);
              void run(
                { type: 'checkout', treatmentId: t.id, quantity: qty },
                mode === 'demo' ? 'Demo order placed. No money was charged.' : 'Order created and waiting for payment.',
              );
            }}
          >
            <strong>{t.name}</strong>
            <div className="small">
              {formatRand(t.priceCents)} {t.billing === 'MONTHLY' ? 'per month' : 'per pack'}
              {approval && ` · ${approval.remainingQuantity} of ${approval.approvedQuantity} approved packs remaining`}
            </div>
            {blocks.length > 0 ? (
              <Notice tone="info">{PURCHASE_BLOCK_MESSAGES[blocks[0]]}</Notice>
            ) : !member?.deliveryAddress ? (
              <Notice tone="info">Save a delivery address before ordering.</Notice>
            ) : (
              <div className="row">
                <label style={{ flexDirection: 'row', alignItems: 'center' }}>
                  Quantity
                  <input name="quantity" type="number" min={1} max={Math.min(6, approval?.remainingQuantity ?? 6)} defaultValue={1} style={{ width: '5rem' }} />
                </label>
                <button type="submit" disabled={busy}>
                  {mode === 'demo' ? 'Place simulated order' : 'Place order'}
                </button>
              </div>
            )}
          </form>
        );
      })}
    </Card>
  );
}

export function AddressFields({ value }: { value?: Address }) {
  return (
    <div className="form-grid">
      <label>
        Recipient
        <input name="recipient" defaultValue={value?.recipient} required />
      </label>
      <label>
        Street address
        <input name="line1" defaultValue={value?.line1} required />
      </label>
      <label>
        Complex or building (optional)
        <input name="line2" defaultValue={value?.line2} />
      </label>
      <label>
        Suburb
        <input name="suburb" defaultValue={value?.suburb} required />
      </label>
      <label>
        City
        <input name="city" defaultValue={value?.city} required />
      </label>
      <label>
        Province
        <select name="province" defaultValue={value?.province ?? ''} required>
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
        <input name="postalCode" defaultValue={value?.postalCode} inputMode="numeric" pattern="\d{4}" required />
      </label>
      <label>
        Delivery phone
        <input name="phone" type="tel" defaultValue={value?.phone} required />
      </label>
    </div>
  );
}

function DeliveryAddress() {
  const { workspace, run, busy } = useWorkspace();
  const saved = workspace.store.members[workspace.actor.uid]?.deliveryAddress;
  return (
    <Card title="Delivery address">
      <p className="muted small">Saving an address does not place an order. It is reused when you order later.</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const v = formValues(e.currentTarget);
          void run(
            {
              type: 'deliveryAddress',
              address: {
                recipient: v.recipient,
                line1: v.line1,
                line2: v.line2 || undefined,
                suburb: v.suburb,
                city: v.city,
                province: v.province as Address['province'],
                postalCode: v.postalCode,
                phone: v.phone,
              },
            },
            'Delivery address saved',
          );
        }}
      >
        <AddressFields value={saved} />
        <div>
          <button type="submit" disabled={busy}>
            Save address
          </button>
        </div>
      </form>
    </Card>
  );
}

function Orders() {
  const { workspace } = useWorkspace();
  const { store } = workspace;
  const orders = Object.values(store.orders).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!orders.length) return null;
  return (
    <Card title="Your orders">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Placed</th>
              <th>Treatment</th>
              <th>Qty</th>
              <th>Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td>{fmtDateTime(o.createdAt)}</td>
                <td>{treatmentName(store, o.treatmentId)}</td>
                <td>{o.quantity}</td>
                <td>{formatRand(o.totalCents)}</td>
                <td>
                  {humanise(o.status)} {o.simulated && <Badge tone="alert">Simulated</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function CheckIn() {
  const { run, busy } = useWorkspace();
  return (
    <Card title="Health check-in">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const v = formValues(form);
          const needSupport = v.checked('needSupport');
          const ok = await run(
            { type: 'checkin', mood: Number(v.mood), energy: Number(v.energy), sideEffects: v.checked('sideEffects'), needSupport, notes: v.notes },
            needSupport ? 'Check-in saved. Your clinician has been alerted.' : 'Check-in saved',
          );
          if (ok) form.reset();
        }}
      >
        <div className="form-grid">
          <label>
            Mood (1–5)
            <input name="mood" type="number" min={1} max={5} defaultValue={3} required />
          </label>
          <label>
            Energy (1–5)
            <input name="energy" type="number" min={1} max={5} defaultValue={3} required />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" name="sideEffects" /> I have noticed side effects
        </label>
        <label className="check">
          <input type="checkbox" name="needSupport" /> I need support from my clinician
        </label>
        <label>
          Notes
          <textarea name="notes" />
        </label>
        <Notice tone="warn">If this is an emergency, call 10177 or go to your nearest emergency unit.</Notice>
        <div>
          <button type="submit" disabled={busy}>
            Save check-in
          </button>
        </div>
      </form>
    </Card>
  );
}

function Measurements() {
  const { workspace, run, busy } = useWorkspace();
  const [kind, setKind] = useState<MeasurementKind>('WEIGHT');
  const recent = Object.values(workspace.store.measurements)
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
    .slice(0, 6);
  return (
    <Card title="Measurements">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const v = formValues(form);
          const value = Number(v.value);
          const measurement =
            kind === 'BLOOD_PRESSURE'
              ? { kind, unit: 'mmHg' as const, value, value2: Number(v.value2) }
              : ({ kind, unit: MEASUREMENT_UNITS[kind], value } as never);
          if (await run({ type: 'measurement', measurement }, 'Measurement saved')) form.reset();
        }}
      >
        <div className="form-grid">
          <label>
            Type
            <select value={kind} onChange={(e) => setKind(e.target.value as MeasurementKind)}>
              <option value="WEIGHT">Weight (kg)</option>
              <option value="SLEEP">Sleep (hours)</option>
              <option value="BLOOD_PRESSURE">Blood pressure (mmHg)</option>
              <option value="BODY_COMPOSITION">Body fat (%)</option>
            </select>
          </label>
          <label>
            {kind === 'BLOOD_PRESSURE' ? 'Systolic' : 'Value'}
            <input name="value" type="number" step="0.1" required />
          </label>
          {kind === 'BLOOD_PRESSURE' && (
            <label>
              Diastolic
              <input name="value2" type="number" required />
            </label>
          )}
        </div>
        <div>
          <button type="submit" disabled={busy}>
            Save measurement
          </button>
        </div>
      </form>
      <ul className="plain small" style={{ marginTop: '0.75rem' }}>
        {recent.map((m) => (
          <li key={m.id}>
            {humanise(m.kind)}: {m.value}
            {m.value2 !== undefined ? `/${m.value2}` : ''} {m.unit} <span className="muted">{fmtDateTime(m.recordedAt)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Messages() {
  const { workspace, run, busy } = useWorkspace();
  const { store } = workspace;
  const threads = Object.values(store.messageThreads).sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  return (
    <Card title="Messages">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const v = formValues(form);
          const topic = v.topic as (typeof THREAD_TOPICS)[number];
          const ok = await run(
            { type: 'message', topic, body: v.body },
            topic === 'SIDE_EFFECT_CONCERN' ? 'Message sent and flagged for your clinician' : 'Message sent',
          );
          if (ok) form.reset();
        }}
      >
        <div className="form-grid">
          <label>
            Topic
            <select name="topic" defaultValue="GENERAL">
              <option value="GENERAL">General question</option>
              <option value="ORDER_DELIVERY">Order or delivery</option>
              <option value="CLINICAL">Clinical question</option>
              <option value="SIDE_EFFECT_CONCERN">Side effect or concern</option>
            </select>
          </label>
        </div>
        <label>
          New message
          <textarea name="body" required />
        </label>
        <div>
          <button type="submit" disabled={busy}>
            Send
          </button>
        </div>
      </form>
      <div className="stack" style={{ marginTop: '1rem' }}>
        {threads.map((t) => (
          <Thread key={t.id} threadId={t.id} store={store} onReply={(body) => run({ type: 'message', threadId: t.id, body }, 'Reply sent')} busy={busy} />
        ))}
      </div>
    </Card>
  );
}

export function Thread({
  threadId,
  store,
  onReply,
  busy,
}: {
  threadId: string;
  store: Store;
  onReply: (body: string) => Promise<boolean>;
  busy: boolean;
}) {
  const thread = store.messageThreads[threadId];
  const messages = Object.values(store.messages)
    .filter((m) => m.threadId === threadId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return (
    <div className="card">
      <div className="row">
        <strong>{thread.subject}</strong>
        <Badge>{humanise(thread.topic)}</Badge>
        {thread.escalated && <Badge tone="alert">Escalated to clinician</Badge>}
      </div>
      <ul className="plain small" style={{ margin: '0.5rem 0' }}>
        {messages.map((m) => (
          <li key={m.id}>
            <strong>{m.authorRole === 'MEMBER' ? 'Member' : m.authorRole === 'SUPER_ADMIN' ? 'PRICK team' : humanise(m.authorRole)}</strong>{' '}
            <span className="muted">{fmtDateTime(m.createdAt)}</span>
            <br />
            {m.body}
          </li>
        ))}
      </ul>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (await onReply(formValues(form).body)) form.reset();
        }}
      >
        <input name="body" aria-label="Reply" placeholder="Reply…" required style={{ flex: 1, minWidth: '12rem' }} />
        <button type="submit" className="secondary" disabled={busy}>
          Reply
        </button>
      </form>
    </div>
  );
}

function NutritionAndTesting() {
  const { workspace } = useWorkspace();
  const nutrition = workspace.store.nutritionProfiles[workspace.actor.uid];
  return (
    <Card title="Nutrition and testing">
      {nutrition ? (
        <p>
          Daily targets from your clinician: {nutrition.calorieTarget} kcal, {nutrition.proteinTargetG} g protein
          {nutrition.carbTargetG !== undefined && `, ${nutrition.carbTargetG} g carbohydrate`}
          {nutrition.fatTargetG !== undefined && `, ${nutrition.fatTargetG} g fat`}.
          {nutrition.notes && <span className="muted"> {nutrition.notes}</span>}
        </p>
      ) : (
        <Empty>Your clinician has not set nutrition targets yet.</Empty>
      )}
      <p className="muted small">
        A clinician will determine whether testing is appropriate and, if indicated, arrange a home kit or designated
        location. Results are not available in the app yet.
      </p>
    </Card>
  );
}

function Consents() {
  const { workspace, run, busy } = useWorkspace();
  const consents = Object.values(workspace.store.consents);
  return (
    <Card title="Your consents">
      <ul className="plain small">
        {consents.map((c) => (
          <li key={c.id} className="row" style={{ justifyContent: 'space-between' }}>
            <span>
              {humanise(c.type)}: {c.granted ? <Badge tone="good">Given</Badge> : <Badge>{c.withdrawnAt ? 'Withdrawn' : 'Not given'}</Badge>}
            </span>
            {c.granted && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  const required = (REQUIRED_CONSENTS as readonly ConsentType[]).includes(c.type);
                  if (required && !window.confirm('This consent is needed to provide your care. Your care team will contact you. Withdraw it?')) return;
                  void run({ type: 'withdrawConsent', consentType: c.type }, 'Consent withdrawn. Your care team has been notified.');
                }}
              >
                Withdraw
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
