import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

if (process.argv.includes("dev")) {
  initOpenNextCloudflareForDev();
}

const nextConfig = {};

export default nextConfig;
