-- =============================================================================
-- Fase C — limpieza de datos de prueba del DÍA DEL CORTE (docs/CORTE_PRODUCCION.md, paso C-08)
-- =============================================================================
-- Regla: se ejecuta SOLO el día del corte, DESPUÉS del respaldo manual (C-06) y ANTES de la
-- primera emisión de producción. Hasta ese momento todo lo que hay en `invoices`,
-- `invoice_claims` y `credit_note_claims` salió del sandbox (medido: 6 filas Draft sin CUFE,
-- 4 claims, 0 claims de NC; AUDIT_REPORT §T3/§T4).
--
-- Por qué se borra TODO y no una selección:
--   * Los ids de Siigo de esas filas son del sandbox: en producción las descargas y la
--     consulta DIAN darían 404 (AUDIT_REPORT 11.x).
--   * Los `consultation_id` son del tenant Provet de sandbox (9174). El de producción (5904) es
--     otro tenant: un id que coincida dejaría BLOQUEADA una consulta real (`invoice_claims`
--     es la llave anti doble emisión) o la marcaría como facturada en el historial.
--   * Una fila de `invoices` sin claim es justo el caso B9 (posible segunda factura DIAN).
--
-- Qué NO se toca:
--   * `audit_events`: solo inserción (trigger). Queda como rastro de las pruebas.
--   * `staff_users`, `login_rate_limits`: no son datos de prueba.
--   * `catalog_mapping`, `credentials_config`: se RECONFIGURAN (C-10, C-11), no se borran.
--
-- Cómo usarlo (Supabase → SQL Editor, rol con permisos de escritura):
--   1. Ejecutar la PARTE 1 (solo lectura) y pegar el resultado en el registro del corte.
--   2. Jean revisa fila por fila y confirma por escrito que todo es de prueba.
--   3. Copiar los conteos de la PARTE 1 en las constantes de la PARTE 2 y ejecutarla: termina
--      en ROLLBACK. Si los conteos cuadran, cambiar ROLLBACK por COMMIT y ejecutarla de nuevo.
-- =============================================================================


-- ---------------------------------------------------------------------------
-- PARTE 1 — SOLO LECTURA
-- ---------------------------------------------------------------------------

-- 1a. Modo actual y su historial (debe decir sandbox; el cambio a producción es C-11).
SELECT mode, updated_at FROM credentials_config WHERE id = 1;
SELECT occurred_at, outcome, detail FROM audit_events
WHERE event = 'config.emission_mode' ORDER BY occurred_at;

-- 1b. Conteos que la PARTE 2 va a afirmar.
SELECT
  (SELECT count(*) FROM invoices)                AS invoices,
  (SELECT count(*) FROM invoice_claims)          AS invoice_claims,
  (SELECT count(*) FROM credit_note_claims)      AS credit_note_claims,
  (SELECT count(*) FROM consultation_edit_locks) AS edit_locks;

-- 1c. Ninguna fila debe tener CUFE ni estado Accepted: si alguna lo tiene, PARAR.
--     Una factura con CUFE es un documento DIAN real y no se borra de aquí.
SELECT invoice_id, invoice_number, consultation_id, status, document_kind, cufe, stamp_requested, emitted_at
FROM invoices
WHERE coalesce(cufe, '') <> '' OR status = 'Accepted' OR stamp_requested IS TRUE;

-- 1d. Detalle completo para el registro.
SELECT invoice_id, invoice_number, consultation_id, status, document_kind,
       coalesce(cufe, '') = '' AS sin_cufe, stamp_requested, emitted_at
FROM invoices ORDER BY emitted_at;

SELECT c.consultation_id, c.status, c.invoice_id, c.claimed_at, c.resolved_at,
       i.status AS estado_fila
FROM invoice_claims c LEFT JOIN invoices i ON i.invoice_id = c.invoice_id
ORDER BY c.claimed_at;

SELECT provet_credit_note_id, original_consultation_id, siigo_invoice_id, status, amount_cents, claimed_at
FROM credit_note_claims ORDER BY claimed_at;


-- ---------------------------------------------------------------------------
-- PARTE 2 — BORRADO (transacción; termina en ROLLBACK hasta que Jean diga COMMIT)
-- ---------------------------------------------------------------------------
BEGIN;

DO $$
DECLARE
  -- Copiar aquí los conteos de 1b. Si no coinciden, la transacción aborta sin borrar nada.
  esperado_invoices           CONSTANT int := 6;
  esperado_invoice_claims     CONSTANT int := 4;
  esperado_credit_note_claims CONSTANT int := 0;
  n int;
BEGIN
  IF EXISTS (SELECT 1 FROM invoices
             WHERE coalesce(cufe, '') <> '' OR status = 'Accepted' OR stamp_requested IS TRUE) THEN
    RAISE EXCEPTION 'Hay filas con CUFE / Accepted / stamp_requested: no son de prueba. Abortado.';
  END IF;

  DELETE FROM credit_note_claims;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> esperado_credit_note_claims THEN
    RAISE EXCEPTION 'credit_note_claims: % filas, se esperaban %', n, esperado_credit_note_claims;
  END IF;

  DELETE FROM invoice_claims;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> esperado_invoice_claims THEN
    RAISE EXCEPTION 'invoice_claims: % filas, se esperaban %', n, esperado_invoice_claims;
  END IF;

  DELETE FROM invoices;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> esperado_invoices THEN
    RAISE EXCEPTION 'invoices: % filas, se esperaban %', n, esperado_invoices;
  END IF;

  -- Bloqueos de edición: transitorios, y sus ids son del tenant de sandbox.
  DELETE FROM consultation_edit_locks;

  RAISE NOTICE 'Conteos correctos. Cambie ROLLBACK por COMMIT para aplicar.';
END $$;

-- Verificación dentro de la transacción: los tres deben dar 0.
SELECT (SELECT count(*) FROM invoices) AS invoices,
       (SELECT count(*) FROM invoice_claims) AS invoice_claims,
       (SELECT count(*) FROM credit_note_claims) AS credit_note_claims;

ROLLBACK;  -- ← cambiar a COMMIT solo con el «sí» de Jean en el registro del corte
