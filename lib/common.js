import { GoogleGenAI } from "@google/genai";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5, idleTimeoutMillis: 5000 });
pool.on("error", (e) => console.error(e)); // an idle connection was closed by the database

/** Run a query and return its rows. */
export const sql = async (text, ...values) => (await pool.query(text, values)).rows;

/** Ask Gemini for a reply in the given JSON shape. */
export async function ask(instructions, input, schema) {
  const gemini = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const reply = await gemini.interactions.create({
    model: "gemini-3.8-flash", store: false, system_instruction: instructions, input,
    response_format: { type: "text", mime_type: "application/json", schema },
  });
  return JSON.parse(reply.output_text);
}

/** An error whose message is meant for the person using the app. */
export class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
