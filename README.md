# Provet Cloud ↔ Siigo Nube Integrator

Internal web application for a Colombian veterinary clinic. It reads finished consultations from **Provet Cloud** and issues electronic invoices and credit notes through **Siigo Nube** (which stamps them with the DIAN). Everything here is derived from the code; for design decisions and the audit history see `docs/AUDIT_REPORT.md` and `docs/PROJECT_STATE.md`; the full documentation index is `docs/README.md`; agent instructions live in `.claude/CLAUDE.md`.

---

## Stack

Versions are the ones in `package.json` / `package-lock.json`.

| Piece | Version |
|---|---|
| Next.js (App Router) + React | 16.3.4 + 19.3.0 |
| TypeScript (strict) | 5.9 (`^5.5.4`) |
| Zod | 3.25 (`^3.23.8`) |
| Tailwind CSS | 3.4 |
| React Hook Form | 7.87 |
| Postgres driver (`pg`, direct, no PostgREST) | 8.23 |
| Tests | Vitest 4.1.11 |
| Runtime | Node.js **24.x** (`engines` in `package.json`, same as CI) |
| Hosting | Vercel, region `cle1` (`vercel.json`) |
| Database | Postgres on Supabase |

---

## Getting started

```bash
npm install
cp .env.example .env.local   # then fill it in (table below)
npm run dev                  # http://localhost:3000
```

