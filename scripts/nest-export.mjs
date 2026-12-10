// Moves the static export into out/<BASE_PATH>/, so the folders in out/ match the
// URLs the pages ask for: basePath changes the links, not where files are written.
// 404.html stays at the top as well, where Vercel looks for it.
import { copyFileSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { BASE_PATH } from "../lib/base.ts";

const out = join(import.meta.dirname, "../out");
const nested = join(out, BASE_PATH);
const entries = readdirSync(out);
mkdirSync(nested);
for (const name of entries) renameSync(join(out, name), join(nested, name));
copyFileSync(join(nested, "404.html"), join(out, "404.html"));
console.log(`[nest-export] out${BASE_PATH}/`);
