/**
 * Shared "mainstream-first, but not identical every time" selection helper.
 * Used by the recommendation engine (core/recommend.js) to blend popular /
 * strong-match / discovery buckets, and by Mood Discovery (pages/mood.js) to
 * pick a fresh display subset out of a larger cached artist pool without any
 * extra network cost. Kept in one place so both surfaces stay consistent.
 */

/** Weighted shuffle: higher `weight` items are *more likely* to sort earlier,
 *  never guaranteed to — real controlled randomness, not a fixed order. */
export function weightedShuffle(items, weightFn = () => 1) {
  return items
    .map((item) => ({ item, key: Math.random() ** (1 / Math.max(weightFn(item), 0.0001)) }))
    .sort((a, b) => b.key - a.key)
    .map((x) => x.item);
}

/**
 * Splits scored items into popular / strong-match / discovery buckets, then
 * weighted-shuffles within each bucket and interleaves them into one list of
 * `limit` items. `pinned` items (e.g. real collaborators) always lead,
 * unscored and un-shuffled, since they're a direct factual connection rather
 * than a scored guess.
 *
 * `isMainstream(item)` and `score(item)` are read off each item; items with
 * a high score AND mainstream=true land in "popular", high score alone lands
 * in "strong match", everything else is "discovery" — so discovery never
 * means "irrelevant", just "less familiar".
 */
const DEFAULT_PROPORTIONS = { popular: 0.45, strong: 0.35, discovery: 0.2 };

export function bucketAndShuffle(items, { score, isMainstream = () => false, limit = 8, pinned = [], proportions = DEFAULT_PROPORTIONS } = {}) {
  const pinnedKeys = new Set(pinned.map((p) => p.key));
  const rest = items.filter((i) => !pinnedKeys.has(i.key));

  const popular = [];
  const strongMatch = [];
  const discovery = [];
  rest.forEach((item) => {
    const s = score(item);
    if (s >= 0.6 && isMainstream(item)) popular.push(item);
    else if (s >= 0.45) strongMatch.push(item);
    else discovery.push(item);
  });

  const shuffledPopular = weightedShuffle(popular, score);
  const shuffledStrong = weightedShuffle(strongMatch, score);
  const shuffledDiscovery = weightedShuffle(discovery, score);

  const remaining = Math.max(limit - pinned.length, 0);
  // Split of whatever's left by `proportions` (default: roughly 45% popular / 35% strong
  // match / 20% discovery), topped up from whichever bucket still has stock if one runs
  // dry. Clamped to zero — rounding up two small shares (e.g. remaining=1) can otherwise
  // overshoot `remaining` and drive the third share negative, and a negative `slice` end
  // silently returns "all but the last N" instead of nothing.
  const wantPopular = Math.max(0, Math.ceil(remaining * proportions.popular));
  const wantStrong = Math.max(0, Math.ceil(remaining * proportions.strong));
  const wantDiscovery = Math.max(0, remaining - wantPopular - wantStrong);

  const picked = [
    ...shuffledPopular.slice(0, wantPopular),
    ...shuffledStrong.slice(0, wantStrong),
    ...shuffledDiscovery.slice(0, wantDiscovery),
  ];
  const usedKeys = new Set(picked.map((p) => p.key));
  // Top up from whichever bucket still has stock if one runs dry — but never dip into a
  // bucket the caller explicitly asked for almost none of (e.g. Hidden Gems asking for
  // ~0% "popular"): showing fewer picks than `limit` is correct, silently padding out with
  // a famous name that defeats the entire premise of a "discovery" section is not. Applied
  // per-bucket, not just to "popular" — a famous artist with a real-but-moderate Last.fm
  // match score lands in "strong match" regardless of fame, so a genuinely discovery-biased
  // caller needs that excluded from top-up too, not just the popular bucket.
  const topUpPools = [
    [shuffledPopular, proportions.popular],
    [shuffledStrong, proportions.strong],
    [shuffledDiscovery, proportions.discovery],
  ]
    .filter(([, share]) => share > 0.1)
    .map(([pool]) => pool);
  const leftovers = topUpPools.flat().filter((p) => !usedKeys.has(p.key));
  while (picked.length < remaining && leftovers.length) picked.push(leftovers.shift());

  return [...pinned, ...picked].slice(0, limit);
}
