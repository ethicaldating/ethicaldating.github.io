// Stands in for the Gemini API in local tests, and fails if anything personal is sent.
import { createServer } from "node:http";

createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const { input } = JSON.parse(raw || "{}");
  const text = typeof input === "string" ? input : JSON.stringify(input);
  res.setHeader("content-type", "application/json");
  if (/SECRET|Ana|Ben|Utrecht|@/.test(text)) { console.error("Personal data was sent:", text); return res.writeHead(400).end("{}"); }
  // People who answered 1 to everything about life suit nobody.
  const hopeless = new Set([...text.matchAll(/^(\d+)\. .*faith 0,/gm)].map((m) => m[1]));
  const scores = [...text.matchAll(/pair (\d+): person (\d+) and person (\d+)/g)]
    .map((m) => ({ pair: +m[1], score: hopeless.has(m[2]) || hopeless.has(m[3]) ? 10 : 90 }));
  res.end(JSON.stringify({ id: "x", object: "interaction", status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify({ scores }) }] }] }));
}).listen(8099, () => console.log("Fake Gemini on 8099"));
