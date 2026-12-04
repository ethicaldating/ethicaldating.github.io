import { sendCode, verifyCode, whoIs } from "../lib/auth.js";
import { sql, UserError } from "../lib/common.js";
import { ENDINGS, PARTS } from "../quiz.js";

const headers = {
  "Access-Control-Allow-Origin": "*", // safe: sign-in uses a token the page sends, not cookies
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
};

const actions = {
  state: async (me) => {
    const [{ state }] = await sql("select my_state($1) as state", me.id);
    return state && { ...state, matching: !!process.env.GEMINI_API_KEY };
  },
  save_profile: (me, b) => sql("select save_profile($1, $2)", me.id, b.profile),
  save_part: (me, { part, value }) => {
    if (!Object.hasOwn(PARTS, part) || !PARTS[part](value)) throw new UserError("Some of those answers are missing or too long.");
    return sql(`update profiles set about = about || $2::jsonb,
      ready_since = coalesce(ready_since, case when (about || $2::jsonb) ?& $3::text[] then now() end) where user_id = $1`,
      me.id, JSON.stringify({ [part]: value }), Object.keys(PARTS));
  },
  set_paused: (me, b) => sql("select set_paused($1, $2)", me.id, b.paused === true),
  send_message: (me, b) => sql("select send_message($1, $2)", me.id, b.text),
  reflect: (me, b) => {
    if (b.unsafe !== true && !Object.hasOwn(ENDINGS, b.kind)) throw new UserError("Choose the main reason.");
    return sql("select reflect($1, $2, $3, $4, $5)", me.id, b.match, b.unsafe === true ? null : b.kind, b.reason ?? "", b.unsafe === true);
  },
  sign_out: (me) => me.signOut(),
  delete_account: (me) => sql("delete from users where id = $1", me.id),
};

export const OPTIONS = () => new Response(null, { headers });

export async function POST(request) {
  try {
    const body = await request.json();
    if (body.action === "send_code") {
      await sendCode(body.email, request.headers.get("x-real-ip") ?? "");
      return Response.json({ ok: true }, { headers });
    }
    if (body.action === "verify_code") return Response.json({ token: await verifyCode(body.email, body.code) }, { headers });

    if (!Object.hasOwn(actions, body.action)) throw new UserError("Unknown action.");
    const result = await actions[body.action](await whoIs(request), body);
    return Response.json(body.action === "state" ? result : { ok: true }, { headers });
  } catch (e) {
    let { message, status } = e;
    if (e.code === "P0001") status = 400;                                        // raised by our own SQL rules
    else if (/^(22|23)/.test(e.code)) [message, status] = ["Some of those details aren't valid.", 400];
    else if (!(e instanceof UserError)) {
      console.error(e);
      [message, status] = ["Something went wrong on our side. Please try again.", 500];
    }
    return Response.json({ error: message }, { status, headers });
  }
}
