import { loadConfigFromFile } from "vite";

export default async function resourceAdminProxy(environment) {
  const loaded = await loadConfigFromFile(environment, `${process.cwd()}/vite.config.ts`);
  if (!loaded) throw new Error("The main web Vite config could not be loaded");
  const config = loaded.config;
  const target = { target: "http://resource-admin:3184", changeOrigin: false };
  return {
    ...config,
    preview: {
      ...config.preview,
      proxy: {
        ...(config.server?.proxy ?? {}),
        ...(config.preview?.proxy ?? {}),
        "^/admin/?(?:\\?|$)": target,
        "/admin/api/": target,
        "/admin/assets/": target,
      },
    },
  };
}
