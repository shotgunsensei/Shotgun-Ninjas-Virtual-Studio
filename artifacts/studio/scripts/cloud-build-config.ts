import type { Plugin } from "vite";

export function checkCloudBuildConfig(): Plugin {
  return {
    name: "studio-cloud-build-config",
    configResolved({ env }) {
      const key = env.VITE_STUDIO_CLOUD_AUTH_PUBLIC_KEY;
      const api = env.VITE_STUDIO_CLOUD_API_ORIGIN;
      const provider = env.VITE_STUDIO_CLOUD_AUTH_ORIGIN;
      if (!(key || api || provider)) return;
      if (!key?.startsWith("sb_publishable_") || !api || !provider) {
        throw new Error("Cloud UI configuration requires both origins and a Supabase publishable key. Privileged keys must stay server-side.");
      }
      for (const value of [api, provider]) {
        const url = new URL(value);
        if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
            (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) {
          throw new Error("Cloud UI origins require HTTPS or loopback HTTP, with no credentials or paths.");
        }
      }
    },
  };
}
