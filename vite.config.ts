import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// One index.html with everything inside, in the root of the repository where GitHub Pages looks.
export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss(), viteSingleFile()],
  json: { stringify: true },
  build: { outDir: "..", emptyOutDir: false, target: "es2023", chunkSizeWarningLimit: 6000 },
  server: { fs: { allow: [".."] } },
});
