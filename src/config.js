import { resolve } from "node:path";

const DEFAULT_PORT = 7788;
const DEFAULT_ROOT = "memory";
const MAX_BODY_BYTES = 16 * 1024 * 1024;

function parsePort(value) {
  if (value === undefined || value === "") return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`MEMBANK_PORT must be an integer between 1 and 65535, got "${value}".`);
  }
  return port;
}

export function loadConfig(env = process.env) {
  return {
    host: env.MEMBANK_HOST || "127.0.0.1",
    port: parsePort(env.MEMBANK_PORT),
    root: resolve(env.MEMBANK_ROOT || DEFAULT_ROOT),
    maxBodyBytes: MAX_BODY_BYTES,
  };
}
