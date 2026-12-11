import type { NextConfig } from "next";

// All browser calls go to same-origin /api/*, proxied to the FastAPI backend.
// Same-origin keeps the httpOnly session cookie first-party and avoids CORS.
const backend = process.env.BACKEND_URL;
if (!backend) {
  throw new Error("BACKEND_URL is not set. Add it to frontend/.env.local (e.g. http://localhost:<backend PORT>).");
}

const nextConfig: NextConfig = {
  experimental: {
    // Proxied requests are buffered; allow up to 5 attachments x 10 MB (the backend enforces per-file limits).
    proxyClientMaxBodySize: "60mb",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
