import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  // Reads Play's store pages with Node's http stack; load it as is rather than bundling it.
  // Baileys (WhatsApp) uses Node-only packages and a WebAssembly file; don't bundle it either.
  serverExternalPackages: ["google-play-scraper", "baileys"],
  // Thumbnail proxy requests carry very long CDN URLs and flood the dev terminal.
  logging: {
    incomingRequests: { ignore: [/\/social\/[^/]+\/image/] },
  },
  partialPrefetching: true,
  // The two store pages became filters on one page; keep old bookmarks working.
  redirects: async () => [
    { source: "/dridha/play-store", destination: "/dridha/stores?store=play", permanent: false },
    { source: "/dridha/app-store", destination: "/dridha/stores?store=apple", permanent: false },
    { source: "/dridha/meta-ads", destination: "/dridha/ads?platform=meta", permanent: false },
    { source: "/dridha/google-ads", destination: "/dridha/ads?platform=google", permanent: false },
    // LinkedIn moved under Influencers.
    { source: "/dridha/linkedin", destination: "/dridha/influencers/linkedin", permanent: false },
    { source: "/dridha/stores/import", destination: "/dridha/import", permanent: false },
  ],
};

export default nextConfig;
