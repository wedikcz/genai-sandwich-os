import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:3001", ws: true },
      "^/health$": "http://127.0.0.1:3001",
      "/v1": "http://127.0.0.1:3001"
    }
  }
});
