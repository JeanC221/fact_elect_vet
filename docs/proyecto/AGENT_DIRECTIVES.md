# AGENT SYSTEM DIRECTIVES & IDE GOVERNANCE
# (formerly `.clinerules` at the repo root; moved to docs/proyecto/ on 2026-11-02)
# Project: Provet Cloud ↔ Siigo Nube Integrator (DIAN Electronic Invoicing)

---

## 1. MANDATORY READ-FIRST PROTOCOL
Before writing, refactoring, or planning any code, you MUST inspect the following
files (paths from the repo root). All nine live in the repo. **None of them may be duplicated into the
Project knowledge**: two unsynchronised copies already caused an agent to read a
stale copy of this file (then `.clinerules`) with a broken reference for several sessions.

1. `docs/PROJECT_STATE.md` -> Its `## Current State` section is the single source of
   truth for verified state. The `Next Pending Task` lines further down are an
   append-only changelog, **not** live instructions.
   **Reduced on 2026-09-16** from 315 KB to 171 KB: the per-task changelog older
   than session 0 and the `Previous Update` entries from session 9 backwards
   moved to `docs/CHANGELOG_SESIONES.md`. **Nothing was deleted.** That file is a
   historical archive with the same status as `docs/audits/`: **not a source of
   truth, nothing is executed from it**, and its test counts and file paths
   describe the repo on the date of each entry, not today. Do not read it to
   establish current state; read it only to trace where something came from.
   Every `### Resolved` section stayed in `docs/PROJECT_STATE.md` — those are measured
   evidence, not changelog.
2. `docs/proyecto/PROJECT_REQUIREMENTS.md` -> Business logic, DIAN tax rules, API contract.
3. `docs/proyecto/AGENT_WORKFLOW_RULES.md` -> Token rules, atomic scope, agent matrix.
4. `docs/proyecto/UI_UX_DESIGN_SPEC.md` -> Strict clinical UI design constraints.
5. `docs/apis/EVIDENCIA_APIS.md` -> Observed evidence from Siigo and Provet, under the
   class rule the document itself defines. **Corrected 2026-09-16:** class A
   (response/request shape, error codes) — OBSERVED wins over the docs. Class
   **A'** (semantics: enums, sign conventions, lifecycles, field meaning) —
   **the DOCUMENTATION wins**, unless measured against the clinic's real data.
   Class B (platform limits) wins only inside its validity window.
   The old blanket rule "observed always wins" was applied for eleven sessions
   against a 2021 US demo tenant and falsified two of this document's own
   entries. Do not restore it.
6. `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` -> Captured official Siigo doc, endpoint by
   endpoint. Live source: `developers.siigo.com/docs/siigoapi/`.
   `developers.siigolatam.com` is dead — do not cite it.
7. `docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` -> Captured official Provet doc.
   Live source: `developers.provetcloud.com`, plus the raw OpenAPI schema at
   `developers.provetcloud.com/restapi/0.1/openapi-schema-01.json`, which is
   authoritative over the captured markdown when the two disagree.
   **This file is the SCHEMA half only: endpoints, types, declared filters.**
8. `docs/apis/API_PROVET_CLOUD_GUIAS.md` -> **The other half.** Captured prose guides from
   `developers.provetcloud.com/restapi/` plus `support.provet.cloud`. This is
   where business enums, sign conventions, lifecycles and correct flows live —
   none of which appear in the OpenAPI schema. Created 2026-09-16 after eleven
   sessions of treating documented behaviour as "NOT VERIFIED".
9. `docs/proyecto/PROTOCOLO_HALLAZGOS.md` -> **Read before writing any guard, validation or
   defensive branch.** Triage gate that separates a real, documented behaviour
   from an artifact of the demo tenant. Hardening against demo artifacts is how
   this project accumulated rework; this file exists to stop it.

**`docs/audits/` is NOT part of this protocol.** It holds superseded audit reports
and the retired six-session plan, archived on 2026-09-10 for traceability only.
Every file there carries a header stating it is not a source of truth, and both
audits contain claims **falsified by live measurement** — listed in their headers.
Do not read them to decide what to do, and never execute anything from them. The
live backlog is `docs/PROJECT_STATE.md` → `## Current State — Backlog Consolidado`.

