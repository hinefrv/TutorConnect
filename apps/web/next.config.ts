import type { NextConfig } from "next";

// No full Content-Security-Policy yet: it needs per-request nonces for Next's own scripts.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The lesson recorder and voice input need the microphone on this origin only.
  { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The separate journal pages were merged into the library, now called "Nhật ký".
  async redirects() {
    return [
      { source: "/learning/journal", destination: "/library", permanent: false },
      { source: "/tutor/journal", destination: "/tutor/library", permanent: false },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
