'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSignedIn } from '@/hooks/useSignedIn';
import { rememberedGoals } from '@/hooks/useScreening';

/**
 * Where "Get this pen" goes: straight to the account for someone who has
 * screened or signed in, or into the screening with this pen already chosen.
 * Never a sign-in screen for someone who doesn't have an account yet.
 */
export function usePenHref(slug: string): string {
  const signedIn = useSignedIn();
  const [screened, setScreened] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setScreened(rememberedGoals() !== null);
  }, []);
  return signedIn || screened ? `/app?pen=${slug}` : `/start?pen=${slug}`;
}

export function ShortlistButton({ slug, name, className = 'btn small' }: { slug: string; name: string; className?: string }) {
  const href = usePenHref(slug);
  return (
    <Link href={href} className={className} aria-label={`Get ${name}`}>
      Get this pen
    </Link>
  );
}
