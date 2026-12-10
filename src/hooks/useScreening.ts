'use client';
import { useCallback, useSyncExternalStore } from 'react';
import type { IntakeAnswers } from '@/domain/intake';

/**
 * The questionnaire in progress, kept on this device until the member has an
 * account and sends it. Never holds an identity number. Cleared on submit.
 */
export interface ScreeningState {
  answers: IntakeAnswers;
  /** Pen-specific answers, keyed by question id. */
  penAnswers: Record<string, string>;
  letClinicianSuggest: boolean;
  /** The goal they are heading for (a goal slug, or "unsure"). */
  destination?: string;
  /** "known" when it came from the goal cards, the quiz or a pen page; "asked" when they chose it here. */
  destinationFrom?: 'known' | 'asked';
  /** The pens (and side) "What would you like help with?" was last filled in from. */
  helpFor?: string;
  /** The pen they're requesting (a slug), chosen at the end of the screening. Sent with it. */
  pens?: string[];
  /** Asked for every question, the optional ones too. Off by default: the quick version asks only what the clinician needs. */
  full?: boolean;
  /** Index of the screen they reached. */
  step: number;
  completedAt?: string;
}

const KEY = 'prick:screening';
/** What they said they're after, kept after the screening is sent so nobody is asked again. No health answers. */
const GOALS_KEY = 'prick:goals';
const EVENT = 'prick:screening';
const EMPTY: ScreeningState = { answers: {}, penAnswers: {}, letClinicianSuggest: false, step: 0 };

let cache: { raw: string | null; value: ScreeningState } = { raw: null, value: EMPTY };

function snapshot(): ScreeningState {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    raw = null;
  }
  if (raw !== cache.raw) {
    let value = EMPTY;
    try {
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && parsed.answers && typeof parsed.answers === 'object') value = { ...EMPTY, ...parsed };
    } catch {
      value = EMPTY;
    }
    cache = { raw, value };
  }
  return cache.value;
}

function write(next: ScreeningState | null) {
  try {
    if (next) window.localStorage.setItem(KEY, JSON.stringify(next));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage unavailable (private mode): answers live for this visit only.
    cache = { raw: next ? JSON.stringify(next) : null, value: next ?? EMPTY };
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export interface RememberedGoals {
  goals: string[];
  destination?: string;
}

/** What they're after: from the screening in progress, or the one they last sent on this device. */
export function rememberedGoals(): RememberedGoals | null {
  const now = snapshot();
  const goals = Array.isArray(now.answers.goals) ? now.answers.goals.filter((g): g is string => typeof g === 'string') : [];
  if (goals.length || now.destination) return { goals, destination: now.destination };
  try {
    const saved = JSON.parse(window.localStorage.getItem(GOALS_KEY) ?? 'null');
    if (saved && Array.isArray(saved.goals)) return { goals: saved.goals.filter((g: unknown): g is string => typeof g === 'string'), destination: typeof saved.destination === 'string' ? saved.destination : undefined };
  } catch {
    // Nothing saved.
  }
  return null;
}

/** A pen request that didn't send with the screening, kept so the account can send it. */
const PENDING_KEY = 'prick:pending-request';
export interface PendingRequest {
  slug: string;
  penAnswers: Record<string, string>;
}
export function savePendingRequest(p: PendingRequest) {
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify(p));
  } catch {
    // Storage unavailable: the account still offers the pens.
  }
}
export function pendingRequest(): PendingRequest | null {
  try {
    const p = JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? 'null');
    return p && typeof p.slug === 'string' ? { slug: p.slug, penAnswers: p.penAnswers ?? {} } : null;
  } catch {
    return null;
  }
}
export function clearPendingRequest() {
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** A screening was sent from this device before. */
export function screeningSentBefore(): boolean {
  try {
    return Boolean(JSON.parse(window.localStorage.getItem(GOALS_KEY) ?? 'null')?.sentAt);
  } catch {
    return false;
  }
}

export function useScreening() {
  const state = useSyncExternalStore(subscribe, snapshot, () => EMPTY);
  const update = useCallback((patch: Partial<ScreeningState> | ((s: ScreeningState) => Partial<ScreeningState>)) => {
    const now = snapshot();
    write({ ...now, ...(typeof patch === 'function' ? patch(now) : patch) });
  }, []);
  const clear = useCallback(() => write(null), []);
  /** Sent: clear the answers, but remember what they're after. */
  const done = useCallback(() => {
    const goals = rememberedGoals();
    try {
      window.localStorage.setItem(GOALS_KEY, JSON.stringify({ goals: goals?.goals ?? [], destination: goals?.destination, sentAt: new Date().toISOString() }));
    } catch {
      // Storage unavailable: nothing to remember.
    }
    write(null);
  }, []);
  return { state, update, clear, done, complete: Boolean(state.completedAt) };
}
