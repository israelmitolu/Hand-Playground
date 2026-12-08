// Measures the JS the prerendered home page loads up front, plus every other
// emitted chunk (lazy). Sizes are raw and gzip (level 9), in KiB.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const html = readFileSync(join(root, ".next/server/app/index.html"), "utf8");
const initial = new Set([...html.matchAll(/\/_next\/(static\/[^"'\s]+?\.js)/g)].map((m) => m[1]));

const kib = (n) => (n / 1024).toFixed(1);
const size = (rel) => {
  const buf = readFileSync(join(root, ".next", rel));
  return { raw: buf.length, gz: gzipSync(buf, { level: 9 }).length };
};
const sum = (list) => list.reduce((a, f) => ({ raw: a.raw + f.raw, gz: a.gz + f.gz }), { raw: 0, gz: 0 });

const chunkDir = join(root, ".next/static/chunks");
const all = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith(".js")) all.push("static/chunks/" + p.slice(chunkDir.length + 1));
  }
};
walk(chunkDir);

const init = [...initial].map((f) => ({ f, ...size(f) }));
const lazy = all.filter((f) => !initial.has(f)).map((f) => ({ f, ...size(f) })).sort((a, b) => b.gz - a.gz);
const ti = sum(init);
const tl = sum(lazy);
console.log(`Initial JS: ${init.length} files, ${kib(ti.raw)} KiB raw, ${kib(ti.gz)} KiB gzip`);
console.log(`Other chunks: ${lazy.length} files, ${kib(tl.raw)} KiB raw, ${kib(tl.gz)} KiB gzip`);
for (const c of lazy.slice(0, 5)) console.log(`  ${kib(c.gz).padStart(7)} KiB gz  ${c.f}`);
