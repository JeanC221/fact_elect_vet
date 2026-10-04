import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `.github/workflows/backup.yml` is invisible to tsc, vitest and `next build`: a
 * deleted `age -r`, a `sslmode=require` or a widened upload path would ship silently.
 * This asserts SHAPE only; the proof that the backup works is a real run of the
 * workflow (task 3.13), not this file. No YAML parser is a dependency, so it is text.
 */
const yml = readFileSync(
  path.resolve(process.cwd(), ".github/workflows/backup.yml"),
  "utf8",
);
const noComments = yml
  .split("\n")
  .map((l) => l.replace(/^\s*#.*$/, ""))
  .join("\n");

describe("backup workflow", () => {
  it("never weakens TLS towards the database", () => {
    expect(noComments).not.toMatch(/sslmode=(require|disable|allow|prefer)/i);
    expect(noComments).not.toMatch(/PGSSLMODE:\s*(require|disable|allow|prefer)/i);
    expect(noComments).not.toMatch(/rejectUnauthorized/);
    expect(noComments).toContain("PGSSLMODE=verify-full");
    expect(noComments).toContain("PGSSLROOTCERT=");
  });

  it("encrypts with a public key before anything is uploaded", () => {
    expect(noComments).toMatch(/age -r "\$BACKUP_AGE_RECIPIENT"/);
    expect(noComments.indexOf("age -r")).toBeLessThan(
      noComments.indexOf("actions/upload-artifact"),
    );
    expect(noComments).not.toMatch(/age\s+(-p|--passphrase)/);
  });

  it("uploads only encrypted dump, checksum and counts, and fails if empty", () => {
    const block = noComments.split("actions/upload-artifact")[1] ?? "";
    const pathLines = block
      .split("path: |")[1]
      .split("\n")
      .slice(1)
      .map((l) => l.trim())
      .filter((l) => l.startsWith("backup/"));
    expect(pathLines).toEqual([
      "backup/*.dump.age",
      "backup/*.dump.age.sha256",
      "backup/counts.txt",
    ]);
    expect(block).toMatch(/if-no-files-found:\s*error/);
    expect(block).toMatch(/retention-days:/);
  });

  it("has minimal permissions, a timeout and serialised runs", () => {
    expect(noComments).toMatch(/^permissions:\n\s+contents: read\n/m);
    expect(noComments).not.toMatch(/contents:\s*write/);
    expect(noComments).toMatch(/timeout-minutes:\s*15\b/);
    expect(noComments).toMatch(/concurrency:\n\s+group: nightly-backup\n\s+cancel-in-progress: false/);
  });

  it("only uses official actions", () => {
    const uses = [...noComments.matchAll(/uses:\s*([^\s@]+)@/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/^actions\//);
  });

  it("runs nightly at an odd minute and can simulate a failure", () => {
    const crons = [...noComments.matchAll(/cron:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(crons).toEqual(["17 7 * * *", "43 19 * * *"]);
    for (const c of crons) expect(Number(c.split(" ")[0])).not.toBe(0);
    expect(noComments).toMatch(/workflow_dispatch:/);
    expect(noComments).toMatch(/simulate_failure:/);
  });

  it("restores and compares before encrypting, with a postgres 17 service", () => {
    expect(noComments).toMatch(/image: postgres:17\b/);
    expect(noComments).toContain("postgresql-client-17");
    expect(noComments.indexOf("pg_restore")).toBeLessThan(noComments.indexOf("age -r"));
    expect(noComments).toContain("relrowsecurity");
    expect(noComments).toMatch(/--format=custom/);
  });

  it("reads secrets only from secrets/vars, never inline", () => {
    expect(noComments).toContain("secrets.BACKUP_DATABASE_URL");
    expect(noComments).toContain("secrets.SUPABASE_DB_CA_CERT");
    expect(noComments).toContain("vars.BACKUP_AGE_RECIPIENT");
    expect(noComments).not.toMatch(/age1[a-z0-9]{20,}/);
    expect(noComments).not.toMatch(/postgres(ql)?:\/\/backup_reader/);
  });

  it("has no push trigger and a keep-alive that uploads nothing", () => {
    expect(noComments).not.toMatch(/^\s+push:/m);
    const [before, keepAlive] = noComments.split(/^  keep-alive:/m);
    expect(keepAlive).toBeDefined();
    expect(keepAlive).not.toContain("upload-artifact");
    expect(keepAlive).toContain("github.event.schedule == '43 19 * * *'");
    expect(keepAlive).toMatch(/invoice_claims/);
    expect(keepAlive).toMatch(/audit_events/);
    expect(keepAlive).toContain("PGSSLMODE=verify-full");
    expect(before).toContain("github.event.schedule != '43 19 * * *'");
  });
});
