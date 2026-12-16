import { TABLE_BY_SOURCE } from './recalcular-obligacion';

/**
 * `[PGP.261]` **Las lecturas de los contactos de cobranza de un día.** El proveedor de cada pago sale igual que en el
 * aviso (`[PGP.194]`): renglón → llave del documento de Kepler (`SQL_LLAVES_DE_RENGLONES`) → su acreedor
 * (`SQL_FACTURAS_DEL_AVISO`), las dos importadas, no copiadas. Aquí sólo va lo que el aviso no necesita.
 */

/**
 * Los renglones de los pagos del día que salen por transferencia: vivos (pendientes o pagados) y con ese método, o sin
 * método todavía (sin preparar: los de hoy suelen acabar en transferencia, y el contacto sirve igual). Un anticipo
 * todavía no tiene documento en Kepler: su proveedor es el de la obligación. Parámetros: `[tenant, fecha]`.
 */
export const SQL_RENGLONES_DEL_DIA = `
SELECT a.id::text AS pago_id, i.id::text AS item_id, nullif(btrim(s.code), '') AS codigo, s.name AS proveedor,
       coalesce(g.beneficiary, c.beneficiary) AS beneficiario
  FROM finance.payment_allocations a
  JOIN finance.payment_calendar_lots l ON l.id = a.lot_id
  JOIN finance.payment_allocation_items i ON i.tenant_id = a.tenant_id AND i.allocation_id = a.id
  LEFT JOIN ${TABLE_BY_SOURCE.supplier_payable} o ON i.obligation_source = 'supplier_payable' AND o.tenant_id = i.tenant_id AND o.id = i.obligation_id
  LEFT JOIN catalog.suppliers s ON s.tenant_id = o.tenant_id AND s.id = o.supplier_id
  LEFT JOIN ${TABLE_BY_SOURCE.budget_expense} g ON i.obligation_source = 'budget_expense' AND g.tenant_id = i.tenant_id AND g.id = i.obligation_id
  LEFT JOIN ${TABLE_BY_SOURCE.financial_commitment} c ON i.obligation_source = 'financial_commitment' AND c.tenant_id = i.tenant_id AND c.id = i.obligation_id
 WHERE a.tenant_id = ? AND l.lot_date = ?::date AND a.status IN ('pending', 'executed')
   AND coalesce(a.payment_method, 'transferencia') = 'transferencia'
 ORDER BY a.id, i.created_at, i.id`;

/** El nombre en el catálogo (la ficha viva primero). Parámetros: `[tenant, claves (text[])]`. */
export const SQL_NOMBRES_DE_PROVEEDORES = `
SELECT DISTINCT ON (s.code) s.code AS codigo, s.name AS nombre
  FROM catalog.suppliers s
 WHERE s.tenant_id = ? AND s.code = ANY(?::text[])
 ORDER BY s.code, (s.deleted_at IS NULL) DESC, s.updated_at DESC`;

/** El contacto de cobranza de cada proveedor. Parámetros: `[tenant, claves (text[])]`. */
export const SQL_CONTACTOS_DE_COBRANZA = `
SELECT proveedor_code AS codigo, contact_name AS nombre, email, whatsapp
  FROM finance.supplier_collection_contacts
 WHERE tenant_id = ? AND proveedor_code = ANY(?::text[]) AND role = 'cobranza'`;

/**
 * La ficha del acreedor en Kepler, una fila por sucursal: `c3` nombre, `c11` «Correo», `c7`–`c9` «Tel 1–3» (las mismas
 * columnas que lee la ficha del proveedor, `[PQ.3.32]`). Parámetros: `[claves (text[])]`.
 */
export const SQL_FICHA_EN_KEPLER = `
SELECT btrim(k.c2) AS codigo, nullif(btrim(k.c3), '') AS nombre, k.c11 AS correo, k.c7 AS tel1, k.c8 AS tel2, k.c9 AS tel3
  FROM kepler_ods.kdxd k
 WHERE btrim(k.c2) = ANY(?::text[])
 ORDER BY 1, k.sucursal`;

/**
 * Guarda el contacto COMPLETO ya fusionado. La llave es (proveedor, papel), la misma que escribe el aviso, y sólo
 * reescribe si algo cambió: si no, no mueve quién ni cuándo.
 * Parámetros: `[tenant, clave, nombre, correo, whatsapp, quién, quién]`.
 */
export const SQL_GUARDAR_CONTACTO = `
INSERT INTO finance.supplier_collection_contacts AS t (tenant_id, proveedor_code, role, contact_name, email, whatsapp, created_by, updated_by)
VALUES (?, ?, 'cobranza', ?, ?, ?, ?, ?)
ON CONFLICT (tenant_id, proveedor_code, role) WHERE role <> 'ejecutivo' DO UPDATE
   SET contact_name = EXCLUDED.contact_name, email = EXCLUDED.email, whatsapp = EXCLUDED.whatsapp,
       updated_by = EXCLUDED.updated_by, updated_at = now()
 WHERE (t.contact_name, t.email, t.whatsapp) IS DISTINCT FROM (EXCLUDED.contact_name, EXCLUDED.email, EXCLUDED.whatsapp)`;
