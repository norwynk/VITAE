import { describe, expect, it } from 'vitest';
import RANGE from '../src/brand/range.json';
import { decisionEmail } from '../src/domain/decisionEmail';

describe('the email a member gets when their doctor decides', () => {
  const decisions = ['APPROVED', 'DECLINED', 'NEEDS_INFORMATION', 'ALTERNATIVE_RECOMMENDED'] as const;
  it.each(decisions)('%s says what happened and links to the account', (d) => {
    const { subject, text } = decisionEmail(d, 'Thandi', 'https://prick.co.za');
    expect(subject.length).toBeGreaterThan(10);
    expect(text).toContain('Hi Thandi,');
    expect(text).toMatch(/\/app/);
  });
  it.each(decisions)('%s never names a pen or an ingredient', (d) => {
    const { subject, text } = decisionEmail(d, '', 'https://prick.co.za');
    for (const p of RANGE.products) {
      expect(subject + text).not.toContain(p.name);
      expect(subject + text).not.toContain(p.active_ingredient);
    }
  });
});
