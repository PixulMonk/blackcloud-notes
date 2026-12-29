import path from "path";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import packageJson from "./package.json";
import { injectCspMeta } from "./src/lib/ai/csp";

// Limits where the page may send requests to: this site, the BlackCloud API,
// and loopback addresses (for the optional local Ollama integration). Build
// only; the dev server needs websockets for hot reload.
function connectSrcPolicy(apiUrl: string | undefined): Plugin {
  return {
    name: "blackcloud-connect-src-csp",
    apply: "build",
    transformIndexHtml(html) {
      const result = injectCspMeta(html, apiUrl);
      if (result === null) {
        this.warn(
          "VITE_API_URL is not set, so the Content-Security-Policy was not added.",
        );
        return html;
      }
      return result;
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), tailwindcss(), connectSrcPolicy(env.VITE_API_URL)],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    optimizeDeps: {
      exclude: ["argon2-browser"],
      // Found only when the chat first loads it, and pre-bundling it that late
      // reloads the page, which locks the vault.
      include: ["@tiptap/static-renderer/pm/markdown"],
    },
    define: {
      __APP_VERSION__: JSON.stringify(packageJson.version),
    },

    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes("node_modules")) {
              return;
            }

            if (id.includes("pdfmake") || id.includes("vfs_fonts")) {
              return "vendor-pdfmake";
            }

            if (id.includes("lowlight") || id.includes("highlight.js")) {
              return "vendor-highlight";
            }

            if (id.includes("@tiptap") || id.includes("prosemirror")) {
              return "vendor-tiptap";
            }

            if (
              id.includes("react/") ||
              id.includes("react-dom") ||
              id.includes("react-router")
            ) {
              return "vendor-react";
            }
          },
        },
      },
    },
  };
});
