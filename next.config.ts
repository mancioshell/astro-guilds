import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@colyseus/core", "@colyseus/ws-transport", "@vercel/functions", "ws"],
  webpack(config) {
    // The same sources are also compiled directly to Node ESM for Colyseus.
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".js", ".ts", ".tsx"],
    };
    return config;
  },
};

export default config;
