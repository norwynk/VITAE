'use client';
import { type CSSProperties, useMemo, useState } from 'react';
import type { TipJourney, Treatment } from '@/domain/model';
import { addDays, localDate } from '@/domain/model';
import {
  PILLOW_TALK_GUIDE,
  SLOT_TIMES,
  TIP_GOAL_SPECS,
  TIP_PRICE_RAND,
  TIP_STAGES,
  TIP_STAGE_LABEL,
  type TipStage,
  baselineScore,
  latestProof,
  planTemplate,
  proofDueOn,
  slotDay,
  slotTime,
  tipStage,
} from '@/domain/tip';
import { Badge, Card, Empty, Notice, fmtDateTime } from '../ui';
import { useWorkspace } from '../workspace-context';
import { OwnerAvatar, ProofCompare, ScoreSummary, useTipPhotos } from '../tip/TipShared';

/**
 * Just the Tip for the two owners: who's where, Pillow Talks coming up, their free times,
 * and each person's score, call guide, Prick Plan and Proof in the Prick.
 * The founder sees everyone; Dr Kylee sees the people she looks after.
 */
export function JustTheTip() {
  const { workspace } = useWorkspace();
  const { store } = workspace;
  const [person, setPerson] = useState<string | null>(null);
  const [filter, setFilter] = useState<TipStage | 'ALL'>('ALL');
  const [opened] = useState(() => Date.now());
  const journeys = useMemo(
    () =>
      Object.values(store.tipJourneys)
        .filter((j) => store.members[j.memberId])
        .sort((a, b) => (a.callAt ?? a.startedAt).localeCompare(b.callAt ?? b.startedAt)),
    [store],
  );
  const stages = new Map(journeys.map((j) => [j.memberId, tipStage(store, j)]));
  const count = (s: TipStage) => journeys.filter((j) => stages.get(j.memberId) === s).length;
  const planned = journeys.filter((j) => j.planSentAt).length;
  const onPens = journeys.filter((j) => {
    const s = stages.get(j.memberId);
    return s === 'ON_A_PEN' || (s === 'PROVEN' && Object.values(store.penReleases).some((r) => r.memberId === j.memberId));
  }).length;
  const paid = journeys.filter((j) => j.paidAt).length;
  const selected = person ? store.tipJourneys[`tip_${person}`] : undefined;

  if (selected) return <TipPerson journey={selected} onBack={() => setPerson(null)} />;

  const now = new Date(opened).toISOString();
  const upcoming = Object.values(store.pillowSlots)
    // Booked, not yet talked: a call marked done drops off, even if its time is still ahead.
    .filter((s) => s.memberId && !s.removedAt && !store.tipJourneys[`tip_${s.memberId}`]?.callDoneAt)
    .filter((s) => s.startsAt >= new Date(opened - 60 * 60 * 1000).toISOString())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const shown = journeys.filter((j) => filter === 'ALL' || stages.get(j.memberId) === filter);

  return (
    <div className="stack tip-console">
      <div>
        <h1>Just the Tip</h1>
        <p className="muted">
          R{TIP_PRICE_RAND} in: Prick Score, Pillow Talk, Prick Plan, Proof in the Prick. {paid} of {journeys.length} paid.
        </p>
      </div>

      <div className="tip-funnel">
        {TIP_STAGES.map((s) => (
          <button key={s} type="button" aria-pressed={filter === s} className={filter === s ? 'is-on' : ''} onClick={() => setFilter(filter === s ? 'ALL' : s)}>
            <strong>{count(s)}</strong>
            <span>{TIP_STAGE_LABEL[s]}</span>
          </button>
        ))}
        <div className="tip-funnel__rate">
          <strong>{planned ? Math.round((onPens / planned) * 100) : 0}%</strong>
          <span>
            Plan to pen ({onPens} of {planned})
          </span>
        </div>
      </div>

      <Card title="Pillow Talks coming up">
        {!upcoming.length && <Empty>Nothing booked yet.</Empty>}
        <ul className="plain tip-list">
          {upcoming.map((s) => {
            const j = store.tipJourneys[`tip_${s.memberId}`];
            const m = s.memberId ? store.members[s.memberId] : undefined;
            return (
              <li key={s.id}>
                <button type="button" className="tip-row" onClick={() => setPerson(s.memberId!)}>
                  <OwnerAvatar name={s.ownerName} size={36} />
                  <span>
                    <strong>
                      {slotDay(s.startsAt)}, {slotTime(s.startsAt)}
                    </strong>{' '}
                    · {m ? `${m.firstName} ${m.lastName}`.trim() : 'Someone'} with {s.ownerName}
                    {j && <span className="muted"> · {TIP_GOAL_SPECS[j.goal].label}</span>}
                  </span>
                  {s.startsAt < now && !j?.callDoneAt && <Badge tone="alert">now</Badge>}
                  {j && !j.paidAt && <Badge tone="alert">not paid</Badge>}
                </button>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card title={filter === 'ALL' ? 'Everyone' : TIP_STAGE_LABEL[filter]}>
        {!shown.length && <Empty>Nobody here yet.</Empty>}
        <ul className="plain tip-list">
          {shown.map((j) => {
            const m = store.members[j.memberId];
            const stage = stages.get(j.memberId)!;
            const due = proofDueOn(store, j);
            return (
              <li key={j.id}>
                <button type="button" className="tip-row" onClick={() => setPerson(j.memberId)}>
                  <span className="tip-dot" style={{ '--goal': TIP_GOAL_SPECS[j.goal].colour } as CSSProperties} aria-hidden="true" />
                  <span>
                    <strong>{`${m.firstName} ${m.lastName}`.trim() || 'New member'}</strong> · {TIP_GOAL_SPECS[j.goal].label}
                    <br />
                    <span className="small muted">
                      {TIP_STAGE_LABEL[stage]}
                      {j.ownerName && ` · ${j.ownerName}`}
                      {j.callAt && !j.callDoneAt && ` · ${slotDay(j.callAt)} ${slotTime(j.callAt)}`}
                      {due && stage !== 'PROVEN' && ` · proof due ${due}`}
                    </span>
                  </span>
                  {!j.paidAt && <Badge tone="alert">not paid</Badge>}
                  {stage === 'TALKED' && <Badge tone="alert">plan to write</Badge>}
                </button>
              </li>
            );
          })}
        </ul>
      </Card>

      <FreeTimes />
      <CallGuide />
    </div>
  );
}

/** Times this owner is free for Pillow Talk: add a day's worth at once, take back any nobody has booked. */
function FreeTimes() {
  const { workspace, run, busy } = useWorkspace();
  const { store, actor } = workspace;
  const [date, setDate] = useState(addDays(localDate(new Date()), 1));
  const [times, setTimes] = useState<string[]>([]);
  const mine = Object.values(store.pillowSlots)
    .filter((s) => s.ownerId === actor.uid && !s.removedAt && s.startsAt >= new Date().toISOString())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const others = Object.values(store.pillowSlots).filter((s) => s.ownerId !== actor.uid && !s.removedAt && !s.memberId && s.startsAt >= new Date().toISOString()).length;
  return (
    <Card title="Your free times for Pillow Talk">
      <p className="small muted">
        Each time is {30} minutes. People can book anything at least an hour away.{others ? ` The other owner has ${others} free time${others === 1 ? '' : 's'} open.` : ''}
      </p>
      <div className="tip-addtimes">
        <label>
          Day
          <input type="date" value={date} min={localDate(new Date())} onChange={(e) => setDate(e.target.value)} />
        </label>
        <div className="tip-addtimes__grid" role="group" aria-label="Start times">
          {SLOT_TIMES.map((t) => (
            <button key={t} type="button" aria-pressed={times.includes(t)} className={times.includes(t) ? 'is-on' : ''} onClick={() => setTimes((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t].sort()))}>
              {t}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={busy || !times.length || !date}
          onClick={async () => {
            if (await run({ type: 'slotsAdd', date, times }, `${times.length} time${times.length === 1 ? '' : 's'} added for ${date}.`)) setTimes([]);
          }}
        >
          Add {times.length || ''} time{times.length === 1 ? '' : 's'}
        </button>
      </div>
      {!mine.length && <Empty>No times open. Add some so people can book you.</Empty>}
      <ul className="plain tip-list">
        {mine.map((s) => {
          const m = s.memberId ? store.members[s.memberId] : undefined;
          return (
            <li key={s.id} className="tip-row tip-row--static">
              <span>
                <strong>
                  {slotDay(s.startsAt)}, {slotTime(s.startsAt)}
                </strong>
                {s.memberId ? ` · booked by ${m ? `${m.firstName} ${m.lastName}`.trim() : 'someone'}` : ' · free'}
              </span>
              {!s.memberId && (
                <button type="button" className="secondary small" disabled={busy} onClick={() => void run({ type: 'slotRemove', slotId: s.id }, 'Time removed.')}>
                  Remove
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function CallGuide({ open = false }: { open?: boolean }) {
  return (
    <Card title="Pillow Talk call guide">
      <details open={open} className="tip-guide-list">
        <summary>The 30 minutes, step by step</summary>
        <ol>
          {PILLOW_TALK_GUIDE.map((g) => (
            <li key={g.step}>
              <strong>{g.step}</strong>
              <ul className="checklist">
                {g.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </details>
    </Card>
  );
}

/** One person: contact, actions, their score and photos, the call guide, their plan and their proof. */
function TipPerson({ journey, onBack }: { journey: TipJourney; onBack: () => void }) {
  const { workspace, run, busy } = useWorkspace();
  const { store } = workspace;
  const m = store.members[journey.memberId];
  const spec = TIP_GOAL_SPECS[journey.goal];
  const baseline = baselineScore(store, journey.memberId);
  const proof = latestProof(store, journey.memberId);
  const ids = [...(baseline?.photos ?? []), ...(proof?.photos ?? [])].map((p) => p.documentId);
  const { photos, error } = useTipPhotos(ids);
  const stage = tipStage(store, journey);
  const name = `${m?.firstName ?? ''} ${m?.lastName ?? ''}`.trim() || 'New member';
  return (
    <div className="stack tip-console">
      <button type="button" className="secondary small" onClick={onBack}>
        ← Everyone
      </button>
      <div className="tip-person__head" style={{ '--goal': spec.colour } as CSSProperties}>
        <div>
          <p className="eyebrow">
            {spec.label} · {TIP_STAGE_LABEL[stage]}
          </p>
          <h1>{name}</h1>
          <p className="small">
            {m?.phone ?? 'No mobile'} · {m?.email ?? 'No email'} · started {fmtDateTime(journey.startedAt)}
          </p>
        </div>
        <div className="tip-person__actions">
          {journey.paidAt ? (
            <Badge tone="good">Paid {localDate(new Date(journey.paidAt))}</Badge>
          ) : (
            <button type="button" className="small" disabled={busy} onClick={() => void run({ type: 'tipPaid', memberId: journey.memberId }, `${name} marked as paid.`)}>
              Mark R{TIP_PRICE_RAND} paid
            </button>
          )}
          {journey.slotId && !journey.callDoneAt && (
            <button type="button" className="small secondary" disabled={busy} onClick={() => void run({ type: 'tipCallDone', memberId: journey.memberId }, 'Call marked as done. Now write their Prick Plan.')}>
              Call done
            </button>
          )}
        </div>
      </div>

      {journey.callAt && (
        <Notice tone={journey.callDoneAt ? 'ok' : 'info'}>
          Pillow Talk with {journey.ownerName}: {slotDay(journey.callAt)} at {slotTime(journey.callAt)}
          {journey.callDoneAt ? '. Done.' : '.'}
        </Notice>
      )}

      <Card title="Prick Score">
        {baseline ? <ScoreSummary score={baseline} photos={photos} /> : <Empty>They haven&apos;t sent their Prick Score yet.</Empty>}
        {error && <Notice tone="warn">Photos couldn&apos;t be loaded: {error}</Notice>}
      </Card>

      {journey.slotId && !journey.planSentAt && <CallGuide open />}

      {journey.slotId && <PlanEditor journey={journey} score={baseline?.score} firstName={m?.firstName ?? ''} />}

      {proof && baseline && (
        <Card title="Proof in the Prick">
          <ProofCompare before={baseline} now={proof} photos={photos} />
        </Card>
      )}
    </div>
  );
}

function PlanEditor({ journey, score, firstName }: { journey: TipJourney; score: number | undefined; firstName: string }) {
  const { workspace, run, busy } = useWorkspace();
  const { store } = workspace;
  const existing = Object.values(store.prickPlans).find((p) => p.memberId === journey.memberId);
  const start = existing ?? planTemplate(journey.goal, firstName, score);
  const [pens, setPens] = useState<string[]>(existing?.treatmentIds ?? []);
  const spec = TIP_GOAL_SPECS[journey.goal];
  const range = Object.values(store.treatments)
    .filter((t) => t.active && t.public)
    .sort((a, b) => Number(spec.categories.includes(b.category)) - Number(spec.categories.includes(a.category)) || a.name.localeCompare(b.name));
  const suggested = range.filter((t) => spec.categories.includes(t.category));
  const rest = range.filter((t) => !spec.categories.includes(t.category));
  const pen = (t: Treatment) => (
    <label key={t.id} className={`tip-pen-pick${pens.includes(t.id) ? ' is-on' : ''}`}>
      <input
        type="checkbox"
        checked={pens.includes(t.id)}
        disabled={!pens.includes(t.id) && pens.length >= 3}
        onChange={() => setPens((x) => (x.includes(t.id) ? x.filter((y) => y !== t.id) : [...x, t.id]))}
      />
      {t.name}
    </label>
  );
  return (
    <Card title={existing ? `Prick Plan (sent ${localDate(new Date(existing.sentAt))})` : 'Write their Prick Plan'}>
      {!existing && <p className="small muted">Started for you from their goal and score. Make it theirs, then send: it appears in their account straight away and they get an email.</p>}
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const v = (k: string) => String(f.get(k) ?? '');
          await run(
            { type: 'tipPlan', memberId: journey.memberId, treatmentIds: pens, why: v('why'), course: v('course'), expect: v('expect'), sideEffects: v('sideEffects'), habits: v('habits'), nextStep: v('nextStep') },
            existing ? 'Prick Plan updated.' : 'Prick Plan sent. It’s in their account now.',
          );
        }}
      >
        <fieldset className="tip-pens">
          <legend>Pens to suggest (up to 3)</legend>
          <div>{suggested.map(pen)}</div>
          {rest.length > 0 && (
            <details>
              <summary className="small">The rest of the range</summary>
              <div>{rest.map(pen)}</div>
            </details>
          )}
        </fieldset>
        <label>
          Why this, for them
          <textarea name="why" required rows={3} defaultValue={start.why} />
        </label>
        <label>
          How it runs (dose, how often, how long)
          <textarea name="course" rows={3} defaultValue={start.course} />
        </label>
        <label>
          What to expect
          <textarea name="expect" rows={3} defaultValue={start.expect} />
        </label>
        <label>
          Side effects, and what to do
          <textarea name="sideEffects" rows={3} defaultValue={start.sideEffects} />
        </label>
        <label>
          The habits that make it work
          <textarea name="habits" rows={3} defaultValue={start.habits} />
        </label>
        <label>
          Their next step
          <textarea name="nextStep" rows={2} defaultValue={start.nextStep} />
        </label>
        <button type="submit" disabled={busy}>
          {existing ? 'Update their plan' : 'Send their Prick Plan'}
        </button>
      </form>
    </Card>
  );
}
