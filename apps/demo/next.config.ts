import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The preview gateway forwards requests with a different Host header — accept any host.
  allowedDevOrigins: ["*"],
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
