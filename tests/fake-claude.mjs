// Stands in for the Claude API in local tests. It checks the request and returns
// canned answers in the requested shape.
import { createServer } from "node:http";

const candidates = (text) => [...text.matchAll(/<candidate number="(\d+)">\n(\w+)/g)].map((m) => [+m[1], m[2]]);

createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw || "{}");
  const shape = body.output_config?.format?.schema?.properties ?? {};
  const last = JSON.stringify(body.messages?.at(-1)?.content ?? "");
  let answer;
  if (shape.reply) {
    const answers = body.messages.filter((m) => m.role === "user").length - 1;
    answer = { reply: `Question ${answers + 1}: what did that look like last time?`, enough: answers >= 2, underage: last.includes("I am 16") };
  } else if (shape.traits) {
    const traits = Object.fromEntries(Object.keys(shape.traits.properties).map((k) => [k, 3]));
    const name = body.messages[0].content.match(/\n\n(\w+): /)?.[1];
    answer = { shared: `${name} bakes bread on Sundays and keeps promises.`, private: "PRIVATE: you need time alone after an argument.", traits };
  } else if (shape.scores) {
    // Anyone named Nope suits nobody.
    const text = body.messages[0].content;
    const anchorIsNope = /<person>\nNope/.test(text);
    answer = { scores: candidates(text).map(([candidate, name]) => ({
      candidate, suits_person: 90, suits_candidate: anchorIsNope || name === "Nope" ? 20 : 80 })) };
  } else {
    answer = { why: last.includes("PRIVATE") ? "LEAK" : "You both keep promises.", opener: "What would you cook for ten people?" };
  }
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({
    id: "msg_test", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_sequence: null,
    content: [{ type: "text", text: JSON.stringify(answer) }], usage: { input_tokens: 1, output_tokens: 1 },
  }));
}).listen(8099, () => console.log("Fake Claude on 8099"));
