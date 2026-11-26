import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import type { SourceFile } from "../../src/core/check.ts";

const SKIP = new Set([
  "node_modules",
  ".git",
  ".wrangler",
  "dist",
  "build",
  ".next"
]);
const WANT = /(\.(m?[jt]sx?|sql)|^wrangler\.(jsonc?|toml))$/;
// Tests are full of deliberately broken snippets.
const TEST = /\.(test|spec)\.[jt]sx?$|\.d\.ts$/;
const MAX_FILES = 2_000;
const MAX_BYTES = 512 * 1024;

/** Source, SQL and wrangler config files under `root`, skipping build output. */
export async function readProject(root: string): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  async function walk(dir: string) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (out.length >= MAX_FILES) return;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        const skip = SKIP.has(entry.name) || entry.name.startsWith(".");
        if (!skip && entry.name !== "test" && entry.name !== "__tests__")
          await walk(path);
      } else if (WANT.test(entry.name) && !TEST.test(entry.name)) {
        if ((await stat(path)).size > MAX_BYTES) continue;
        out.push({
          path: relative(root, path),
          text: await readFile(path, "utf8")
        });
      }
    }
  }
  await walk(root);
  return out;
}
