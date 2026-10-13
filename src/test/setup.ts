import { vi } from "vitest";

/**
 * T8 (8.20) — vitest `setupFiles`, applied to every test file. The fixture
 * sessions of `sessionRequest.ts` are person tokens, and `verifySession`
 * reads the person's `staff_users` row. This serves the two FIXTURE ids from
 * memory; every other id (the store's own tests, `staffSession.ts`'s
 * `STAFF_ID` over a fake pool) still reaches the real `findStaffUserById`.
 * The factory runs only in files that import the store, and imports the
 * fixture lazily, so pure tests pay nothing for it.
 */
vi.mock("@/services/staffUserStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/staffUserStore")>();
  const { fixtureStaffUser } = await import("@/test/sessionRequest");
  return {
    ...actual,
    findStaffUserById: async (id: string) => fixtureStaffUser(id) ?? actual.findStaffUserById(id),
  };
});
