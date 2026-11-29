import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = dirname(fileURLToPath(import.meta.url));

// Two pages: the tutor app (index.html) and the original go/no-go test page (harness.html).
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(root, "index.html"),
        harness: resolve(root, "harness.html"),
      },
    },
  },
});
