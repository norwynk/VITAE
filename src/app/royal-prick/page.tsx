import type { Metadata } from 'next';
import { RoyalPrickPage } from '@/components/RoyalPrickPage';

export const metadata: Metadata = {
  title: 'The Royal Prick Experience',
  description: 'The hands-on way to start: a nurse at your door for your first dose, your doctor one-on-one, and optional bloods before and after so you can see what changed.',
  alternates: { canonical: '/royal-prick' },
};

export default function RoyalPrick() {
  return <RoyalPrickPage />;
}
