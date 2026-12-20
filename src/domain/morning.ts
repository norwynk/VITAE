/**
 * The admin's morning view: what needs doing and how the business stands.
 * Built only from what the admin may see, so nothing medical can reach it.
 */
import { CUSTOMER_STAGES, type CustomerStage, DELIVERY_HOURS, SEND_HOURS, customerStage, journeyStage } from './journey';
import { type Store, localDate } from './model';
import { slotTime, tipStage } from './tip';
import { TEAM_REPLY_HOURS, waitedLabel, waitingOnTeam, workingHours } from './waiting';

const WEEK = 7 * 86_400_000;

export interface BriefAction {
  key: string;
  text: string;
  who: 'Team' | 'Doctor';
  late: boolean;
  tab: 'Pens' | 'Messages' | 'Royal Summons' | 'The Blood Bank' | 'Just the Tip';
}

export interface MorningBrief {
  actions: BriefAction[];
  withDoctor: number;
  toSend: number;
  /** People who asked for the Royal Prick and haven't been phoned. */
  summons: number;
  /** Just the Tip: calls today, plans to write and R399s to collect before a call. */
  tip: number;
  /** Happy Hormones members whose bloods still need arranging. */
  bloods: number;
  /** Everyone on The Prick List, and how many joined this week. */
  prickList: { total: number; thisWeek: number };
  outForDelivery: number;
  deliveredThisWeek: number;
  newThisWeek: number;
  stages: Record<CustomerStage, number>;
}

export function morningBrief(store: Store, now: Date): MorningBrief {
  const weekAgo = new Date(now.getTime() - WEEK).toISOString();
  const members = Object.values(store.members);
  const releases = Object.values(store.penReleases);
  const toSend = releases.filter((r) => r.status === 'TO_SEND');
  const out = releases.filter((r) => r.status === 'SENT' && !r.deliveredAt);
  const summons = Object.values(store.royalSummons).filter((s) => s.status === 'NEW');
  const bloods = Object.values(store.operationalProfiles).filter((p) => p.hormoneBloods?.status === 'TO_ARRANGE');
  const name = (memberId: string) => {
    const m = store.members[memberId];
    return (m && `${m.firstName} ${m.lastName}`.trim()) || store.operationalProfiles[memberId]?.displayName || 'A member';
  };

  const today = localDate(now);
  const tipActions: BriefAction[] = Object.values(store.tipJourneys).flatMap((j): BriefAction[] => {
    const who = name(j.memberId);
    const out: BriefAction[] = [];
    if (j.callAt && !j.callDoneAt && localDate(new Date(j.callAt)) === today) {
      out.push({ key: `tipcall_${j.id}`, text: `Pillow Talk with ${who} at ${slotTime(j.callAt)} (${j.ownerName ?? 'an owner'})`, who: 'Team', late: false, tab: 'Just the Tip' });
    }
    if (j.slotId && !j.paidAt && !j.callDoneAt) {
      out.push({ key: `tippay_${j.id}`, text: `Get ${who}'s R399 in before their Pillow Talk`, who: 'Team', late: Boolean(j.callAt && localDate(new Date(j.callAt)) <= today), tab: 'Just the Tip' });
    }
    if (tipStage(store, j) === 'TALKED') {
      out.push({ key: `tipplan_${j.id}`, text: `Write ${who}'s Prick Plan (${j.ownerName ?? 'their owner'})`, who: 'Team', late: workingHours(j.callDoneAt!, now) >= TEAM_REPLY_HOURS, tab: 'Just the Tip' });
    }
    return out;
  });

  const actions: BriefAction[] = [
    ...tipActions,
    ...summons.map((s): BriefAction => ({
      key: `summons_${s.id}`,
      text: `Phone ${s.name} about the Royal Prick (${s.area})`,
      who: 'Team',
      late: workingHours(s.createdAt, now) >= TEAM_REPLY_HOURS,
      tab: 'Royal Summons',
    })),
    ...bloods.map((p): BriefAction => ({
      key: `bloods_${p.memberId}`,
      text:
        p.hormoneBloods!.route === 'NURSE_VISIT'
          ? `Book a nurse to take ${name(p.memberId)}'s bloods (Happy Hormones)`
          : `Get ${name(p.memberId)}'s blood results in (Happy Hormones)`,
      who: 'Team',
      late: workingHours(p.hormoneBloods!.askedAt, now) >= TEAM_REPLY_HOURS,
      tab: 'The Blood Bank',
    })),
    ...toSend.map((r): BriefAction => ({
      key: `send_${r.id}`,
      text: `Send ${r.treatmentName} to ${r.memberName}${r.deliveryAddress ? '' : '. No delivery address yet, so phone them first'}`,
      who: 'Team',
      late: workingHours(r.approvedAt, now) >= SEND_HOURS,
      tab: 'Pens',
    })),
    ...out
      .filter((r) => r.sentAt && workingHours(r.sentAt, now) >= DELIVERY_HOURS)
      .map((r): BriefAction => ({
        key: `chase_${r.id}`,
        text: `Chase delivery of ${r.treatmentName} to ${r.memberName}${r.courierReference ? ` (${r.courierReference})` : ''}`,
        who: 'Team',
        late: true,
        tab: 'Pens',
      })),
    ...waitingOnTeam(store).map((i): BriefAction => ({
      key: i.key,
      text: `Reply to ${name(i.memberId)} about their delivery, waiting ${waitedLabel(workingHours(i.since, now))}`,
      who: 'Team',
      late: workingHours(i.since, now) >= TEAM_REPLY_HOURS,
      tab: 'Messages',
    })),
    ...members.flatMap((m) =>
      (m.penJourneys ?? []).flatMap((j) => {
        const stage = journeyStage(j, now);
        if (!stage.late || stage.who !== 'Doctor') return [];
        const pen = store.treatments[j.treatmentId]?.name ?? 'a pen';
        const text = j.decidedAt ? `${name(m.memberId)}: ${stage.label.toLowerCase()} (${pen})` : `${name(m.memberId)} has waited ${waitedLabel(workingHours(j.requestedAt, now))} for the doctor (${pen})`;
        return [{ key: `doc_${j.requestId}`, text, who: 'Doctor' as const, late: true, tab: 'Pens' as const }];
      }),
    ),
  ].sort((a, b) => Number(b.late) - Number(a.late) || b.who.localeCompare(a.who));

  const stages = Object.fromEntries(CUSTOMER_STAGES.map((s) => [s, 0])) as Record<CustomerStage, number>;
  for (const m of members) stages[customerStage(m)] += 1;

  return {
    actions,
    withDoctor: members.reduce((n, m) => n + (m.penJourneys ?? []).filter((j) => !j.decidedAt).length, 0),
    toSend: toSend.length,
    summons: summons.length,
    tip: tipActions.length,
    bloods: bloods.length,
    prickList: (() => {
      const on = Object.values(store.prickList).filter((e) => e.status === 'IN');
      return { total: on.length, thisWeek: on.filter((e) => e.createdAt >= weekAgo).length };
    })(),
    outForDelivery: out.length,
    deliveredThisWeek: releases.filter((r) => r.deliveredAt && r.deliveredAt >= weekAgo).length,
    newThisWeek: members.filter((m) => m.createdAt >= weekAgo).length,
    stages,
  };
}
