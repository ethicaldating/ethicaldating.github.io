// The questions, how they're scored, and how well two people's answers fit.
// Used by both the website and the API.

export const INTERESTS = ["Cooking", "Hiking", "Live music", "Reading", "Board games", "Football", "Yoga", "Travel", "Gardening", "Films", "Dancing", "Running", "Art", "Video games", "Cycling", "Baking", "Languages", "Volunteering", "Photography", "Swimming", "Coffee", "Dogs", "Cats", "Theatre", "Climbing", "Tech", "History", "Podcasts", "Crafts", "Camping"];
export const PROMPTS = ["A really good ordinary day for me", "I can be hard to live with because", "I'd love to meet someone who"];
export const ENDINGS = {
  future: "We wanted different futures", talk: "We couldn't talk things through", trust: "Trust was broken",
  apart: "We grew apart", distance: "Distance or timing", closeness: "One of us needed more closeness",
  spark: "The attraction wasn't there", first: "I haven't had a relationship yet",
};

// [question, scale, reversed]
export const TESTS = {
  // Mini-IPIP (Donnellan et al., 2006), from the public-domain International Personality Item Pool.
  personality: { title: "Your personality", items: [
    ["I am the life of the party.", "outgoing"],
    ["I sympathize with others' feelings.", "warm"],
    ["I get chores done right away.", "organised"],
    ["I have frequent mood swings.", "sensitive"],
    ["I have a vivid imagination.", "imaginative"],
    ["I don't talk a lot.", "outgoing", true],
    ["I am not interested in other people's problems.", "warm", true],
    ["I often forget to put things back in their proper place.", "organised", true],
    ["I am relaxed most of the time.", "sensitive", true],
    ["I am not interested in abstract ideas.", "imaginative", true],
    ["I talk to a lot of different people at parties.", "outgoing"],
    ["I feel others' emotions.", "warm"],
    ["I like order.", "organised"],
    ["I get upset easily.", "sensitive"],
    ["I have difficulty understanding abstract ideas.", "imaginative", true],
    ["I keep in the background.", "outgoing", true],
    ["I am not really interested in others.", "warm", true],
    ["I make a mess of things.", "organised", true],
    ["I seldom feel blue.", "sensitive", true],
    ["I do not have a good imagination.", "imaginative", true],
  ] },
  // Written for this app, around the two dimensions of adult attachment research.
  closeness: { title: "How you get close", items: [
    ["I often worry that a partner will lose interest in me.", "reassurance"],
    ["I find it hard to depend on a partner.", "space"],
    ["When a partner is quiet, I assume I did something wrong.", "reassurance"],
    ["I keep my deeper feelings to myself.", "space"],
    ["I need to hear often that I'm loved.", "reassurance"],
    ["I pull back when someone gets very close.", "space"],
    ["I feel secure even when we spend time apart.", "reassurance", true],
    ["I find it easy to ask a partner for help.", "space", true],
  ] },
  // Written for this app. Here each answer is compared directly.
  life: { title: "Life together", items: [
    ["Faith or spirituality guides how I live.", "faith"],
    ["I want to live close to my family.", "family nearby"],
    ["I'd rather save money than spend it on experiences.", "saving money"],
    ["My career comes first for the next few years.", "career first"],
    ["My ideal weekend is out with lots of people.", "social weekends"],
    ["I need a tidy home to relax.", "tidy home"],
    ["I'd happily move to another country.", "moving abroad"],
    ["I want to talk a disagreement through the same day.", "resolving conflict quickly"],
    ["A partner should share my political views.", "shared politics"],
    ["I want to spend most of my free time with my partner.", "time together"],
  ] },
};

export const AVATAR_PARTS = 10;
const whole = (length, min, max) => (v) => Array.isArray(v) && v.length === length && v.every((n) => Number.isInteger(n) && n >= min && n <= max);
const text = (v, min, max) => typeof v === "string" && v.trim().length >= min && v.length <= max;

/** Every part of a profile, in the order people fill them in, with its check. */
export const PARTS = {
  avatar: whole(AVATAR_PARTS, 0, 30),
  interests: (v) => Array.isArray(v) && v.length >= 3 && v.length <= 6 && new Set(v).size === v.length && v.every((x) => INTERESTS.includes(x)),
  answers: (v) => Array.isArray(v) && v.length === PROMPTS.length && v.every((x) => text(x, 15, 300)),
  past: (v) => v && Object.hasOwn(ENDINGS, v.reason) && text(v.text, 0, 1000) && Object.keys(v).length === 2,
  personality: whole(TESTS.personality.items.length, 1, 5),
  closeness: whole(TESTS.closeness.items.length, 1, 5),
  life: whole(TESTS.life.items.length, 1, 5),
};

/** Scores from 0 to 100 for each scale in a test. */
export function scores(test, answers) {
  const scales = {};
  TESTS[test].items.forEach(([, scale, reversed], i) => (scales[scale] ??= []).push(reversed ? 6 - answers[i] : answers[i]));
  return Object.fromEntries(Object.entries(scales).map(([k, v]) => [k, Math.round((v.reduce((a, b) => a + b) / v.length - 1) * 25)]));
}

/** How well two people's test results fit, from 0 to 100. */
export function fit(a, b) {
  const alike = (test) => {
    const [x, y] = [scores(test, a[test]), scores(test, b[test])];
    const gaps = Object.keys(x).map((k) => Math.abs(x[k] - y[k]));
    return 100 - gaps.reduce((p, q) => p + q) / gaps.length;
  };
  // The hard combination is one person needing reassurance while the other needs space.
  const [x, y] = [scores("closeness", a.closeness), scores("closeness", b.closeness)];
  const strain = Math.max(x.reassurance * y.space, y.reassurance * x.space) / 100;
  const result = { personality: Math.round(alike("personality")), closeness: Math.round(100 - strain), life: Math.round(alike("life")) };
  return { ...result, total: Math.round(result.life * .5 + result.closeness * .3 + result.personality * .2) };
}

/** What the weekly AI scoring sees: test results only. No name, age, place or written answers. */
export function anonymous(about, endings) {
  const list = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(", ");
  return `Personality: ${list(scores("personality", about.personality))}. Closeness: needs ${list(scores("closeness", about.closeness))}. ` +
    `Life: ${list(scores("life", about.life))}. Past relationships ended because: ${[about.past.reason, ...endings].map((k) => ENDINGS[k]).join("; ")}.`;
}
