/**
 * Staff emails, and the member's email when their doctor decides. They say
 * that something happened and link to the secure workspace; screening
 * answers never go in an email.
 *
 * The sending account is the MAIL_LOGIN secret: "address app-password"
 * (a Gmail address and its Google app password). "none" switches emails off.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { createTransport } from 'nodemailer';
import type { Command } from '../../src/domain/commands';
import { isRepeatRoute } from '../../src/domain/intake';
import { isFlagged, penQuestion } from '../../src/domain/penQuestions';
import type { HealthAssessment, MemberRecord, MessageThread, PenRelease, Role } from '../../src/domain/model';

export const MAIL_LOGIN = defineSecret('MAIL_LOGIN');
// The public site address (functions/.env SITE_URL); the App Hosting address until the domain is linked.
const SITE = (process.env.SITE_URL || 'https://prick-site--prick-c3c43.europe-west4.hosted.app').replace(/\/+$/, '');

export async function send(to: string[], subject: string, text: string) {
  const login = MAIL_LOGIN.value().trim();
  const recipients = [...new Set(to.filter(Boolean))];
  if (!login || login === 'none' || !recipients.length) {
    logger.info('Email skipped', { subject, reason: !recipients.length ? 'no recipients' : 'no sending account' });
    return;
  }
  const { user, pass } = parseLogin(login);
  const transport = createTransport({ service: 'gmail', auth: { user, pass } });
  try {
    await transport.sendMail({ from: `PRICK <${user}>`, to: recipients, subject, text });
  } catch (e) {
    // Say what Gmail was given (never the password itself), so a wrong format is obvious.
    if ((e as { code?: string }).code === 'EAUTH') {
      throw new Error(
        `Gmail refused the login for "${user}" with a ${pass.length}-character password. An app password is exactly 16 letters. Check the address, then create a new app password and save it again.`,
      );
    }
    throw e;
  }
}

/** "address app-password", forgiving stray quotes, a colon instead of a space, and anything that isn't a letter in the password. */
export function parseLogin(raw: string): { user: string; pass: string } {
  const login = raw.trim().replace(/^["']|["']$/g, '').trim();
  // A Gmail address can run straight into the password (a missed space); anything else needs a space or colon.
  const match = /^(\S+@(?:gmail|googlemail)\.com)[\s:]*(.+)$/i.exec(login) ?? /^(\S+@\S+?)[\s:]+(.+)$/.exec(login);
  if (!match) throw new Error('The sending account should be saved as the email address, a space, then the app password.');
  // App passwords are letters only; drop anything pasted along with them (spaces, quotes, invisible characters).
  return { user: match[1], pass: match[2].replace(/[^A-Za-z0-9]/g, '') };
}

export async function emailsFor(db: Firestore, roles: Role[]): Promise<string[]> {
  const snap = await db.collection('users').where('role', 'in', roles).get();
  return snap.docs.map((d) => d.get('email') as string).filter(Boolean);
}

async function clinicianEmailsFor(db: Firestore, memberId: string): Promise<string[]> {
  const assignments = await db.collection('providerAssignments').where('memberId', '==', memberId).where('active', '==', true).get();
  const users = await Promise.all(assignments.docs.map((a) => db.doc(`users/${a.get('clinicianId')}`).get()));
  return users.map((u) => u.get('email') as string).filter(Boolean);
}

/**
 * The admin's email check: same sending account and route as the real
 * alerts, sent only to the admin who clicked (never the clinician), clearly
 * marked as a test. Throws with the reason if it can't send.
 */
export async function sendTestEmail(requestedBy: string): Promise<{ from: string; to: string[] }> {
  const login = MAIL_LOGIN.value().trim();
  if (!login || login === 'none') throw new Error('No sending account is set up yet (the MAIL_LOGIN secret).');
  if (!requestedBy.includes('@')) throw new Error('Your account has no email address to send the test to.');
  const to = [requestedBy];
  await send(
    to,
    '[TEST] PRICK email check: please ignore',
    [
      'This is a test. Please ignore it.',
      '',
      'You sent this from the admin page to check that PRICK alerts reach your inbox.',
      '',
      'If you can read this, emails are working. Real alerts look like "New screening: [name]" and never contain health details.',
      '',
      `${SITE}/app`,
    ].join('\n'),
  );
  return { from: parseLogin(login).user, to };
}

/** So the admin can write to someone personally. Contact details only. */
const contactLines = (member: MemberRecord | undefined) => [`Email: ${member?.email || 'not given'}`, `Mobile: ${member?.phone ?? 'not given'}`];

type Decision = 'APPROVED' | 'DECLINED' | 'NEEDS_INFORMATION' | 'ALTERNATIVE_RECOMMENDED';

/**
 * What the member reads when their doctor decides. Says what happened and what
 * to do next; never names the pen or any health detail (email isn't private).
 */
export function decisionEmail(decision: Decision, firstName: string): { subject: string; text: string } {
  const hi = firstName ? `Hi ${firstName},` : 'Hi,';
  const sign = ['', 'The PRICK care team', '', 'For your privacy, the details are only in your account, never in email.'];
  switch (decision) {
    case 'APPROVED':
      return {
        subject: "You're approved. Your PRICK doctor said yes.",
        text: [hi, '', 'Good news: your doctor has approved your request.', '', 'Your care team will be in touch to arrange your pen. It arrives cold, with everything you need. Your plan and your doctor’s notes are in your account:', `${SITE}/app`, ...sign].join('\n'),
      };
    case 'NEEDS_INFORMATION':
      return {
        subject: 'Your PRICK doctor has a question',
        text: [hi, '', 'Before they decide, your doctor needs a little more from you. It usually takes a minute to answer.', '', 'Read their question and reply in your account:', `${SITE}/app`, ...sign].join('\n'),
      };
    case 'ALTERNATIVE_RECOMMENDED':
      return {
        subject: 'Your PRICK doctor suggests a better fit',
        text: [hi, '', 'Your doctor has reviewed your request and suggests a different option that suits you better.', '', 'See what they suggest, and request it in one tap, in your account:', `${SITE}/app`, ...sign].join('\n'),
      };
    case 'DECLINED':
      return {
        subject: 'An update on your PRICK request',
        text: [hi, '', 'Your doctor has reviewed your request and decided it isn’t right for you at the moment.', '', 'Their note, and what you can do next, are in your account. If you have questions, message your doctor there:', `${SITE}/app`, ...sign].join('\n'),
      };
  }
}

/** The member hears the moment their doctor decides. Never throws. */
export async function notifyMemberDecision(db: Firestore, command: Command) {
  if (command.type !== 'review') return;
  try {
    const member = (await db.doc(`members/${command.memberId}`).get()).data() as MemberRecord | undefined;
    if (!member?.email) return;
    const { subject, text } = decisionEmail(command.decision, member.firstName);
    await send([member.email], subject, text);
  } catch (e) {
    logger.warn('Decision email failed', e);
  }
}

/** After a command succeeds: tell the people who need to act. Never throws. */
/** Someone asked us to phone them about the Royal Prick: tell the admins at once, while they're keen. Contact details only. */
export async function notifyRoyalSummons(db: Firestore, s: { name: string; phone: string; area: string }) {
  try {
    await send(
      await emailsFor(db, ['SUPER_ADMIN']),
      `Royal Prick: please phone ${s.name}`,
      [
        `${s.name} asked us to phone them about the Royal Prick Experience.`,
        '',
        `Phone: ${s.phone}`,
        `Area: ${s.area}`,
        '',
        `It's on the admin page too, where you can mark it as called: ${SITE}/app`,
      ].join('\n'),
    );
  } catch (e) {
    logger.warn('Royal summons email failed', e);
  }
}

export async function notifyTeam(db: Firestore, command: Command, memberId: string | undefined, resultId: string | undefined, actorRole: Role) {
  try {
    if (command.type === 'onboard' && memberId) {
      const member = (await db.doc(`members/${memberId}`).get()).data() as MemberRecord | undefined;
      const name = member ? `${member.firstName} ${member.lastName}`.trim() : 'A new member';
      const assessment = resultId ? ((await db.doc(`healthAssessments/${resultId}`).get()).data() as HealthAssessment | undefined) : undefined;
      const flagged = assessment?.penAnswers?.filter((a) => a.flagged).length ?? 0;
      const repeat = assessment?.intake ? isRepeatRoute(assessment.intake.answers) : false;
      const what = repeat ? 'an existing script to verify' : 'a completed screening';
      await send(
        await clinicianEmailsFor(db, memberId),
        repeat ? `Script to verify: ${name}` : `New screening: ${name}`,
        [
          `${name} has sent you ${what}.`,
          ...(flagged ? [`${flagged} answer${flagged === 1 ? '' : 's'} flagged for you to look at.`] : []),
          '',
          `Open your clinician workspace to review it: ${SITE}/app`,
          '',
          'For privacy, health details are only in the workspace, never in email.',
        ].join('\n'),
      );
      await send(
        await emailsFor(db, ['SUPER_ADMIN']),
        `${repeat ? 'Script' : 'Screening'} sent to the clinician: ${name}`,
        [`${name} has sent ${what} to their clinician.`, '', ...contactLines(member), '', "You'll get another email if a pen is approved.", '', `${SITE}/app`].join('\n'),
      );
    }

    // An existing member's new screening, or a pen added from their account: the clinician has something to review.
    if ((command.type === 'rescreen' || command.type === 'request') && memberId) {
      const member = (await db.doc(`members/${memberId}`).get()).data() as MemberRecord | undefined;
      const name = member ? `${member.firstName} ${member.lastName}`.trim() : 'A member';
      const ids = command.type === 'request' ? [command.treatmentId] : command.treatmentIds;
      const pens = (await Promise.all(ids.map((id) => db.doc(`treatments/${id}`).get()))).map((t) => (t.get('name') as string) || 'a pen');
      const assessment =
        command.type === 'rescreen' && resultId ? ((await db.doc(`healthAssessments/${resultId}`).get()).data() as HealthAssessment | undefined) : undefined;
      const flagged =
        command.type === 'rescreen'
          ? (assessment?.penAnswers?.filter((a) => a.flagged).length ?? 0)
          : command.penAnswers.filter((a) => {
              const q = penQuestion(a.questionId);
              return q && isFlagged(q, a.answer);
            }).length;
      const asks = pens.length ? `asked for ${pens.join(' and ')}` : 'asked you to suggest a pen';
      await send(
        await clinicianEmailsFor(db, memberId),
        command.type === 'rescreen' ? `Updated screening: ${name}` : `New pen request: ${name}`,
        [
          command.type === 'rescreen' ? `${name} has sent you an updated screening and ${asks}.` : `${name} has ${asks}.`,
          ...(flagged ? [`${flagged} answer${flagged === 1 ? '' : 's'} flagged for you to look at.`] : []),
          '',
          `Open your clinician workspace to review it: ${SITE}/app`,
          '',
          'For privacy, health details are only in the workspace, never in email.',
        ].join('\n'),
      );
      if (command.type === 'rescreen') {
        await send(
          await emailsFor(db, ['SUPER_ADMIN']),
          `Screening sent to the clinician: ${name}`,
          [`${name} has sent an updated screening to their clinician.`, '', ...contactLines(member), '', `${SITE}/app`].join('\n'),
        );
      }
    }

    // A member writing in: the clinician is told at once, whatever the day. The words stay in the workspace.
    if (command.type === 'message' && actorRole === 'MEMBER' && memberId && resultId) {
      const thread = (await db.doc(`messageThreads/${resultId}`).get()).data() as MessageThread | undefined;
      if (thread && thread.topic !== 'ORDER_DELIVERY') {
        const member = (await db.doc(`members/${memberId}`).get()).data() as MemberRecord | undefined;
        const name = member ? `${member.firstName} ${member.lastName}`.trim() : 'A member';
        await send(
          await clinicianEmailsFor(db, memberId),
          `${thread.escalated ? 'Urgent message' : 'New message'}: ${name}`,
          [
            `${name} has sent you ${thread.escalated ? 'an urgent message' : 'a message'}.`,
            '',
            `Open your clinician workspace to read it: ${SITE}/app`,
            '',
            'For privacy, health details are only in the workspace, never in email.',
          ].join('\n'),
        );
      }
    }

    if (command.type === 'review' && command.decision === 'APPROVED' && resultId) {
      const snap = await db.collection('penReleases').where('approvalId', '==', resultId).limit(1).get();
      const r = snap.docs[0]?.data() as PenRelease | undefined;
      if (!r) return;
      const a = r.deliveryAddress;
      await send(
        await emailsFor(db, ['SUPER_ADMIN', 'OPERATIONS']),
        `Approved: ${r.treatmentName} for ${r.memberName}`,
        [
          `${r.approvedByName} approved ${r.treatmentName} for ${r.memberName}.`,
          '',
          `Quantity: ${r.quantity} pen${r.quantity === 1 ? '' : 's'}`,
          `Dose: ${r.dose}`,
          ...(r.instructions ? [`Instructions: ${r.instructions}`] : []),
          `Start date: ${r.startDate}`,
          '',
          `Phone: ${r.phone ?? 'not given'}`,
          `Email: ${r.email ?? 'not given'}`,
          a
            ? `Delivery: ${a.recipient}, ${a.line1}${a.line2 ? `, ${a.line2}` : ''}, ${a.suburb}, ${a.city}, ${a.province}, ${a.postalCode} (${a.phone})`
            : 'Delivery address: not saved yet. Contact them to arrange it.',
          '',
          `When it's on its way, mark it as sent in the admin workspace: ${SITE}/app`,
        ].join('\n'),
      );
    }
  } catch (e) {
    logger.warn('Team email failed', e);
  }
}
