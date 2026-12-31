// Serves the static export (out/) with the headers and redirects from vercel.json, so a local
// run sees the same CSP, camera policy and caching as the deployed site.
//   pnpm build && pnpm preview [--port 4173] [--dir out]
// Responses are brotli-compressed, as Vercel's are, so timings on a throttled connection mean something.
// Only the source patterns vercel.json uses are supported: literal paths with
// "(.*)" and "(a|b)" groups. Later matching rules override earlier ones, key by key.
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve as resolvePath } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

const root = join(new URL("..", import.meta.url).pathname);
const args = process.argv.slice(2);
const out = resolvePath(root, args.includes("--dir") ? args[args.indexOf("--dir") + 1] : "out");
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

/** Compressed once per file, then kept. Quality 5 comes within a few percent of what Vercel sends. */
const packed = new Map();
function pack(file) {
  const key = `${file} ${statSync(file).mtimeMs}`;
  if (!packed.has(key)) packed.set(key, brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }));
  return packed.get(key);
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
  const type = { "Content-Type": TYPES[extname(body)] ?? "application/octet-stream" };
  if (/\bbr\b/.test(req.headers["accept-encoding"] ?? "") && !/\.(png|woff2)$/.test(body)) {
    const bytes = pack(body);
    res.writeHead(status, { ...type, "Content-Encoding": "br", Vary: "Accept-Encoding" });
    return res.end(req.method === "HEAD" ? undefined : bytes);
  }
  res.writeHead(status, type);
  if (req.method === "HEAD") return res.end();
  createReadStream(body).pipe(res);
}).listen(port, () => console.log(`[serve-static] out/ on http://localhost:${port}`));
