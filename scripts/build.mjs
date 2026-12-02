// Bundles the frame page into ui/app.js and ui/app.css; Noyau inlines both into a self-contained document.
import { build } from "esbuild";

await build({
  entryPoints: { app: "ui-src/main.jsx" },
  outdir: "ui",
  bundle: true,
  format: "iife",
  minify: true,
  target: ["es2020", "safari15"],
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  legalComments: "none",
  logLevel: "info",
});
