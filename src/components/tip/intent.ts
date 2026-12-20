/** Set by the Just the Tip page (or ?tip=1), so the account opens on Just the Tip after signing up. */
export const TIP_INTENT_KEY = 'prick.tip';

export function tipIntent(): boolean {
  if (typeof window === 'undefined') return false;
  if (new URLSearchParams(window.location.search).get('tip') === '1') {
    try {
      window.localStorage.setItem(TIP_INTENT_KEY, '1');
    } catch {}
    return true;
  }
  try {
    return window.localStorage.getItem(TIP_INTENT_KEY) === '1';
  } catch {
    return false;
  }
}
