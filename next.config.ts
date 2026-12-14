import type { NextConfig } from "next";

// For a GitHub Pages project site set NEXT_PUBLIC_BASE_PATH=/<repo-name> at build time.
// Leave it unset for a root deploy (user.github.io, custom domain, local dev).
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  output: "export",
  // /invert-pdf-colors/index.html instead of /invert-pdf-colors.html, which static hosts
  // and the service worker's navigation fallback both resolve more predictably.
  trailingSlash: true,
  basePath,
  assetPrefix: basePath || undefined,
  images: { unoptimized: true },
};

export default nextConfig;
