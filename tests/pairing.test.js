import assert from "node:assert/strict";
import test from "node:test";
import { chooseCouples, MIN_SCORE, shortlist } from "../lib/pairing.js";

const none = new Map();
const total = (couples, pairs) => couples.reduce((sum, [a, b]) =>
  sum + pairs.find((p) => [p.a, p.b].includes(a) && [p.a, p.b].includes(b)).score - MIN_SCORE + 1, 0);

function bestByBruteForce(pairs, used = new Set()) {
  let best = 0;
  pairs.forEach((p, i) => {
    if (p.score < MIN_SCORE || used.has(p.a) || used.has(p.b)) return;
    best = Math.max(best, p.score - MIN_SCORE + 1 + bestByBruteForce(pairs.slice(i + 1), new Set([...used, p.a, p.b])));
  });
  return best;
}

test("finds the best overall set of couples, with nobody matched twice", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let round = 0; round < 400; round++) {
    const pairs = [];
    for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) {
      if (random() < 0.6) pairs.push({ a: `p${a}`, b: `p${b}`, score: 50 + Math.floor(random() * 50) });
    }
    const couples = chooseCouples(pairs, none);
    assert.equal(new Set(couples.flat()).size, couples.length * 2);
    assert.equal(total(couples, pairs), bestByBruteForce(pairs));
  }
});

test("nobody is matched below the minimum", () => {
  assert.deepEqual(chooseCouples([{ a: "x", b: "y", score: MIN_SCORE - 1 }], new Map([["x", 50], ["y", 50]])), []);
});

test("waiting longer breaks near-ties", () => {
  const pairs = [{ a: "x", b: "new", score: 80 }, { a: "x", b: "waiting", score: 78 }];
  assert.deepEqual(chooseCouples(pairs, new Map([["waiting", 4]])).flat().sort(), ["waiting", "x"]);
});

test("the shortlist keeps each person's closest candidates", () => {
  const traits = new Map([["me", { t: 1 }]]);
  const pairs = [];
  for (let i = 0; i < 20; i++) { traits.set(`c${i}`, { t: 1 + i }); pairs.push({ a: "me", b: `c${i}` }); }
  assert.ok(shortlist(pairs, traits).some((p) => p.b === "c0"));
});
