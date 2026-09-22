import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

vi.mock("@/services/creditNoteClaims", async () => {
  const actual = await vi.importActual<typeof import("@/services/creditNoteClaims")>("@/services/creditNoteClaims");
  return { ...actual, listOpenCreditNoteClaims: vi.fn(), releaseCreditNoteClaimAsAdmin: vi.fn() };
});

import { GET, DELETE } from "./route";
import { listOpenCreditNoteClaims, releaseCreditNoteClaimAsAdmin } from "@/services/creditNoteClaims";
import { TEST_JWT_SECRET, ADMIN_SESSION, EMPLOYEE_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

let admin: string;
let employee: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  admin = await issueSessionCookie(ADMIN_SESSION);
  employee = await issueSessionCookie(EMPLOYEE_SESSION);
});
beforeEach(() => vi.clearAllMocks());

const url = (q = "") => `http://localhost/api/credit-note-claims${q}`;

describe("GET /api/credit-note-claims", () => {
  it("lists open credit-note claims for an admin", async () => {
    vi.mocked(listOpenCreditNoteClaims).mockResolvedValue([
      { provetCreditNoteId: "60", originalConsultationId: "7", siigoInvoiceId: "GUID-50", status: "unknown", siigoCreditNoteId: null, dianReason: 1, amountCents: 10000, claimedAt: new Date("2026-09-22T10:00:00Z"), resolvedAt: null, lastError: "timeout" },
    ]);
    const res = await GET(requestWithCookie(url(), admin));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.count).toBe(1);
    expect(json.claims[0]).toMatchObject({ provetCreditNoteId: "60", status: "unknown", amountCents: 10000 });
  });

  it("refuses an employee at the handler too (defense in depth)", async () => {
    const res = await GET(requestWithCookie(url(), employee));
    expect(res.status).toBe(403);
    expect(listOpenCreditNoteClaims).not.toHaveBeenCalled();
  });

  it("storage failure → 500, never an empty list", async () => {
    vi.mocked(listOpenCreditNoteClaims).mockRejectedValue(new Error("down"));
    expect((await GET(requestWithCookie(url(), admin))).status).toBe(500);
  });
});

describe("DELETE /api/credit-note-claims", () => {
  it("releases a stuck claim", async () => {
    vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue("released");
    const res = await DELETE(requestWithCookie(url("?provetCreditNoteId=60"), admin, { method: "DELETE" }));
    expect(res.status).toBe(200);
    expect(releaseCreditNoteClaimAsAdmin).toHaveBeenCalledWith("60");
  });

  it("refuses a RESOLVED claim with 409 — it is the only record the DIAN document exists", async () => {
    vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue("refused_resolved");
    const res = await DELETE(requestWithCookie(url("?provetCreditNoteId=60"), admin, { method: "DELETE" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("claim_resolved");
  });

  it("404 when there is nothing to release; 400 without an id", async () => {
    vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue("not_found");
    expect((await DELETE(requestWithCookie(url("?provetCreditNoteId=60"), admin, { method: "DELETE" }))).status).toBe(404);
    expect((await DELETE(requestWithCookie(url(), admin, { method: "DELETE" }))).status).toBe(400);
  });
});