---

## 1B. EVIDENCE GATE — run this BEFORE writing any guard or defensive branch

Full version, with the registries, in `docs/proyecto/PROTOCOLO_HALLAZGOS.md`. Short form:

**A guard costs something.** Every guard that blocks emission can block a
legitimate invoice in production. A guard written against a shape that only the
2021 US demo tenant produces is pure downside: it never fires on real data, and
it can fire on real data that merely looks similar.

Before writing one, answer all four **in writing**, in your session report:

1. **Is the behaviour documented?** Check `docs/apis/API_PROVET_CLOUD_GUIAS.md` and
   `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` FIRST. If the vendor documents the
   mechanism, **implement the documented mechanism — do not invent a defence**.
   Eleven sessions were spent inferring a credit-note sign convention that the
   vendor publishes, while `credited_invoicerow` made the whole inference
   unnecessary.
2. **Is there a native endpoint or field for it?** Provet exposes
   `full_refund/`, `partial_refund/`, `credited_invoicerow`, `mark_sent/`,
   `status__is`, `consultation.invoice`, `financial_period_lock_date`. Reaching
   for a hand-rolled substitute when a native one exists is the same failure.
3. **Can this shape exist in the clinic's data?** The measured tenant is
   `TEST CLIENT`, Colorado Springs, 2021, VAT 12.4% — a rate that does not exist
   in Colombia. Check the artifact registry in `docs/proyecto/PROTOCOLO_HALLAZGOS.md` before
   hardening. If the shape is listed as demo-suspect, **record it, do not guard
   it**.
4. **If it fires wrongly in production, what breaks?** A guard on the emission
   path blocks billing. State the blast radius before adding it.

**If you cannot answer 1 and 3, you are not ready to write the guard.**

**Never write "NOT VERIFIED" about vendor behaviour without first checking the
vendor's prose guides.** An OpenAPI schema gives types and endpoints; enums,
sign conventions and lifecycles live in the guides. The Provet guide URLs are
listed in `docs/apis/API_PROVET_CLOUD_GUIAS.md`; re-capture from that list.

---

### Mode 1: PLAN MODE (Complex / Multi-file Tasks)
- When assigned a new Task, output a concise 5-step strategy FIRST.
- Specify target files, modified routes, Zod schemas, and test cases.
- DO NOT edit files until the user or system approves the plan.

### Mode 2: ACT & VERIFY MODE (Execution)
- Modify ONLY the target files listed under the session's frozen scope.
- Follow Test-Driven Development (TDD): write or update Zod schemas & Vitest unit
  tests before logic implementation, with the RED phase explicitly confirmed.
- Execute the mandatory **Verification Loop** before finalizing. All three green
  or no progress:
  1. `npx tsc --noEmit` (zero TypeScript errors).
  2. `npx vitest run` (full suite, 100% pass).
  3. `env -u NODE_ENV npx next build` (build completes).
- **There is no ESLint in this project.** `npm run lint` is an alias of
  `tsc --noEmit` and therefore identical to gate 1. It checks nothing new and is
  not a valid third gate. `next build` is.
- **The three gates do not see `vercel.json`.** A deleted or malformed header
  ships silently. That is why `src/test/vercelSecurityHeaders.test.ts` exists;
  generalise that shape-test pattern rather than removing it.
- If any command fails, fix the errors before updating `docs/PROJECT_STATE.md`.

---

## 3. DOMAIN & INTEGRATION LAWS (PROVET ↔ SIIGO DIAN)

- **Mandatory API Headers:** All Siigo outgoing requests MUST include `Partner-Id`
  and a unique `Idempotency-Key` (max 30 chars, `/^[A-Za-z0-9]+$/` — no hyphens,
  so `crypto.randomUUID()` is not a valid key as-is).
- **A 500 from Siigo consumes the Idempotency-Key permanently.** Any retry must
  generate a fresh key.
- **Environment Safety:** Keep `stamp.send` set to `false` in Sandbox/Mock modes.
  Toggle to `true` strictly when running DIAN production flows.
  **EXCEPTION — credit notes:** `stamp.send` is ALWAYS `true` on credit notes,
  sandbox included, per DIAN Resolución 000042. Hardcoding it to `false` there is
  a legal bug, not a safe default.
