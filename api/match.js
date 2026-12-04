import { mail } from "../lib/auth.js";
import { ask, sql } from "../lib/common.js";
import { chooseCouples, shortlist } from "../lib/pairing.js";
import { anonymous, fit } from "../quiz.js";

const JUDGE = `You judge long-term compatibility for a dating service, from anonymous test results scored 0 to 100. For each listed pair, estimate from 0 to 100 how likely the two are to build a happy relationship lasting many years.

Weigh compatible lives and values most, then how their needs for reassurance and space meet, then whether the pair would repeat what ended past relationships. Personalities don't need to be alike. Use the whole range: 50 is no particular fit, 65 is worth a first conversation, 85 is rare. Judge each pair on its own.`;

const schema = {
  type: "object", required: ["scores"],
  properties: { scores: { type: "array", items: {
    type: "object", required: ["pair", "score"], properties: { pair: { type: "integer" }, score: { type: "integer" } } } } },
};

// Vercel calls this once a week (see vercel.json) and sends CRON_SECRET.
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Forbidden", { status: 403 });
  if (!process.env.GEMINI_API_KEY) return Response.json({ matching: "off" }); // still collecting profiles
  const started = Date.now();

  const people = new Map((await sql(`select e.user_id, e.about, e.waiting_since, u.email,
      array(select kind from reflections r where r.user_id = e.user_id and kind is not null) as endings
    from eligible e join users u on u.id = e.user_id`)).map((p) => [p.user_id, p]));
  const [{ pairs }] = await sql("select candidate_pairs() as pairs");
  const chosen = shortlist(pairs.filter((p) => people.has(p.a) && people.has(p.b))
    .map((p) => ({ ...p, fit: fit(people.get(p.a).about, people.get(p.b).about) })));

  // The score is half test fit, half AI. If the AI is unavailable, the tests decide alone.
  let scoredByAI = 0;
  for (const p of chosen) p.score = p.fit.total;
  for (let i = 0; i < chosen.length && Date.now() < started + 180_000; i += 50) {
    const batch = chosen.slice(i, i + 50);
    const ids = [...new Set(batch.flatMap((p) => [p.a, p.b]))];
    const input = `People:\n${ids.map((id, n) => `${n}. ${anonymous(people.get(id).about, people.get(id).endings)}`).join("\n")}\n\n` +
      `Pairs:\n${batch.map((p, n) => `pair ${n}: person ${ids.indexOf(p.a)} and person ${ids.indexOf(p.b)}`).join("\n")}`;
    try {
      const seen = new Set();
      for (const { pair, score } of (await ask(JUDGE, input, schema)).scores) {
        if (!batch[pair] || seen.has(pair) || !(score >= 0 && score <= 100)) continue;
        seen.add(pair);
        batch[pair].score = Math.round((batch[pair].fit.total + score) / 2);
        scoredByAI++;
      }
    } catch (e) { console.error(e); }
  }

  const weeks = new Map([...people].map(([id, p]) => [id, Math.floor((Date.now() - p.waiting_since) / 6048e5)]));
  let matched = 0;
  for (const [a, b] of chooseCouples(chosen, weeks)) {
    const pair = chosen.find((p) => [p.a, p.b].includes(a) && [p.a, p.b].includes(b));
    const [{ made }] = await sql("select make_match($1, $2, $3) as made", a, b, pair.fit);
    if (!made) continue;
    matched++;
    await Promise.all([a, b].map((id) => mail(people.get(id).email, "You have a new match",
      "Someone new is waiting for you on Ethical Dating.\n\nhttps://ethicaldating.github.io/app.html").catch((e) => console.error(e))));
  }
  return Response.json({ matched, pairs: chosen.length, scoredByAI });
}
