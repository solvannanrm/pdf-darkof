import type { MetadataRoute } from "next";
import { BASE_PATH, SITE_DESCRIPTION, SITE_NAME, SITE_SHORT_NAME } from "@/lib/site";

export const dynamic = "force-static";

// All URLs are relative to the manifest, which sits at the deploy root, so the same
// build works at "/" and under a GitHub Pages project path like "/<repo>/".
export default function manifest(): MetadataRoute.Manifest {
  return {
    // `id` is resolved against the origin, so it needs the absolute base path.
    id: `${BASE_PATH}/`,
    name: SITE_NAME,
    short_name: SITE_SHORT_NAME,
    description: SITE_DESCRIPTION,
    start_url: "./",
    scope: "./",
    display: "standalone",
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    icons: [
      { src: "icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Chromium desktop: appears in "Open with" for PDFs once the app is installed.
    file_handlers: [{ action: "./", accept: { "application/pdf": [".pdf"] } }],
    // Always land on the reader (where the file consumer lives), even if the window was on
    // the invert page when the OS opened a PDF.
    launch_handler: { client_mode: "navigate-existing" },
  };
}
