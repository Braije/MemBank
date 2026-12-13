import { chmodSync, copyFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const source = join(root, "scripts", "hook");
const hooksDir = join(root, ".git", "hooks");
const ciScript = join(root, "scripts", "ci-run.sh");
const hooks = ["pre-push", "post-merge", "post-rewrite"];

mkdirSync(hooksDir, { recursive: true });
chmodSync(ciScript, 0o755);

for (const name of hooks) {
  const target = join(hooksDir, name);
  copyFileSync(source, target);
  chmodSync(target, 0o755);
  console.log(`hook installed: ${target}`);
}
