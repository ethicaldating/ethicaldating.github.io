import { sendCode, verifyCode, whoIs } from "../lib/auth.js";
import { sql, UserError } from "../lib/common.js";
import { interview } from "../lib/interview.js";

const headers = {
  "Access-Control-Allow-Origin": "*", // safe: sign-in uses a token the page sends, not cookies
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
};

const actions = {
  state: async (me) => (await sql("select my_state($1) as state", me.id))[0].state,
  save_profile: (me, b) => sql("select save_profile($1, $2)", me.id, b.profile),
  approve_portrait: (me) => sql("select approve_portrait($1)", me.id),
  set_paused: (me, b) => sql("select set_paused($1, $2)", me.id, b.paused === true),
  send_message: (me, b) => sql("select send_message($1, $2)", me.id, b.text),
  reflect: (me, b) => sql("select reflect($1, $2, $3, $4)", me.id, b.match, b.reason ?? "", b.unsafe === true),
  interview: (me, b) => interview(me.id, b),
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
