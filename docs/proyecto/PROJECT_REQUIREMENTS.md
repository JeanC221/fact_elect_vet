# Project Requirements Specification and Guidelines
**Provet Cloud ↔ Siigo Nube Integrator (DIAN Electronic Invoicing)**

This document serves as the complete technical and functional reference for the project to ensure architectural consistency across all development environments and associated chat sessions.

---

## 1. Project Overview & Scope

### 1.1 System Nature
- **Type:** Internal Web Application (Middleware API + Operational Dashboard).
- **Purpose:** Automate the issuance of DIAN-approved Electronic Invoicing in Colombia, eliminating manual data entry between the clinical PMS (**Provet Cloud**) and the accounting ERP (**Siigo Nube**).
- **Deployment Environment & Domain:** Vercel / Render / AWS hosted under a private corporate instance or subdomain of the clinic (e.g., `https://invoicing.yourvetclinic.com`).
- **Access & User Security:** Dashboard protected by JWT-based authentication, strictly restricted to authorized reception and administrative staff.

### 1.2 Core Functional Requirements
1. **Automated Consultation Ingestion:** Ingest services, products, owners, and patients data from Provet Cloud via REST API (`/consultations`, `/clients`, `/patients`) and real-time Webhooks (`List of Webhook Triggers` - Event `45: Consultation finalized`).
2. **Preview & Interaction (1-Click Invoicing):** An agile interface enabling receptionists to validate or adjust critical client details (ID/NIT, address, email, payment method) before confirming emission.
3. **Dynamic Catalog Mapping:** Administrative module to dynamically link Provet items/services with Siigo product/tax codes (`/products`) and map Provet payment methods to active Siigo payment types (`/payment-types`).
4. **Accounting & DIAN Tax Transformation:** Build the strict JSON payload for `POST /v1/invoices` adhering to Resolution 948 and DIAN health parameters, if applicable.
5. **Integrated Emission & Transmission:** Direct electronic signing (`stamp.send: true`), **CUFE** hash retrieval, and automated email dispatch to the end client (`mail.send: true`).
6. **Auditing, History & Retries:** Transaction logging (Drafts, Accepted, Rejected) with visible technical details and a 1-click retry mechanism.
7. **Credentials Configuration Module:** Protected view where administrators input access keys (`Partner-Id`, `Username`, `Access Key`, `Client ID`, `Client Secret`) and dynamically toggle between **Test Mode (Mock/Sandbox)** and **Production Real Mode**.

### 1.2.1 Payment methods the clinic accepts (H-17)

Confirmed by the clinic **owner on 2026-09-22**. Recorded here because until that
date it existed nowhere: the list lived as an array literal inside
`src/app/settings/mapping/page.tsx`, chosen by nobody anyone could name, and it
offered `Nequi/Daviplata` — a method the clinic does not accept under that name.

| Method | Note |
|---|---|
| `Efectivo` | |
| `Transferencia Bancolombia` | Cuenta «Bancolombia cte» en Siigo |
| `Transferencia Davivienda` | Cuenta «Davivienda ahorros» en Siigo. Hasta que la contadora cree su forma de pago en Siigo, queda sin mapear y no se ofrece en el cajón |
| `Datáfono` | Crédito y débito juntos: ambos iban al mismo tipo de Siigo («Datáfonos transitorios») |

**Update 2026-10-21 (Jean, approved):** the 2026-09-22 list (`Transferencia`, `Tarjeta Crédito`, `Tarjeta Débito`) was split by where the money lands, because Siigo keeps one account per channel and the clinic wants that control. Saved mappings for the removed entries are dropped on the next reconcile; the admin maps the new ones. Past invoices are unaffected. Nequi has no entry of its own: record it under the bank account it lands in (to be confirmed with the owner).

The list is **this app's own vocabulary**, not Provet's. The receptionist picks
one in the Quick-Edit drawer; nothing is read from Provet's payment records.
`GET /paymentmethod/` returns 403 on this account (measured 2026-09-22, wants
`Settings: Settings page`) and **that blocks nothing** — do not request that
permission on its account.

The value travels into the DIAN document, so changing this list is a fiscal
change and needs the owner's word. It lives in `src/mappers/paymentMethods.ts`;
update this table and `src/mappers/paymentMethods.test.ts` in the same commit.

