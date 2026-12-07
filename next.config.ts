import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@solana/web3.js", "@solana/spl-token"],
  devIndicators: false,
  agentRules: false,
};

export default nextConfig;