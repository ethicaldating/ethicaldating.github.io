import Anthropic from "@anthropic-ai/sdk";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5, idleTimeoutMillis: 5000 });
pool.on("error", (e) => console.error(e)); // an idle connection was closed by the database

/** Run a query and return its rows. */
export const sql = async (text, ...values) => (await pool.query(text, values)).rows;

const claude = new Anthropic();

export const object = (properties) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});

/** Ask Claude for a reply in the given JSON shape. */
export async function ask(system, messages, schema, effort) {
  const response = await claude.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    cache_control: { type: "ephemeral" },
    // If a safety filter declines by mistake, another Claude model answers instead.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    messages,
    output_config: { effort, format: { type: "json_schema", schema } },
  });
  if (response.stop_reason !== "end_turn") throw new Error(`Claude stopped: ${response.stop_reason}`);
  return JSON.parse(response.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
}

/** An error whose message is meant for the person using the app. */
export class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