**Decided 2026-10-12 (T10, task 10.20; Jean's answers of 2026-10-07, `docs/AUDIT_REPORT.md` §12.5):**

| Topic | Decision |
|---|---|
| Payment source | The **receptionist** stays the source of the payment method on the DIAN document, even if Provet recorded another `payment_type`. Reason: each Siigo payment type carries its own ledger account (cash vs. bank/card terminal) and DIAN payment-means code, so the choice is not cosmetic. Provet's own `payment_type` is not read. Divergence with the clinical record is **accepted** |
| Mixed payment | **Not supported in T10.** One payment per invoice (`payments: [{ id, value }]`). Jean: almost always a single payment; a mixed one "may happen" → invoiced by hand in Siigo Nube |
| Withholdings (ReteIVA/ReteICA) | **Not sent.** No `retentions` in the payload. No answer on whether any client is a withholding agent ⇒ default "no" |

Reopen any of these only if the clinic reports a real case (a withholding-agent
client, or mixed payments at a frequency that makes manual invoicing costly):
that is a new task, not part of T10.

### 1.3 Non-Essential Requirements (Wishlist / Future Phases)
- Bulk report export in Excel/CSV formats.
- Graphical dashboards for daily and monthly sales metrics.
- Automated invoice PDF delivery via WhatsApp API.

---

## 2. Security Directives & Sensitive Data Protection

Given the handling of personal data (Tax ID/Cedula, emails, physical addresses) and legal liability before the DIAN:

1. **Secrets Management:**
   - Absolute prohibition of hardcoding API keys within source code.
   - Credentials must be retrieved exclusively from Environment Variables (`.env`) or an encrypted database layer (AES-256).
2. **Frontend & Session Security:**
   - Enforced HTTPS protocol.
   - JWT session tokens stored in cookies with `HttpOnly`, `SameSite=Strict`, and `Secure` flags.
   - Defense mechanisms against XSS, CSRF, and Clickjacking vulnerabilities.
3. **Staff Identity & Authentication (T8):**
   - One account per person (`staff_users`); no shared credentials once rollout ends. Roles: `admin`, `employee`.
   - Passwords stored only as scrypt hashes (N=2^17, r=8, p=1, per-credential salt). Minimum 15, maximum 128 characters.
   - Temporary passwords (created/reset from the admin panel `/settings/users`; `scripts/usuarios.ts` remains as the emergency fallback when no admin can sign in) force a password change at first login; until then every page redirects and every API answers 403 `password_change_required`.
   - Session revocation per person (reset, deactivate, revoke-sessions, password change) propagates in ≤ 60 s.
   - Invoices and annulments record who performed them (`display_name` shown in history; never email or id).
   - Per-person accounts are the only login: the legacy shared per-role login was removed in T8 (8.20).
4. **API Integration Standards (Siigo & Provet):**
   - Mandatory `Partner-Id` header in all requests to Siigo (between 3 and 100 valid alphanumeric characters).
   - `Idempotency-Key` header (alphanumeric, max 30 characters) on `POST /v1/invoices` endpoints to prevent duplicate invoice generation.
   - Automatic JWT Token renewal (`POST /auth`) prior to expiration (24h validity).

---

## 3. Fallbacks, Fault Tolerance & Error Handling

The system must intercept raw API error codes and present human-readable messages alongside immediate corrective options:

| Error Code | Cause / Trigger | User-Facing Message | Suggested Fallback / Action |
| :--- | :--- | :--- | :--- |
| `invalid_identification` | Invalid Cedula/NIT format. | "The entered ID or NIT is invalid for DIAN processing." | Enable inline editing modal to correct the Tax ID before retrying. |
| `invalid_total_payments` | Discrepancy between line items subtotal and payment total. | "The total paid amount does not match the consultation total." | Automatically recalculate line-item decimals and smooth rounding differences. |
| `parameter_required` | Missing mandatory field (e.g., email, address). | "Customer email address is required to dispatch the invoice." | Highlight the missing field for fast manual entry and retry. |
| `requests_limit` (429) | Exceeded 100 req/min rate limit (or 10 req/min in Sandbox). | "Invoicing server busy. Retrying automatically..." | Trigger an automatic retry using an Exponential Backoff algorithm. |
| `service_unavailable` (503)| Siigo or DIAN services temporarily offline. | "DIAN service is unreachable. Invoice saved as Draft." | Store document as `Draft` and place into an asynchronous retry queue. |

---

## 4. Performance Standards, Metrics & Web Benchmarks

To ensure a seamless operational experience adhering to high industry performance benchmarks:

- **Target Core Web Vitals:**
  - **LCP (Largest Contentful Paint):** `< 2.5s`
  - **INP (Interaction to Next Paint):** `< 200ms`
  - **CLS (Cumulative Layout Shift):** `< 0.1`
- **Standard Performance Measurement Tools:**
  1. **Google Lighthouse / PageSpeed Insights:** Speed, accessibility, best practices, and technical SEO evaluations.
  2. **WebPageTest / GTmetrix:** Deep-dive analysis into network waterfalls, TTFB (Time to First Byte), and initial rendering pipeline.
- **Optimization Strategies:**
  - Hybrid rendering (SSR for shell layouts, Client Components for isolated interactive controls).
  - Lazy loading for large historical data tables.
  - Caching and *Revalidation* strategy for Siigo static catalogs (`/products`, `/payment-types`) to avoid hitting API rate limits.

---

## 5. Code Cleanliness & Architectural Rules

- **Zero Dead Code:** Strip unused functions, declared but unreferenced variables, legacy imports, and commented code blocks prior to commits.
- **Strict Layer Decoupling:**
  - `/services`: Direct HTTP communication layer with external APIs (Provet, Siigo).
  - `/mappers`: Pure, side-effect-free JSON data transformation utilities.
  - `/components`: Modular, responsive, and interactive UI components.
- **Forms & Validation:** Leverage React Hook Form combined with Zod schema validation (or lightweight equivalents) for strict runtime checking across client and server.