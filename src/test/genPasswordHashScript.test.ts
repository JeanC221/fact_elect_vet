import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SCRYPT_PARAMS, needsRehash, verifyPassword } from "@/services/passwordHash";

/**
 * T8 (8.2): the generator used to carry its own copy of the parameters, so
 * raising `SCRYPT_PARAMS` would have left it silently issuing 2^14 hashes. It
 * now imports `hashPassword`; this runs the real script the way the operator
 * does (password on stdin, `tsx`, no `@/` alias) and checks what comes out.
 */
describe("scripts/gen-password-hash.ts", () => {
  it("emits a hash at the current SCRYPT_PARAMS that the app verifies", async () => {
    const root = resolve(__dirname, "../..");
    // `node <tsx cli>` instead of `.bin/tsx`: the shim is a .cmd on Windows.
    // stderr is captured so a crash shows the script's own message.
    const run = spawnSync(process.execPath, [resolve(root, "node_modules/tsx/dist/cli.mjs"), "scripts/gen-password-hash.ts"], {
      cwd: root,
      input: "Una-clave#2026",
      encoding: "utf8",
    });
    expect(run.status, run.stderr).toBe(0);
    const out = run.stdout.trim();
    const [, N, r, p] = out.split(".");
    expect([Number(N), Number(r), Number(p)]).toEqual([SCRYPT_PARAMS.N, SCRYPT_PARAMS.r, SCRYPT_PARAMS.p]);
    expect(needsRehash(out)).toBe(false);
    expect(await verifyPassword("Una-clave#2026", out)).toBe(true);
  }, 30_000);
});
