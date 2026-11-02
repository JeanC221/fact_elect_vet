-- C-19 — credit_note_claims. Correr a mano en el SQL Editor de Supabase
-- ANTES de desplegar el código de C-19: desde este despliegue el botón
-- Anular (C-10) consulta esta tabla, y sin ella falla con
-- "relation credit_note_claims does not exist".
--
-- Idempotente. NO toca invoice_claims.
--
-- Diferencia con el SQL de docs/DISENO_NOTA_CREDITO.md §4 (2026-09-16):
-- se añade amount_cents. Hace falta para el tope acumulado por factura
-- (la suma de NC parciales nunca puede superar la factura), que el diseño
-- original no modelaba.

CREATE TABLE IF NOT EXISTS credit_note_claims (
  provet_credit_note_id    text PRIMARY KEY,
  original_consultation_id text NOT NULL,
  siigo_invoice_id         text NOT NULL,
  status                   text NOT NULL DEFAULT 'pending',
  siigo_credit_note_id     text,
  dian_reason              smallint NOT NULL,
  idempotency_key          text NOT NULL,
  amount_cents             bigint NOT NULL CHECK (amount_cents > 0),
  claimed_at               timestamptz NOT NULL DEFAULT now(),
  resolved_at              timestamptz,
  last_error               text
);

-- Por si alguien ya corrió el SQL del diseño (sin amount_cents). Solo
-- funciona con la tabla vacía, que es el caso: ningún código la escribía.
ALTER TABLE credit_note_claims
  ADD COLUMN IF NOT EXISTS amount_cents bigint NOT NULL CHECK (amount_cents > 0);

CREATE INDEX IF NOT EXISTS idx_credit_note_claims_consultation
  ON credit_note_claims (original_consultation_id);

-- El tope acumulado y el lock de C-10 filtran por factura de Siigo.
CREATE INDEX IF NOT EXISTS idx_credit_note_claims_invoice
  ON credit_note_claims (siigo_invoice_id);

-- Verificación: deben salir 11 columnas, amount_cents incluida.
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'credit_note_claims'
ORDER BY ordinal_position;
