/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compiler: {
    // `info` is kept: the queue's per-poll Provet metrics line (`summarizePoll`,
    // task 2.14) is `console.info`, and stripping it left production with no
    // data when the queue hit Provet's 429 (corte C, 2026-10-14).
    removeConsole: {
      exclude: ["error", "warn", "info"],
    },
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
};

module.exports = nextConfig;