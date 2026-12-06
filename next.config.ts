import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  agentRules: false,
  reactStrictMode: true,
  // Keep public locale rewrites internal when Next is bound to a loopback IP.
  skipProxyUrlNormalize: true,
};

const withNextIntl = createNextIntlPlugin("./src/shared/i18n/request.ts");

export default withNextIntl(nextConfig);
