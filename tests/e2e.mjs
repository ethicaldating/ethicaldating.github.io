// Walks the whole journey against the local server. See "Run it locally" in the README.
// Deletes every user first, so it refuses to run against anything but a local database.
import assert from "node:assert/strict";
import pg from "pg";

assert.match(process.env.DATABASE_URL ?? "", /@(127\.0\.0\.1|localhost):/, "Set DATABASE_URL to a local database");
const db = new pg.Client(process.env.DATABASE_URL);
await db.connect();
const API = "http://127.0.0.1:8000/api", MAIL = "http://127.0.0.1:8025/api/v1";

async function call(action, body = {}, token = "") {
  const r = await fetch(`${API}/app`, { method: "POST", body: JSON.stringify({ action, ...body }), headers: { authorization: `Bearer ${token}` } });
  const data = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${data.error}`);
  return data;
}
const match = (secret) => fetch(`${API}/match`, { headers: { authorization: `Bearer ${secret}` } });
const runMatching = async () => (await match(process.env.CRON_SECRET)).json();

async function emailedCode(email) {
  for (let i = 0; i < 20; i++) {
    const { messages } = await (await fetch(`${MAIL}/search?query=to:${email}`)).json();
    if (messages.length) return messages[0].Subject.slice(0, 6);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("No email arrived");
}

async function join(first_name, gender, seeking, extra = {}) {
  const email = `${first_name.toLowerCase()}@example.com`;
  await db.query("delete from login_codes"); // the hourly limit is tested separately
  await fetch(`${MAIL}/messages`, { method: "DELETE" });
  await call("send_code", { email });
  const code = await emailedCode(email);
  const { token } = await call("verify_code", { email: email.toUpperCase(), code });
  await assert.rejects(call("verify_code", { email, code }), /wrong or has expired/, "a code works once");
  const me = { token, do: (action, body) => call(action, body, token), state: () => call("state", {}, token) };
  me.interview = (body) => me.do("interview", body);
  me.id = (await db.query("select id from users where email = $1", [email])).rows[0].id;
  await me.do("save_profile", { profile: { first_name, gender, seeking, birthdate: "1994-05-01", age_min: 25, age_max: 45, city: "Utrecht", lat: 52.09, lon: 5.12, max_km: 50, children: "open", consent: true, ...extra } });
  return me;
}
async function finishInterview(me) {
  while (!(await me.state()).profile.can_finish) await me.interview({ message: "I like quiet mornings and honest people." });
  await me.interview({ finish: true });
  assert.equal((await me.state()).profile.status, "review");
  await me.do("approve_portrait");
}

await db.query("truncate users, login_codes, reports cascade");

// Sign-in codes can't be guessed or requested endlessly
await call("send_code", { email: "eve@example.com" });
const eve = await emailedCode("eve@example.com");
for (let i = 0; i < 5; i++) await assert.rejects(call("verify_code", { email: "eve@example.com", code: eve === "000000" ? "111111" : "000000" }), /wrong/);
await assert.rejects(call("verify_code", { email: "eve@example.com", code: eve }), /wrong/, "locked after five tries");
for (let i = 0; i < 4; i++) await call("send_code", { email: "eve@example.com" });
await assert.rejects(call("send_code", { email: "eve@example.com" }), /Too many/);

// Joining
await assert.rejects(join("Kid", "man", ["woman"], { birthdate: "2015-01-01" }), /18 or older/);
await assert.rejects(join("Noconsent", "man", ["woman"], { consent: false }), /Consent/);
const ana = await join("Ana", "woman", ["man"]);
const ben = await join("Ben", "man", ["woman"]);
const cal = await join("Cal", "man", ["woman"]);
const nope = await join("Nope", "woman", ["man"]);
const far = await join("Far", "woman", ["man"], { lat: 40.7, lon: -74 });
await ana.interview({});
assert.match((await ana.state()).interview[0].content, /Hi Ana/);
await assert.rejects(ana.interview({ finish: true }), /talk a little more/);
for (const p of [ana, ben, nope, far]) await finishInterview(p);

// Nothing works without signing in, and only the schedule can run matching
for (const action of ["state", "interview", "reflect", "delete_account"]) await assert.rejects(call(action), /401/);
assert.equal((await match("wrong")).status, 403);

// One match, for both people, and only where it fits
assert.equal((await runMatching()).matched, 1);
const a1 = (await ana.state()).match;
assert.equal(a1.first_name, "Ben");
assert.equal(a1.why, "You both keep promises.");
assert.ok(!JSON.stringify(a1).includes("PRIVATE"));
assert.equal((await ben.state()).match.first_name, "Ana");
assert.equal((await nope.state()).match, null);
assert.equal((await far.state()).match, null);
await ana.do("send_message", { text: "Hello!" });
assert.deepEqual((await ben.state()).match.messages.map((m) => [m.mine, m.body]), [[false, "Hello!"]]);
await assert.rejects(nope.do("send_message", { text: "Hi" }), /ended/);

// Ending a match takes a reason, from each person, before the next one
await finishInterview(cal);
await assert.rejects(ana.do("reflect", { match: a1.id, reason: "meh", unsafe: false }), /little more/);
await assert.rejects(nope.do("reflect", { match: a1.id, reason: "x".repeat(50), unsafe: false }), /No such match/);
await ana.do("reflect", { match: a1.id, reason: "We wanted different things and I avoided saying so for days.", unsafe: false });
assert.equal((await ana.state()).profile.status, "interviewing");
assert.equal((await ben.state()).match.ended, true);
await assert.rejects(ben.do("send_message", { text: "Wait" }), /ended/);
await ana.interview({});
await finishInterview(ana);
assert.equal((await runMatching()).matched, 0, "no second match in the same week");
await db.query("update matches set created_at = now() - interval '7 days'");
assert.equal((await runMatching()).matched, 1);
const a2 = (await ana.state()).match;
assert.equal(a2.first_name, "Cal");

// Leaving an unsafe match needs no explanation, and the report survives a new account
await ana.do("reflect", { match: a2.id, reason: "", unsafe: true });
assert.equal((await ana.state()).profile.status, "ready");
const held = async (id) => (await db.query("select held from profiles where user_id = $1", [id])).rows[0].held;
assert.equal(await held(cal.id), true);
assert.ok(!("held" in (await cal.state()).profile));
await cal.do("delete_account");
assert.equal(await held((await join("Cal", "man", ["woman"])).id), true);

// Someone who says they are under 18 is kept out
const dee = await join("Dee", "woman", ["man"]);
await dee.interview({ message: "I am 16" });
assert.equal(await held(dee.id), true);

console.log("Everything works.");
await db.end();
