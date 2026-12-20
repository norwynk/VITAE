import type { Metadata } from 'next';
import { JustTheTipPage } from '@/components/JustTheTipPage';

export const metadata: Metadata = {
  title: 'Just the Tip',
  description: 'Your Prick Score, 30 minutes with one of PRICK’s two owners, a plan written for you, and proof a month in. R399.',
  alternates: { canonical: '/just-the-tip' },
};

export default function JustTheTip() {
  return <JustTheTipPage />;
}
