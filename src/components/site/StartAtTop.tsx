'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

/**
 * A new page opens at the top. Next.js keeps the scroll position when the new
 * page is still "visible", so tapping a card halfway down the homepage landed
 * people at the bottom of the screening on a phone. Back and forward keep
 * their place, and links to a #section still go to it.
 */
export function StartAtTop() {
  const pathname = usePathname();
  const first = useRef(true);
  const popped = useRef(false);
  useEffect(() => {
    const onPop = () => {
      popped.current = true;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (popped.current) {
      popped.current = false;
      return;
    }
    if (window.location.hash) return;
    window.scrollTo(0, 0);
    // Once more after Next.js has finished its own scroll handling for this page.
    const frame = window.requestAnimationFrame(() => window.scrollTo(0, 0));
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);
  return null;
}
