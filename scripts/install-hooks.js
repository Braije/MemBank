import { chmodSync, copyFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const source = join(root, "scripts", "pre-push");
const hooksDir = join(root, ".git", "hooks");
const target = join(hooksDir, "pre-push");
const ciScript = join(root, "scripts", "ci-pre-push.sh");

mkdirSync(hooksDir, { recursive: true });
copyFileSync(source, target);
chmodSync(target, 0o755);
chmodSync(ciScript, 0o755);
console.log(`pre-push hook installed: ${target}`);
