import maxWeightMatching from "./blossom.js";

export const MIN_SCORE = 65; // below this, waiting is better than an introduction
const CANDIDATES = 8;        // people the AI looks at for each person

/** Pairs worth a closer look: those among the best fits for either person. */
export function shortlist(pairs) {
  const byPerson = new Map();
  for (const pair of pairs) for (const id of [pair.a, pair.b]) byPerson.set(id, [...(byPerson.get(id) ?? []), pair]);
  const keep = new Set();
  for (const list of byPerson.values()) list.sort((p, q) => q.fit.total - p.fit.total).slice(0, CANDIDATES).forEach((p) => keep.add(p));
  return [...keep];
}

/**
 * Choose couples so that the whole group does best, with nobody in two couples.
 * Weight counts quality above the minimum, so one excellent match beats two
 * mediocre ones. Each week spent waiting adds a little, up to 10 points.
 */
export function chooseCouples(scored, weeksWaiting) {
  const good = scored.filter((p) => p.score >= MIN_SCORE);
  const ids = [...new Set(good.flatMap((p) => [p.a, p.b]))];
  const index = new Map(ids.map((id, i) => [id, i]));
  const bonus = (id) => Math.min(5, weeksWaiting.get(id) ?? 0);
  const edges = good.map((p) => [
    index.get(p.a), index.get(p.b),
    p.score - MIN_SCORE + 1 + bonus(p.a) + bonus(p.b),
  ]);
  return maxWeightMatching(edges, false)
    .flatMap((mate, i) => (mate > i ? [[ids[i], ids[mate]]] : []));
}
