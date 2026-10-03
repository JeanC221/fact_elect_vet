-- T4 (historial escrito en el servidor) — VERIFICACIÓN, SOLO LECTURA.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet) ANTES
-- de ejecutar la microtarea 4.2 (docs/AUDIT_REPORT.md §6). No crea, altera ni
-- borra nada: se puede correr las veces que haga falta.
--
-- Por qué no hay DDL: el diseño de T4 no necesita columnas, índices ni
-- restricciones nuevas. Sí DEPENDE de que `invoices.invoice_id` tenga una
-- restricción única (PK o UNIQUE): el INSERT del servidor usa
-- `ON CONFLICT (invoice_id) DO NOTHING` para ser idempotente. El PUT actual ya
-- usa `ON CONFLICT (invoice_id)`, así que debería existir; la consulta 1 lo
-- confirma en vez de suponerlo. Si la 1 sale vacía, PARAR y avisar: 4.2 no se
-- ejecuta sin ella.

-- 1. Restricción única sobre invoices.invoice_id (debe salir ≥ 1 fila, tipo p o u).
SELECT con.conname, con.contype, pg_get_constraintdef(con.oid) AS definicion
FROM pg_constraint con
JOIN pg_class rel ON rel.oid = con.conrelid
WHERE rel.relname = 'invoices'
  AND con.contype IN ('p', 'u');

-- 2. Columnas de invoices (el código escribe 10 + created_at con default).
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'invoices'
ORDER BY ordinal_position;

-- 3. Huérfanos que la reparación de 4.7 tendría que reconstruir HOY
--    (documento confirmado por el claim, sin fila de historial).
-- 3a. Facturas: claim `emitted` sin fila.
SELECT c.consultation_id, c.invoice_id, c.resolved_at
FROM invoice_claims c
WHERE c.status = 'emitted'
  AND c.invoice_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.invoice_id = c.invoice_id);

-- 3b. Anulaciones totales: claim `annulled` (invoice_id = id de la NC) sin fila.
SELECT c.consultation_id, c.invoice_id AS nota_credito_id, c.resolved_at
FROM invoice_claims c
WHERE c.status = 'annulled'
  AND c.invoice_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.invoice_id = c.invoice_id);

-- 3c. NC parciales: claim `resolved` sin fila.
SELECT n.provet_credit_note_id, n.original_consultation_id, n.siigo_credit_note_id, n.resolved_at
FROM credit_note_claims n
WHERE n.status = 'resolved'
  AND n.siigo_credit_note_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.invoice_id = n.siigo_credit_note_id);

-- 4. Filas de invoices sin claim que las respalde (las 2 conocidas: limpieza
--    del día del corte, NO de T4). Solo para tenerlas identificadas.
--    Falso positivo esperado: una factura ANULADA también sale aquí, porque
--    markClaimAnnulled reescribe invoice_claims.invoice_id con el id de la NC
--    (invoiceClaims.ts). Esas filas tienen status = 'Annulled'.
SELECT i.invoice_id, i.consultation_id, i.status, i.emitted_at
FROM invoices i
WHERE NOT EXISTS (SELECT 1 FROM invoice_claims c WHERE c.invoice_id = i.invoice_id)
  AND NOT EXISTS (SELECT 1 FROM credit_note_claims n WHERE n.siigo_credit_note_id = i.invoice_id);
