import { describe, expect, it } from 'vitest';
import { categoryFromScreening, matchFromScreening } from '../src/brand/match';
import { MEN_PENS } from '../src/brand/sides';

describe('likely pens from the screening', () => {
  it('puts the goal card first, then what they ticked', () => {
    expect(matchFromScreening({ goals: ['Skin and appearance', 'Sleep'], destination: 'skin' })).toEqual(['the-glow-up', 'skin-rewind', 'deep-sleep-rebuild']);
  });
  it('never suggests more than three, or the Reserve strength', () => {
    const all = matchFromScreening({ goals: ['Weight management', 'Body shape', 'Energy', 'Sleep'], destination: 'weight' });
    expect(all.length).toBe(3);
    expect(all).not.toContain('skin-rewind-reserve');
  });
  it('keeps men to the men’s range', () => {
    const men = matchFromScreening({ goals: ['Muscle and strength', 'Testosterone and drive', 'Sleep'], destination: 'energy', men: true });
    expect(men.length).toBeGreaterThan(0);
    for (const slug of men) expect(MEN_PENS).toContain(slug);
  });
  it('gives the pen finder its goal, so it never asks again', () => {
    expect(categoryFromScreening({ destination: 'skin' })).toBe('Appearance & Skin');
    expect(categoryFromScreening({ goals: ['Sleep'] })).toBe('Energy, Sleep & Recovery');
    expect(categoryFromScreening({})).toBeUndefined();
  });
});
