import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import nodemailer from "nodemailer";
import { sql, UserError } from "./common.js";

const hash = (text) => createHash("sha256").update(text).digest("hex");
const clean = (email) => String(email ?? "").trim().toLowerCase();

export const mail = (to, subject, text) =>
  nodemailer.createTransport(process.env.SMTP_URL).sendMail({ from: process.env.EMAIL_FROM, to, subject, text });

export async function sendCode(rawEmail, ip) {
  const email = clean(rawEmail);
  if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email) || email.length > 254) throw new UserError("Enter a valid email address.");
  await sql("delete from login_codes where created_at < now() - interval '1 hour'");
  const [recent] = await sql(
    "select count(*) filter (where email = $1)::int as email, count(*) filter (where ip_hash = $2)::int as ip from login_codes", email, hash(ip));
  if (recent.email >= 5 || recent.ip >= 20) throw new UserError("Too many codes requested. Try again in an hour.", 429);

  const code = String(randomInt(1e6)).padStart(6, "0");
  await sql("insert into login_codes (email, ip_hash, code_hash) values ($1, $2, $3)", email, hash(ip), hash(email + code));
  await mail(email, `${code} is your Ethical Dating code`,
    `Your sign-in code is ${code}. It works for 10 minutes.\n\nIf you didn't ask for this, you can ignore this email.`);
}

export async function verifyCode(rawEmail, code) {
  const email = clean(rawEmail);
  // Counting the attempt and reading the code together stops parallel guessing.
  const [row] = await sql(
    `update login_codes set attempts = attempts + 1
     where id = (select max(id) from login_codes where email = $1)
       and attempts < 5 and created_at > now() - interval '10 minutes' returning id, code_hash`, email);
  const given = hash(email + String(code ?? "").trim());
  if (!row || !timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(given))) {
    throw new UserError("That code is wrong or has expired.");
  }
  const used = await sql("delete from login_codes where id = $1 returning id", row.id);
  if (!used.length) throw new UserError("That code has already been used.");

  const [user] = await sql("insert into users (email) values ($1) on conflict (email) do update set email = excluded.email returning id", email);
  const token = randomBytes(32).toString("base64url");
  await sql("delete from sessions where expires_at < now()");
  await sql("insert into sessions (token_hash, user_id) values ($1, $2)", hash(token), user.id);
  return token;
}

export async function whoIs(request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "";
  const [session] = await sql("select user_id from sessions where token_hash = $1 and expires_at > now()", hash(token));
  if (!session) throw new UserError("Please sign in again.", 401);
  return { id: session.user_id, signOut: () => sql("delete from sessions where token_hash = $1", hash(token)) };
}
