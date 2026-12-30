/** Build the web client: bundle src/main.ts -> dist/main.js, copy static files, report gzip sizes. */
import { copyFileSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const root = import.meta.dir;
const dist = join(root, "dist");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const result = await Bun.build({
  entrypoints: [join(root, "src/main.ts")],
  outdir: dist,
  minify: true,
  target: "browser",
  naming: "main.[ext]",
  sourcemap: "none",
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

for (const f of ["index.html", "manifest.webmanifest", "icon.svg"]) {
  copyFileSync(join(root, "public", f), join(dist, f));
}
copyFileSync(join(root, "src/styles.css"), join(dist, "styles.css"));

const js = readFileSync(join(dist, "main.js"));
const css = readFileSync(join(dist, "styles.css"));

// The service worker is cache-first: stamp its cache name with a content hash so a
// new build installs a fresh cache and old assets are dropped on activate.
const version = createHash("sha256").update(js).update(css).digest("hex").slice(0, 10);
const sw = readFileSync(join(root, "public", "sw.js"), "utf8").replaceAll("ndchess-v1", `ndchess-${version}`);
writeFileSync(join(dist, "sw.js"), sw);

const gz = (b: Uint8Array) => gzipSync(b).length;
console.log(`dist/main.js  ${(js.length / 1024).toFixed(1)} KB raw, ${(gz(js) / 1024).toFixed(1)} KB gzip`);
console.log(`dist/styles.css ${(css.length / 1024).toFixed(1)} KB raw, ${(gz(css) / 1024).toFixed(1)} KB gzip`);
console.log(`sw cache: ndchess-${version}`);
const budget = 150 * 1024;
if (gz(js) > budget) {
  console.error(`JS gzip budget exceeded: ${gz(js)} > ${budget}`);
  process.exit(1);
}
