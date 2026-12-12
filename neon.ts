import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  auth: false,
  buckets: {
    // Banners are served directly to visitors.
    uploads: { access: "public_read" },
  },
  functions: {
    bannercleanup: {
      name: "Banner cleanup",
      source: "functions/banner-cleanup.ts",
    },
  },
  triggers: {
    "clean-old-banners": {
      type: "schedule",
      function: "bannercleanup",
      cron: "0 0 */5 * *",
      enabled: true,
    },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
