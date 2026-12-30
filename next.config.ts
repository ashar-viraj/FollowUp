import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // FollowUp is fully authenticated and request-dependent, so we use the
  // classic dynamic rendering model instead of Cache Components.
  cacheComponents: false,
  serverExternalPackages: ["@prisma/client", ".prisma/client"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
