/**
 * The member's email when their doctor decides. Plain text, no dependencies, so
 * the server sends it and the tests check it without the server's mail libraries.
 */
export type Decision = 'APPROVED' | 'DECLINED' | 'NEEDS_INFORMATION' | 'ALTERNATIVE_RECOMMENDED';

/**
 * What the member reads when their doctor decides. Says what happened and what
 * to do next; never names the pen or any health detail (email isn't private).
 */
export function decisionEmail(decision: Decision, firstName: string, site: string): { subject: string; text: string } {
  const hi = firstName ? `Hi ${firstName},` : 'Hi,';
  const sign = ['', 'The PRICK care team', '', 'For your privacy, the details are only in your account, never in email.'];
  switch (decision) {
    case 'APPROVED':
      return {
        subject: "You're approved. Your PRICK doctor said yes.",
        text: [hi, '', 'Good news: your doctor has approved your request.', '', 'Your care team will be in touch to arrange your pen. It arrives cold, with everything you need. Your plan and your doctor’s notes are in your account:', `${site}/app`, ...sign].join('\n'),
      };
    case 'NEEDS_INFORMATION':
      return {
        subject: 'Your PRICK doctor has a question',
        text: [hi, '', 'Before they decide, your doctor needs a little more from you. It usually takes a minute to answer.', '', 'Read their question and reply in your account:', `${site}/app`, ...sign].join('\n'),
      };
    case 'ALTERNATIVE_RECOMMENDED':
      return {
        subject: 'Your PRICK doctor suggests a better fit',
        text: [hi, '', 'Your doctor has reviewed your request and suggests a different option that suits you better.', '', 'See what they suggest, and request it in one tap, in your account:', `${site}/app`, ...sign].join('\n'),
      };
    case 'DECLINED':
      return {
        subject: 'An update on your PRICK request',
        text: [hi, '', 'Your doctor has reviewed your request and decided it isn’t right for you at the moment.', '', 'Their note, and what you can do next, are in your account. If you have questions, message your doctor there:', `${site}/app`, ...sign].join('\n'),
      };
  }
}
