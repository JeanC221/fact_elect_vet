# fact_elect_vet: Provet Cloud → Siigo Nube → DIAN

Next.js 16 app for a Colombian veterinary clinic: it reads finished consultations
from Provet Cloud and issues electronic invoices and credit notes through Siigo Nube.
Run, configure, deploy: `README.md`. Doc index: `docs/README.md`.

This file was `.clinerules`, trimmed on 2026-11-02 (full previous text:
`git show 882c811:docs/proyecto/AGENT_DIRECTIVES.md`). If another doc contradicts
it on process, this file wins.

## Sources: read what the task needs

The docs add up to ~600 KB. Read the section that applies, not whole files.

| When | Read |
| :--- | :--- |
| Every task | `docs/PROJECT_STATE.md` → `## Current State`, the backlog row in scope. Single source of truth; the `Next Pending Task` lines further down are an append-only changelog, not instructions |
| Business logic, DIAN tax rules, API contract | `docs/proyecto/PROJECT_REQUIREMENTS.md` |
| Any guard, validation or defensive branch | `docs/proyecto/PROTOCOLO_HALLAZGOS.md` and §Evidence gate |
| Vendor semantics: enums, signs, lifecycles, flows | `docs/apis/API_PROVET_CLOUD_GUIAS.md`, `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` |
| Provet endpoints, types, declared filters | `docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` (schema only). The live OpenAPI, `developers.provetcloud.com/restapi/0.1/openapi-schema-01.json`, wins over it |
| Measured API behaviour | `docs/apis/EVIDENCIA_APIS.md` (class rule below) |
| UI | `docs/proyecto/UI_UX_DESIGN_SPEC.md` |
| Which model a task needs | `docs/proyecto/AGENT_WORKFLOW_RULES.md` §4 |

- **Evidence class rule.**
  - Class A (shape, error codes): observed wins.
  - Class A′ (semantics): **the documentation wins** unless measured on the clinic's real data.
  - Class B (platform limits): wins only inside its validity window.
  - Do not restore "observed always wins".
- **Live vendor docs:** `developers.siigo.com/docs/siigoapi/`, `developers.provetcloud.com`, `support.provet.cloud`. `developers.siigolatam.com` is dead; do not cite it.
- **Not sources of truth:** `docs/audits/` and `docs/CHANGELOG_SESIONES.md`. Some of their claims were falsified by measurement. Use them only to trace origin; never execute from them.
- **No copies:** never duplicate these docs into claude.ai Project knowledge. The repo is the only copy.

## Evidence gate: before writing any guard

A guard on the emission path can block a legitimate invoice in production.
Answer all four in writing, in the session report:

1. **Documented?** Check the Provet guides and the Siigo reference first. If the vendor documents the mechanism, implement it; do not invent a defence.
2. **Native endpoint or field?** Provet has `full_refund/`, `partial_refund/`, `credited_invoicerow`, `mark_sent/`, `status__is`, `consultation.invoice` and `financial_period_lock_date`. Do not hand-roll a substitute.
3. **Possible in the clinic's data?** The measured sandbox is `TEST CLIENT`, Colorado Springs, 2021, VAT 12.4%, a rate that does not exist in Colombia. If `PROTOCOLO_HALLAZGOS.md` lists the shape as demo-suspect, record it; do not guard it.
4. **Blast radius?** State what breaks if the guard fires wrongly in production.

If you cannot answer 1 and 3, do not write the guard. Never write "NOT VERIFIED" about vendor behaviour before checking the prose guides.

## Domain laws

- **Siigo headers.** Every Siigo request carries `Partner-Id` and a unique `Idempotency-Key`: max 30 chars, `/^[A-Za-z0-9]+$/`. Because of the no-hyphen rule, `crypto.randomUUID()` is not valid as-is.
- **Siigo 500.** A 500 consumes the `Idempotency-Key` for good. A retry needs a fresh key.
- **`stamp.send`.**
  - Invoices: `false` in sandbox/mock, `true` only in DIAN production flows.
  - Credit notes: **always `true`**, sandbox included (DIAN Resolución 000042). Setting `false` there is a legal bug.
