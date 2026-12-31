import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

// Clerk: production runs on clerk.makoapp.xyz, previews on a *.clerk.accounts.dev instance.
const CLERK = "https://clerk.makoapp.xyz https://*.clerk.accounts.dev";
// Clerk's fraud checks and Cloudflare's bot check. Only the production instance loads
// them, so a preview can't show a problem here. The fraud checks use other ports too.
const CLERK_CHECKS = "https://challenges.cloudflare.com https://*.protect.clerk.com";
// Coin icons and profile photos (token-icon.tsx, avatar.tsx). Also in connect-src:
// the chart screenshot (html-to-image) fetches images and fonts to embed them.
const IMAGES = "https://app.hyperliquid.xyz https://cdn.jsdelivr.net https://img.clerk.com";
const FONTS = "https://fonts.googleapis.com https://fonts.gstatic.com";
// The Vercel toolbar only exists on preview deployments.
const TOOLBAR = process.env.VERCEL_ENV === "preview" ? "https://vercel.live" : "";

// Anything the browser loads from a new host must be added here, or it is blocked.
// 'unsafe-inline' scripts: Next inlines its page data, and pages are prerendered,
// so they can't carry a per-request nonce.
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${dev ? "'unsafe-eval'" : ""} ${CLERK} ${CLERK_CHECKS} ${TOOLBAR}`,
  `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com ${TOOLBAR}`,
  "font-src 'self' data: https://fonts.gstatic.com",
  `img-src 'self' data: blob: ${IMAGES} ${TOOLBAR}`,
  `connect-src 'self' data: blob: https://api.hyperliquid.xyz wss://api.hyperliquid.xyz https://www.deribit.com ${CLERK} https://*.protect.clerk.com:* https://clerk-telemetry.com https://*.clerk-telemetry.com ${IMAGES} ${FONTS} ${TOOLBAR} ${dev ? "ws:" : ""}`,
  "worker-src 'self' blob:",
  `frame-src 'self' ${CLERK_CHECKS} ${TOOLBAR}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].map((d) => d.replace(/\s+/g, " ").trim()).join("; ");

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: CSP },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
          // No "preload": it only works from makoapp.xyz itself and is slow to undo.
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          // Replaces Vercel's default "*" on static files.
          { key: "Access-Control-Allow-Origin", value: "https://app.makoapp.xyz" },
        ],
      },
      {
        // Coin icons are third-party SVGs copied into public/coins. Opened
        // directly they can't run script or load anything, and they cache long.
        // Must stay after the rule above: the last match wins.
        source: "/coins/:file*",
        headers: [
          { key: "Content-Security-Policy", value: "default-src 'none'; style-src 'unsafe-inline'; img-src data:" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
        ],
      },
    ];
  },
};

export default nextConfig;
