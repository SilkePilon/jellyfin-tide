import type { HeroItem, JfItem } from '../types';

/** FNV-1a 32-bit string hash for deterministic daily/user seeding. */
export function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Fast deterministic PRNG (mulberry32) yielding [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Local calendar day key (`YYYY-MM-DD`) so Home feels fresh each day yet stable within a browsing session. */
export function dayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function dailyRng(userId: string, salt: string, now = new Date()): () => number {
  return mulberry32(hashSeed(`${dayKey(now)}:${userId}:${salt}`));
}

/** Deterministic Fisher–Yates shuffle using `rnd`. */
export function seededShuffle<T>(list: readonly T[], rnd: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Rotate a ranked list so high-ranking items stay near the top while still changing which titles lead each day.
 * Shuffles inside small tiers (tier 1: top `band`, tier 2: next `band * 2`, rest: remaining).
 */
export function tieredRotate<T>(list: readonly T[], rnd: () => number, band = 8): T[] {
  if (list.length <= 2) return [...list];
  const a = seededShuffle(list.slice(0, band), rnd);
  const b = seededShuffle(list.slice(band, band * 3), rnd);
  const c = seededShuffle(list.slice(band * 3), rnd);
  return [...a, ...b, ...c];
}

/**
 * Keep an active personal slide (resume / new episode) leading slot 0 when present, while rotating discovery
 * slides daily so the hero doesn't look frozen on the exact same title every visit.
 */
export function rotateHero(items: readonly HeroItem[], userId: string, now = new Date()): HeroItem[] {
  if (items.length <= 1) return [...items];
  const first = items[0]!;
  const keepLead = first.reason === 'resume' || first.reason === 'newEpisode';
  const rnd = dailyRng(userId, 'hero', now);
  if (keepLead) return [first, ...seededShuffle(items.slice(1), rnd)];
  const shift = Math.floor(rnd() * items.length);
  return [...items.slice(shift), ...items.slice(0, shift)];
}

/** Editorial eyebrow kicker for a Spotlight pick. */
export function spotlightKicker(item: JfItem, idx = 0): string {
  if (item.CriticRating && item.CriticRating >= 85) return 'CRITICALLY ACCLAIMED';
  if (item.CommunityRating && item.CommunityRating >= 8.2) return idx % 2 === 0 ? 'TONIGHT\u2019S PICK' : 'HIGHLY RATED';
  if (item.Type === 'Series') return 'BINGE-WORTHY SERIES';
  return idx % 2 === 0 ? 'TONIGHT\u2019S PICK' : 'WORTH A WATCH';
}
