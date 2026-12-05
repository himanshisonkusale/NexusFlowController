import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The dashboard calls its own origin. In development, forward to the Compose stack.
const target = process.env.API_TARGET || "http://localhost:8080";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5000,
    proxy: { "/api": target, "/token": target, "/nodes": target },
  },
});