There is no shared login: every person signs in with their own account (see [Accounts](#accounts)). Create the first one with `scripts/usuarios.ts` before opening the app.

### Environment variables

`.env.example` has the same list with comments. `src/test/readmeEnv.test.ts` fails if this table and the code (`src/`, `scripts/`) disagree.

| Variable | Required | Read by | Purpose |
|---|---|---|---|
| `JWT_SECRET` | yes | `src/services/jwt.ts`, `auth.ts` | HMAC-SHA256 key for the session token (≥ 16 characters) |
| `DATABASE_URL` | yes | `src/services/db.ts` | Postgres connection string (Supabase) |
| `SUPABASE_DB_CA_CERT` | prod | `src/services/db.ts`, `scripts/usuarios.ts` | CA certificate (PEM) for strict TLS to the database |
| `SIIGO_USERNAME` | yes | `src/services/siigoAuth.ts` | Siigo API user |
| `SIIGO_ACCESS_KEY` | yes | `src/services/siigoAuth.ts` | Siigo API access key |
| `SIIGO_PARTNER_ID` | yes | `src/services/siigoAuth.ts` | `Partner-Id` header sent on every Siigo request (3–100 alphanumeric characters) |
| `SIIGO_API_BASE_URL` | no | `src/services/siigoConfig.ts` | Siigo endpoint; default `https://api.siigo.com` (sandbox: `https://api-sandbox.siigo.com`) |
| `SIIGO_BASE_URL` | no | `src/services/siigoConfig.ts` | Legacy read-only alias of the above; never set both to different values (the app then fails without sending requests) |
| `SIIGO_RECONCILE_DELAY_MS` | no | `src/app/api/invoices/route.ts`, `credit-notes/route.ts` | Wait before reconciling with Siigo after an ambiguous emission; default `2000` |
| `DIRECT_EMISSION_ENABLED` | no | `src/services/directEmission.ts` (`invoices/route.ts`, `consultations/route.ts`) | Phase E (E.2): direct emission from the queue. On only with the exact text `true`; anything else → `POST /api/invoices` with `origin: "direct"` answers 409 `direct_emission_disabled` before any claim, and `meta.directEmission` is `false`. Pruebas first (§22.9) |
| `PROVET_BASE_URL` | yes | `src/services/provetApi.ts`, `healthCheck.ts` | Tenant URL including the `provet_id`, e.g. `https://provetcloud.com/12345/api/0.1`; there is no safe default |
| `PROVET_TOKEN_URL` | yes | `src/services/provetAuth.ts` | OAuth2 token endpoint of Provet |
| `PROVET_CLIENT_ID` | yes | `src/services/provetAuth.ts` | OAuth2 client id |
| `PROVET_CLIENT_SECRET` | yes | `src/services/provetAuth.ts` | OAuth2 client secret |
| `PROVET_SYNC_WINDOW_DAYS` | no | `src/services/provetApi.ts` | Days back (`modified__gte`) the queue syncs; default `5`. An unbilled consultation older than the window leaves the queue |
| `NEXT_PUBLIC_QUEUE_POLL_MS` | no | `src/hooks/useConsultationQueue.ts` | Queue refresh interval in ms (exposed to the browser; nothing sensitive); default `20000` |
| `CRON_SECRET` | prod | `src/services/cronAuth.ts`, `src/proxy.ts` | Bearer secret for `POST /api/claims/reconcile` (≥ 32 characters; same value as the GitHub secret). Without it the endpoint answers 503 |
| `RECONCILE_AUTO_RELEASE` | no | `src/services/claimReconciler.ts` | `on` enables automatic release of claims with proven absence; anything else = off |
| `RECONCILE_MIN_AGE_MINUTES` | no | `src/mappers/claimReconciliation.ts` | Minimum age of a `pending` claim to be a reconciliation candidate; default 15, minimum 10 |
| `CREDIT_NOTE_ALERT_BUSINESS_DAYS` | no | `src/mappers/creditNoteQueue.ts` | Business days after which a credit-note-queue item is `overdue`; positive integer, default `3` |
| `BLOB_READ_WRITE_TOKEN` | no | `scripts/migrate-blob-to-postgres.ts` | Legacy: only for `npm run migrate:blob-to-postgres` |

`NODE_ENV` is set by Next.js; do not declare it.

### Accounts

Staff accounts live in the `staff_users` table (`docs/sql/SQL_T8_identidad.sql`). There is no web panel; an administrator manages them from their machine with `scripts/usuarios.ts` (needs `DATABASE_URL` and `SUPABASE_DB_CA_CERT`; output must be a terminal). Roles: `admin`, `employee` (`recepcion` is an alias).

```bash
npx tsx scripts/usuarios.ts crear --email ana@clinica.co --nombre "Ana Pérez" --rol recepcion
npx tsx scripts/usuarios.ts resetear --email ana@clinica.co
npx tsx scripts/usuarios.ts desactivar --email ana@clinica.co
npx tsx scripts/usuarios.ts reactivar --email ana@clinica.co
npx tsx scripts/usuarios.ts cerrar-sesiones --email ana@clinica.co
npx tsx scripts/usuarios.ts listar
```

- `crear` / `resetear` print a temporary password once; the person must change it at first login (10–128 characters). Until then every page redirects to `/settings/password`.
- Passwords are hashed with scrypt N=2^17. Resets, deactivations and revocations take effect in ≤ 60 s (per-instance cache).

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm test` | `vitest run` |
| `npm run lint` | `tsc --noEmit` |
| `npm run typecheck` | Same as `lint` |
| `npm run migrate:blob-to-postgres` | One-off migration from the old Vercel Blob storage (needs `BLOB_READ_WRITE_TOKEN`) |

CI (`.github/workflows/ci.yml`) runs three gates on every push/PR to `main`: `npx tsc --noEmit`, `npx vitest run`, `env -u NODE_ENV npx next build`. Run the same three before every commit.

The other files in `scripts/` (`medir-*.ts`, `probar-*.ts`, `verificar-*.ts`, `smoke-h11.ts`, `buscar-cedula-provet.ts`) are manual measurement/verification tools against real or sandbox APIs. Read the header of each before running it; the `probar-*` ones refuse to run unless `SIIGO_SANDBOX_MODE=true` and a sandbox user are set.

---

## Project structure

```
src/
├── app/            # App Router pages and API routes (api/invoices, credit-notes, consultations, invoice-history, claims/reconcile, health, …)
│   ├── settings/   # credentials, mapping, password, profile
│   └── login/
├── components/     # UI (queue, history, drawers, panels, forms)
├── hooks/          # client hooks (queue polling/cache, edit lock, history pages)
├── mappers/        # pure transformations and rules (Provet → Siigo payloads, queue state, authz)
├── schemas/        # Zod schemas shared by client and server
├── services/       # server side: Provet/Siigo clients, db stores, auth, reconciliation
├── mocks/          # test fixtures; kept out of the production bundle (src/test/noMocksInProduction.test.ts)
├── test/           # cross-cutting tests (CSP headers, mocks, backup workflow, this README)
└── proxy.ts        # route guard (Next 16 `proxy`, Node.js runtime)
scripts/            # operator and measurement tools (run with `npx tsx`)
docs/               # index in docs/README.md
├── PROJECT_STATE.md  # current state and backlog
├── proyecto/       # requirements, UI spec, model matrix, findings protocol
├── apis/           # captured Provet/Siigo docs and measured API evidence
├── sql/            # schema, SQL_*.sql (applied by hand in Supabase)
└── …               # AUDIT_REPORT.md, RESTAURACION_T3.md, design notes
.claude/CLAUDE.md   # agent instructions, loaded by Claude Code
.github/workflows/  # ci.yml, backup.yml, reconcile-claims.yml
vercel.json         # region and security headers
```

Authentication: `src/proxy.ts` verifies the signed session cookie on every non-public route; admin-only routes need the `admin` role in the token.

---

## Operations

### Scheduled jobs (GitHub Actions)

| Workflow | Schedule | What it does | Needs |
|---|---|---|---|
| `reconcile-claims.yml` | hourly at :23 | `POST /api/claims/reconcile` on production | secret `CRON_SECRET`, variable `APP_BASE_URL` |
| `backup.yml` | 02:17 America/Bogotá (+ a keep-alive read at 14:43) | `pg_dump` of `public` as the read-only `backup_reader` role, test restore into a throwaway Postgres 17, `age` encryption, uploaded as an artifact | secrets `BACKUP_DATABASE_URL`, `SUPABASE_DB_CA_CERT`; variable `BACKUP_AGE_RECIPIENT` |

Restoring a backup: `docs/RESTAURACION_T3.md` (needs the private `age` key, which is not in GitHub, Vercel or the repo). Role setup: `docs/sql/SQL_T3_rol_respaldo.sql`.

### Database

Schema lives in `docs/sql/SQL_*.sql` (applied by hand in Supabase; there is no migration runner).

### Deployment

Vercel with Git integration: set the variables above in the project settings and push to `main`. Security headers (HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, and an enforced `Content-Security-Policy`) come from `vercel.json` and are asserted by `src/test/vercelSecurityHeaders.test.ts`. A bad CSP leaves pages blank: after changing it, load the app with DevTools open and issue/query normally; roll back by reverting the commit.

### Credential rotation

- `JWT_SECRET`: replace it in Vercel; all sessions are invalidated.
- A person's password or lost device: they change it at `/settings/password`; an administrator runs `usuarios.ts resetear` or `cerrar-sesiones`.
- Siigo / Provet keys: regenerate them in the provider, then update the variables in Vercel.

### Common problems

| Symptom | Cause / fix |
|---|---|
| Login says "invalid credentials" | Wrong password, unknown email or deactivated account (answered identically on purpose). Check with `usuarios.ts listar` |
| `/api/claims/reconcile` answers 503 | `CRON_SECRET` unset or shorter than 32 characters |
| Siigo answers 429 | Rate limit; the client waits and retries within a bounded budget (`src/services/siigoApi.ts`) |
| PDF/XML download fails | The document is not yet accepted by the DIAN; retry after the status changes |
| The app fails before sending to Siigo | `SIIGO_API_BASE_URL` and `SIIGO_BASE_URL` set to different values |

Logs: Vercel dashboard (functions) and browser DevTools (client).

---

## License

Internal use only — proprietary software.
