// Copies files the browser loads directly into public/vendor (not committed; done on dev, build and in Docker).
// MapLibre GL 6 runs map rendering in a web worker that it loads from a URL next to its own module, which the
// Next.js bundler doesn't copy; the app points MapLibre at /vendor/maplibre-gl-worker.mjs instead.
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("public/vendor", { recursive: true });
copyFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "public/vendor/maplibre-gl-worker.mjs");
console.log("[vendor] copied maplibre-gl-worker.mjs");
