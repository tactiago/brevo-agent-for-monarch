import type { NextConfig } from "next";

const config: NextConfig = {
  // These load native or dynamic files at runtime and must not be bundled.
  serverExternalPackages: ["playwright", "playwright-core", "@copilotkit/runtime"],
  devIndicators: false,
  poweredByHeader: false,
};

export default config;
