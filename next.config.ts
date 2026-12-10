import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Everything runs in the browser, so the site is plain static files in out/.
  // Headers (camera permission, CSP, caching) live in vercel.json, because a
  // static export ignores next.config headers(); scripts/serve-static.mjs
  // applies the same file locally.
  output: "export",
};

export default nextConfig;
