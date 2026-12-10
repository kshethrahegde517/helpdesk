import type { NextConfig } from "next";

// All browser calls go to same-origin /api/*, proxied to the FastAPI backend.
// Same-origin keeps the httpOnly session cookie first-party and avoids CORS.
const backend = process.env.BACKEND_URL ?? "http://localhost:8000";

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
