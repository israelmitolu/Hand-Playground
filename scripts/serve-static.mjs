// Serves the static export (out/) with the headers and redirects from vercel.json, so a local
// run sees the same CSP, camera policy and caching as the deployed site.
//   pnpm build && pnpm preview [--port 4173]
// Only the source patterns vercel.json uses are supported: literal paths with
// "(.*)" and "(a|b)" groups. Later matching rules override earlier ones, key by key.
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const root = join(new URL("..", import.meta.url).pathname);
const out = join(root, "out");
const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1]) || Number(process.env.PORT) || 4173;

if (!existsSync(join(out, "404.html"))) {
  console.error("[serve-static] out/ is missing or incomplete: run pnpm build first");
  process.exit(1);
}

const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
/** "/(models|mediapipe)/(.*)" → /^\/(models|mediapipe)\/(.*)$/: groups pass through, the rest is literal. */
const toRegExp = (source) =>
  new RegExp(`^${source.split(/(\([^)]*\))/).map((part, i) => (i % 2 ? part : part.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"))).join("")}$`);
const rules = config.headers.map(({ source, headers }) => ({ re: toRegExp(source), headers }));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".task": "application/octet-stream",
};

function resolve(pathname) {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  for (const candidate of [clean, `${clean}.html`, join(clean, "index.html")]) {
    const file = join(out, candidate);
    if (file.startsWith(out) && existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

createServer((req, res) => {
  const { pathname, search } = new URL(req.url ?? "/", "http://localhost");
  const redirect = config.redirects?.find((r) => r.source === pathname);
  if (redirect) return res.writeHead(307, { Location: redirect.destination + search }).end();
  for (const rule of rules) {
    if (rule.re.test(pathname)) for (const { key, value } of rule.headers) res.setHeader(key, value);
  }
  const file = resolve(pathname);
  const status = file ? 200 : 404;
  const body = file ?? join(out, "404.html");
  res.writeHead(status, { "Content-Type": TYPES[extname(body)] ?? "application/octet-stream" });
  if (req.method === "HEAD") return res.end();
  createReadStream(body).pipe(res);
}).listen(port, () => console.log(`[serve-static] out/ on http://localhost:${port}`));
