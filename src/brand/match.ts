/**
 * Likely pens from the screening itself, so nobody is asked "what are you
 * after?" twice. A consumer starting point only: the clinician decides what,
 * if anything, is right. Built from what they ticked under "What would you
 * like help with?" and the goal card they came in on.
 */
import { goalBySlug } from './goals';
import { MEN_PENS } from './sides';
import { QUIZ_PENS } from './quiz';

/** Each answer to "What would you like help with?", and the pens that speak to it, best first. */
const PENS_FOR: Record<string, string[]> = {
  'Weight management': ['craving-control', 'slow-and-steady', 'momentum'],
  'Body shape': ['body-sculpt', 'momentum'],
  'Skin and appearance': ['the-glow-up', 'skin-rewind', 'holiday-tan'],
  Energy: ['all-day-energy', 'age-defiance'],
  Sleep: ['deep-sleep-rebuild'],
  Recovery: ['rapid-recovery'],
  Hormones: ['hormone-reset'],
  Libido: ['bedroom-confidence'],
  Focus: ['sharp-mind'],
  'Gut health': ['gut-reset'],
  'General wellbeing': ['age-defiance', 'all-day-energy'],
  // The men's words.
  'Muscle and strength': ['body-sculpt', 'rapid-recovery'],
  'Fat loss and definition': ['body-sculpt'],
  'Testosterone and drive': ['full-throttle', 'hormone-reset'],
};

export const MAX_MATCHES = 3;

/**
 * Up to three pen slugs, best first. The goal card they came in on counts most,
 * then everything they ticked. Men only see the men's range.
 */
export function matchFromScreening({ goals = [], destination, men = false }: { goals?: string[]; destination?: string; men?: boolean }): string[] {
  const allowed = new Set(QUIZ_PENS.map((p) => p.id).filter((id) => !men || MEN_PENS.includes(id)));
  const order = QUIZ_PENS.map((p) => p.id);
  const score = new Map<string, number>();
  const add = (id: string, points: number) => {
    if (allowed.has(id)) score.set(id, (score.get(id) ?? 0) + points);
  };
  const card = goalBySlug(destination);
  // The goal card's own category leads.
  if (card) for (const p of QUIZ_PENS) if (p.category === card.category) add(p.id, 1);
  for (const g of goals) (PENS_FOR[g] ?? []).forEach((id, i) => add(id, 3 - Math.min(i, 2)));
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))
    .slice(0, MAX_MATCHES)
    .map(([id]) => id);
}

/** The quiz's goal (a range category) from the screening, so the pen finder can skip "What are you after?". */
export function categoryFromScreening({ goals = [], destination }: { goals?: string[]; destination?: string }): string | undefined {
  const card = goalBySlug(destination);
  if (card) return card.category;
  const first = goals.flatMap((g) => PENS_FOR[g] ?? [])[0];
  return QUIZ_PENS.find((p) => p.id === first)?.category;
}
