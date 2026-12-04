// Serves the site and the API together at http://127.0.0.1:8000 for local development.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  try {
    if (pathname.startsWith("/api/")) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const handlers = await import(`../api/${pathname.slice(5).replace(/\W/g, "")}.js`);
      const r = await handlers[req.method](new Request(`http://localhost${req.url}`, {
        method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
      }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (pathname === "/config.js") return res.end('window.CONFIG = { api: location.origin };');
    const file = normalize(pathname === "/" ? "/index.html" : pathname);
    const body = await readFile(join(root, file));
    res.writeHead(200, { "content-type": types[extname(file)] ?? "text/plain" });
    res.end(body);
  } catch (e) {
    if (e.code !== "ENOENT") console.error(e);
    res.writeHead(e.code === "ENOENT" ? 404 : 500).end();
  }
}).listen(8000, "127.0.0.1", () => console.log("http://127.0.0.1:8000"));
