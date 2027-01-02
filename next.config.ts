import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["unpdf"],
  /*
   * The marketplace's correction template is read from disk at request time,
   * not imported, so nothing traces it into the deployed function. Named
   * here, it ships with the route that fills it in.
   */
  outputFileTracingIncludes: {
    "/api/claims/lbhw": ["./lib/templates/**"],
  },
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
};

export default nextConfig;