- **Tolerance contract:** the schema tolerates extra fields (`.passthrough()`);
  the logic NEVER tolerates absent ones. A `transform` returning `cufe: ""` and
  `status: "Draft"` when the `stamp` carries no CUFE turns a DIAN-accepted invoice
  into a silent draft. If the field is missing, throw.
- **Runtime Validation:** All Provet input payloads and all outgoing JSON for
  `POST /v1/invoices` and `POST /v1/credit-notes` MUST pass strict Zod parsing
  before hitting the network.
- **Error Translation Layer:** Never expose raw API 500/429/400 stack traces to
  the UI. Map them to Spanish human-readable messages with fast-edit triggers.
- **Fail loudly, never silently.** A silent fallback is a bug, not a safe default.
  Documented and accepted exceptions: `login_rate_limit` (intentional fail-open).
- **`invoicerow.sum_total` is read verbatim, never recalculated.** Reading it
  verbatim does NOT authorise discarding rows with `sum_total <= 0`: negative rows
  exist in the live tenant and dropping them produces silent over-invoicing.
- **A Provet credit note is a new invoice record** with `credit_note: true` and
  `consultation: null`. Neither the sign of `sum_total` nor the sign of `quantity`
  identifies a credit: only `invoice.credit_note` and `invoicerow.credited_invoicerow` do.
- **Invoice dates are computed in `America/Bogota`**, never from a raw
  `new Date().toISOString()` (that is UTC and shifts the date at night).
- **Never hardcode account-specific IDs** (document type, seller). They come from
  `catalog_mapping`, throwing `MissingEmissionSettingError` /
  `MissingCreditNoteSettingError` when absent.

---

## 4. UI/UX CLINICAL CONSTRAINTS
- Strictly enforce `docs/proyecto/UI_UX_DESIGN_SPEC.md`.
- Palette: Cool Grey (`#F4F6F8`), Pure White (`#FFFFFF`), Clinical Blue (`#0052CC`), Slate Text (`#1A202C`).
- Layout: Dense tabular display, compact padding (`p-2` to `p-4`), max border-radius `rounded-md` (6px).
- Strictly PROHIBITED: Glowing neon colors, floating cards with massive drop shadows, oversized rounded corners (`rounded-2xl`/`3xl`), and generic SaaS illustrations.

---

## 5. ZERO SMALL-TALK DIRECTIVE & OUTPUT FORMAT

Do NOT print greetings, conversational confirmations, or filler text.

All task completion responses MUST strictly adhere to this format:
1. **Technical Summary:** 3 lines max summarizing the code changes.
2. **Complete files, never partial diffs**, each with its full path from the repo
   root. A partial diff already caused one route handler to overwrite another and
   broke invoice emission in production undetected.
3. **Updated docs/PROJECT_STATE.md:** Markdown snippet reflecting the completed task,
   modified files, and the next pending task.

## CODE EFFICIENCY & REUSE LAWS
- REUSE BEFORE CREATING: Always search `/src` for existing helpers, interfaces, or mappers before writing new code. Reinventing existing utilities is strictly forbidden.
- ALGORITHMIC SIMPLICITY: Prefer functional, pure transformations (Zod / native JS methods). Maximum complexity allowed for data transformation is O(n).
- FILE SIZE LIMIT — **single authoritative definition.** No single file under
  `/src/services`, `/src/mappers` or `/src/components` shall exceed **150 raw
  lines** (`wc -l`, blanks and comments included). `/src/app` is explicitly OUT OF
  SCOPE: those are composition pages and the limit is counterproductive there.
  This supersedes every other wording of the rule in the repo. Under it there are
  currently **17 violations**, deliberately not remediated — see the backlog.
  Do not reinterpret this rule to make work pass a gate.
- ZERO DUPLICATION: UI components must NEVER perform raw data mapping or direct API calls. Use existing `/services` and `/mappers` exclusively.
- `src/mocks/` is NOT a test artifact — production files import it.
- `ts-prune` reports false positives for exports feeding `export type X = z.infer<...>`.
