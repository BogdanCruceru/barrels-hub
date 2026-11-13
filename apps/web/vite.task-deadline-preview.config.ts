import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  optimizeDeps: {
    entries: ["task-deadline-picker-preview.html"],
  },
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
  },
});
