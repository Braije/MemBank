import { describe, expect, test } from "bun:test";
import { loadConfig } from "../src/config.js";

describe("config", () => {
  test("uses the local defaults", () => {
    const config = loadConfig({});
    expect(config.host).toBe("127.0.0.1");
    expect(config.port).toBe(7788);
    expect(config.root.endsWith("memory")).toBe(true);
    expect(config.maxBodyBytes).toBe(16 * 1024 * 1024);
  });

  test("reads the port and the root", () => {
    const config = loadConfig({ MEMBANK_PORT: "9000", MEMBANK_ROOT: "bank" });
    expect(config.port).toBe(9000);
    expect(config.root.endsWith("bank")).toBe(true);
  });

  test("reads the bind host", () => {
    expect(loadConfig({}).host).toBe("127.0.0.1");
    expect(loadConfig({ MEMBANK_HOST: "0.0.0.0" }).host).toBe("0.0.0.0");
  });

  test("rejects an invalid port", () => {
    for (const value of ["0", "65536", "abc", "1.5"]) {
      expect(() => loadConfig({ MEMBANK_PORT: value })).toThrow();
    }
  });
});
