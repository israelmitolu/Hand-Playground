import type { NextConfig } from "next";
import { BASE_PATH } from "./lib/base";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Everything runs in the browser, so the site is plain static files in out/.
  // Headers (camera permission, CSP, caching) live in vercel.json, because a
  // static export ignores next.config headers(); scripts/serve-static.mjs
  // applies the same file locally.
  output: "export",
  // Served from labs.mitolu.dev/hand-playground (the lab forwards it here).
  basePath: BASE_PATH,
};

export default nextConfig;