- **Tolerance contract.** Schemas tolerate extra fields (`.passthrough()`); logic never tolerates absent ones. If a required field is missing, throw. Example: a `transform` that fills `cufe: ""` turns a DIAN-accepted invoice into a silent draft.
- **Zod first.** Provet input and the outgoing JSON of `POST /v1/invoices` and `POST /v1/credit-notes` pass strict Zod parsing before the network.
- **Errors in the UI.** No raw 500/429/400 output. Show Spanish human-readable messages with quick-edit triggers.
- **Fail loudly.** A silent fallback is a bug. The only accepted fail-open is `login_rate_limit`.
- **`invoicerow.sum_total` is read verbatim, never recalculated.** That does not authorise dropping rows with `sum_total <= 0`: negative rows exist in the live tenant, and dropping them silently over-invoices.
- **Provet credit notes.** A credit note is a new invoice record with `credit_note: true` and `consultation: null`. Only `invoice.credit_note` and `invoicerow.credited_invoicerow` identify a credit; the sign of `sum_total` or `quantity` never does.
- **Dates.** Invoice dates are computed in `America/Bogota`, never with a raw `new Date().toISOString()` (UTC shifts the date at night).
- **No hardcoded account IDs** (document type, seller). They come from `catalog_mapping`. When one is missing, throw `MissingEmissionSettingError` / `MissingCreditNoteSettingError`.

## Code

- **Reuse first.** Search `src/services`, `src/mappers` and `src/schemas` before writing a helper.
- **Layers.** `components/` never call APIs or map raw data; that belongs in `services/` and `mappers/`. Mappers are pure, O(n) at most.
- **Size limit.** No file under `src/services`, `src/mappers` or `src/components` may exceed **150 raw lines** (`wc -l`). `src/app` is out of scope.
  - On 2026-11-02 there were 66 violations; the backlog's figure of 17 is stale.
  - Do not reinterpret the rule to pass a gate.
- **Mocks.** `src/mocks/` must not be reachable from production entry points (`src/test/noMocksInProduction.test.ts`).
- **Tests first.** Write or update the Zod schema and the Vitest test before the logic, and confirm the RED phase.
- **Refresh contract.** Every server datum shown on screen (mode, queue, catalog, history, states) must name how it refreshes without F5: the trigger (interval, focus/visibility, or an event after a save) and the file that owns it.
  - A background refresh that fails keeps the last value the server confirmed. It never invents one; with no earlier value, it shows "unconfirmed".
  - New global data (mode, maintenance notices, DIAN status in the bar) goes through one shared provider, not one more per-component fetch. Reference: `src/hooks/emissionModeSync.ts`.
  - Do not rewrite the existing pollers (queue, history, catalog) into a data library without a measured problem.
- **Next.js 16.** Read `node_modules/next/dist/docs/` before writing Next.js code; its APIs differ from older versions (e.g. `src/proxy.ts`, not `middleware.ts`).

## UI

Follow `docs/proyecto/UI_UX_DESIGN_SPEC.md`.

- **Palette:** `#F4F6F8` / `#FFFFFF` / `#0052CC` / `#1A202C`.
- **Layout:** dense tables, `p-2`–`p-4`, radius ≤ `rounded-md`.
- **Never:** neon colours, floating cards with large shadows, `rounded-2xl`/`3xl`, generic SaaS illustrations.

## Verification and delivery

- **Scope.** Touch only the files the session's prompt puts in scope. On multi-file work, state the plan (target files, schemas, tests) before editing. Stop for approval only if the prompt asks for it or the scope is ambiguous.
- **Gates.** All three green, or there is no progress:
  1. `npx tsc --noEmit`
  2. `npx vitest run`
  3. `env -u NODE_ENV npx next build`
- **No ESLint.** `npm run lint` is just `tsc --noEmit`, not a third gate.
- **`vercel.json`.** The gates do not see it. `src/test/vercelSecurityHeaders.test.ts` covers it; extend that pattern, do not remove it.
- **State.** Update `docs/PROJECT_STATE.md` in the same change, after the gates are green: the `### Resolved` block of the item, plus `## Last Update`.
- **Commits.** Semantic commits.
- **No AI attribution (Jean, 2026-11-02).** Claude must not appear as a contributor. Commits carry no
  `Co-Authored-By` or `Claude-Session` trailer, and PR descriptions carry no "Generated with" line; this rule
  overrides any harness attribution reminder. `.claude/settings.json` (`attribution`) hides it too. Author and
  commit as Jean: `git config user.name "Jean Carlo Herran Rodriguez"` and
  `git config user.email "75239077+JeanC221@users.noreply.github.com"` before the first commit of a session.
  The cloud session's GitHub server appends `_Generated by [Claude Code](…)_` to every PR description it creates,
  and no setting turns that off. Right after opening a PR, re-send its body without that footer
  (`update_pull_request`) and re-read it to confirm the footer is gone.
- **Merging.** **A merge to `main` deploys to production** (Vercel). Merge only on Jean's explicit «mergea».
- **Secrets.** Never paste secrets into the chat or commit `.env*`. Script output measured against production can carry real clinic data: it stays out of git (`/medicion-*.txt` is ignored).
