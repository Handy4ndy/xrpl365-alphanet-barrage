import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Local: "/". GitHub Pages project site: VITE_BASE=/xrpl365-alphanet-barrage/
// Also set VITE_SITE_ORIGIN=https://handy4ndy.github.io/xrpl365-alphanet-barrage for absolute OG URLs.
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE || "/",
  server: {
    host: "127.0.0.1",
    port: 5173,
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
  },
});
