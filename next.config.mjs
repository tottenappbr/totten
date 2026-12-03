import withPWAInit, { runtimeCaching as defaultRuntimeCaching } from "@ducanh2912/next-pwa";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

if (process.env.NODE_ENV === "development") {
  initOpenNextCloudflareForDev();
}

const BLOCKED_CACHE_NAMES = new Set([
  "apis",
  "pages-rsc-prefetch",
  "pages-rsc",
  "pages",
  "next-data",
  "start-url",
  "cross-origin",
]);

const filteredStaticRuntimeCaching = defaultRuntimeCaching.filter(
  (entry) => !BLOCKED_CACHE_NAMES.has(entry?.options?.cacheName ?? ""),
);

const safeRuntimeCaching = [
  {
    urlPattern: ({ sameOrigin, url: { pathname } }) =>
      sameOrigin && pathname.startsWith("/api/"),
    handler: "NetworkOnly",
  },
  {
    urlPattern: ({ sameOrigin, url: { pathname } }) =>
      sameOrigin && (pathname === "/admin" || pathname.startsWith("/admin/")),
    handler: "NetworkOnly",
  },
  {
    urlPattern: ({ request, sameOrigin }) =>
      sameOrigin && request.headers.get("RSC") === "1",
    handler: "NetworkOnly",
  },
  {
    urlPattern: ({ sameOrigin, url: { pathname } }) =>
      sameOrigin &&
      (pathname.startsWith("/totem") ||
        /^\/[^/]+\/(cliente|agendar)(\/|$)/.test(pathname)),
    handler: "NetworkOnly",
  },
  ...filteredStaticRuntimeCaching,
];

const withPWA = withPWAInit({
  dest: "public",
  cacheOnFrontEndNav: false,
  aggressiveFrontEndNavCaching: false,
  cacheStartUrl: false,
  reloadOnOnline: true,
  disable: process.env.NODE_ENV === "development",
  register: true,
  workboxOptions: {
    skipWaiting: true,
    clientsClaim: true,
    cleanupOutdatedCaches: true,
    runtimeCaching: safeRuntimeCaching,
  },
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.resolve.alias = {
        ...config.resolve.alias,
        "@react-pdf/renderer": false,
        xlsx: false,
      };
    }
    return config;
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, s-maxage=0, must-revalidate",
          },
        ],
      },
      {
        source: "/api/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-store, no-cache, must-revalidate",
          },
          {
            key: "Pragma",
            value: "no-cache",
          },
        ],
      },
      {
        source: "/admin/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-store, no-cache, must-revalidate",
          },
        ],
      },
    ];
  },
};

export default withPWA(nextConfig);
