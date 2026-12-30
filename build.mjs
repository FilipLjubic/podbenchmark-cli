import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const cliDir = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(cliDir, "dist");
const entryOutfile = resolve(distDir, "podbenchmark.mjs");

rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

const runBuild = await Bun.build({
  entrypoints: [resolve(cliDir, "src/run.ts")],
  outdir: distDir,
  naming: "run.mjs",
  target: "node",
  minify: true,
});
if (!runBuild.success) {
  for (const log of runBuild.logs) console.error(log);
  process.exit(1);
}

const mainBuild = await Bun.build({
  entrypoints: [resolve(cliDir, "src/main.ts")],
  outdir: distDir,
  naming: "podbenchmark.mjs",
  target: "node",
  minify: true,
  plugins: [
    {
      name: "external-run-chunk",
      setup(build) {
        build.onResolve({ filter: /^\.\/run$/ }, () => ({
          path: "./run.mjs",
          external: true,
        }));
      },
    },
  ],
});
if (!mainBuild.success) {
  for (const log of mainBuild.logs) console.error(log);
  process.exit(1);
}

const entryCode = readFileSync(entryOutfile, "utf8");
if (!entryCode.startsWith("#!")) {
  writeFileSync(entryOutfile, `#!/usr/bin/env node\n${entryCode}`);
}
chmodSync(entryOutfile, 0o755);
