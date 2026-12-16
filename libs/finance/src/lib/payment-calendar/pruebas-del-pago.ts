import type { Knex } from 'knex';
import type { PruebasDelPago } from '@megadulces/contracts/finance/validacion-pago';
import { SQL_FACTURAS_DEL_AVISO } from './aviso-de-pago.sql';
import { SQL_LLAVES_DE_RENGLONES } from './cfdi-factura.sql';
import { SQL_NOMBRES_DE_PROVEEDORES } from './contactos-de-cobranza.sql';
import { TABLE_BY_SOURCE } from './recalcular-obligacion';

/**
 * `[PGP.261]` **Con qué se reconoce un pago que nadie preparó** (DA5): a qué cuentas se le paga a ese proveedor y qué
 * facturas paga. Sin tablas nuevas (regla 1): la factura sale por la misma llave que el aviso (`[PGP.194]`) y los contactos
 * de cobranza, y las cuentas, de donde ya viven. La regla está en el contrato (`segundaPrueba`); aquí sólo se lee.
 */

/**
 * Los renglones de esos pagos. Un anticipo todavía no tiene factura: lo dice la cuenta que Compras le pidió
 * (`payee_clabe` o `payee_account_number`, `[PGP.155]`). Parámetros: `[tenant, pagos (uuid[])]`.
 */
export const SQL_RENGLONES_DE_LOS_PAGOS = `
SELECT a.id::text AS pago_id, i.id::text AS item_id, nullif(btrim(s.code), '') AS codigo, s.name AS proveedor,
       coalesce(g.beneficiary, c.beneficiary) AS beneficiario, nullif(btrim(o.invoice_folio), '') AS folio_capturado,
       ARRAY[o.payee_clabe, o.payee_account_number, a.destination_account_text, sa.clabe, sa.account_number] AS cuentas
  FROM finance.payment_allocations a
  JOIN finance.payment_allocation_items i ON i.tenant_id = a.tenant_id AND i.allocation_id = a.id
  LEFT JOIN commercial.supplier_payment_accounts sa ON sa.tenant_id = a.tenant_id AND sa.id = a.supplier_payment_account_id
  LEFT JOIN ${TABLE_BY_SOURCE.supplier_payable} o ON i.obligation_source = 'supplier_payable' AND o.tenant_id = i.tenant_id AND o.id = i.obligation_id
  LEFT JOIN catalog.suppliers s ON s.tenant_id = o.tenant_id AND s.id = o.supplier_id
  LEFT JOIN ${TABLE_BY_SOURCE.budget_expense} g ON i.obligation_source = 'budget_expense' AND g.tenant_id = i.tenant_id AND g.id = i.obligation_id
  LEFT JOIN ${TABLE_BY_SOURCE.financial_commitment} c ON i.obligation_source = 'financial_commitment' AND c.tenant_id = i.tenant_id AND c.id = i.obligation_id
 WHERE a.tenant_id = ? AND a.id = ANY(?::uuid[])
 ORDER BY a.id, i.created_at, i.id`;

/**
 * Las cuentas de esos proveedores: las activas de su catálogo y las de sus comprobantes anteriores. ⛔ Sólo de
 * comprobantes VALIDADOS y ya ligados a su documento de Kepler: uno con diferencias puede ser de otro proveedor, y aquí
 * probaría un pago. Parámetros: `[tenant, claves (text[]), tenant, claves (text[])]`.
 */
export const SQL_CUENTAS_DE_LOS_PROVEEDORES = `
SELECT btrim(s.code) AS codigo, x.cuenta
  FROM commercial.supplier_payment_accounts sa
  JOIN catalog.suppliers s ON s.tenant_id = sa.tenant_id AND s.id = sa.supplier_id
 CROSS JOIN LATERAL (VALUES (sa.clabe), (sa.account_number)) x(cuenta)
 WHERE sa.tenant_id = ? AND sa.status = 'activa' AND btrim(s.code) = ANY(?::text[]) AND nullif(btrim(x.cuenta), '') IS NOT NULL
UNION
SELECT btrim(m.c10) AS codigo, p.ocr_cuenta_dest AS cuenta
  FROM finance.supplier_payment_proofs p
  JOIN kepler_ods.kdm1 m ON m.sucursal = p.sucursal AND m.c2 = 'X' AND m.c3 = 'D' AND m.c6 = p.folio AND btrim(m.c63) = p.doc_prefix || '-'
 WHERE p.tenant_id = ? AND btrim(m.c10) = ANY(?::text[]) AND p.status = 'validado' AND nullif(btrim(p.ocr_cuenta_dest), '') IS NOT NULL`;

/** Quién cobra ese pago, qué facturas paga y con qué se reconoce. */
export interface LecturaDelPago {
  titulo: string | null;
  /** El folio del proveedor; si Kepler no lo tiene, el de Kepler. */
  facturas: string[];
  pruebas: PruebasDelPago;
}

type Renglon = {
  pago_id: string; item_id: string; codigo: string | null; proveedor: string | null; beneficiario: string | null;
  folio_capturado: string | null; cuentas: (string | null)[];
};
type Factura = { oid: string; acreedor: string; folio: string | null; referencia: string | null };
const unicos = (xs: readonly (string | null | undefined)[]): string[] => [...new Set(xs.map((x) => String(x ?? '').trim()).filter(Boolean))];

export async function leerPruebasDePagos(trx: Knex | Knex.Transaction, tenantId: string, pagoIds: readonly string[]): Promise<Map<string, LecturaDelPago>> {
  const out = new Map<string, LecturaDelPago>();
  if (!pagoIds.length) return out;
  const renglones = (await trx.raw(SQL_RENGLONES_DE_LOS_PAGOS, [tenantId, [...pagoIds]])).rows as Renglon[];
  if (!renglones.length) return out;
  const llaves = (await trx.raw(SQL_LLAVES_DE_RENGLONES, [tenantId, renglones.map((r) => r.item_id)])).rows as { item_id: string; oid: string | null }[];
  const oids = unicos(llaves.map((l) => l.oid));
  const docs = oids.length ? (await trx.raw(SQL_FACTURAS_DEL_AVISO, [oids])).rows as Factura[] : [];
  const docDe = new Map(docs.map((d) => [d.oid, d]));
  const facturaDe = new Map(llaves.map((l) => [l.item_id, l.oid ? docDe.get(l.oid) : undefined]));
  const claveDe = (r: Renglon): string | null => facturaDe.get(r.item_id)?.acreedor ?? r.codigo;

  const claves = unicos(renglones.map(claveDe));
  const nombres = new Map(claves.length
    ? ((await trx.raw(SQL_NOMBRES_DE_PROVEEDORES, [tenantId, claves])).rows as { codigo: string; nombre: string }[]).map((n) => [n.codigo.trim(), n.nombre] as const)
    : []);
  const cuentas = claves.length
    ? (await trx.raw(SQL_CUENTAS_DE_LOS_PROVEEDORES, [tenantId, claves, tenantId, claves])).rows as { codigo: string; cuenta: string }[]
    : [];

  for (const id of new Set(renglones.map((r) => r.pago_id))) {
    const suyos = renglones.filter((r) => r.pago_id === id);
    const susClaves = new Set(suyos.map(claveDe));
    const susFacturas = suyos.map((r) => ({ captura: r.folio_capturado, doc: facturaDe.get(r.item_id) }));
    out.set(id, {
      titulo: unicos(suyos.map((r) => nombres.get(claveDe(r) ?? '') ?? r.proveedor ?? r.beneficiario)).join(' · ') || null,
      facturas: unicos(susFacturas.map((f) => f.doc?.referencia ?? f.captura ?? f.doc?.folio)),
      pruebas: {
        cuentas: unicos([...suyos.flatMap((r) => r.cuentas), ...cuentas.filter((c) => susClaves.has(c.codigo)).map((c) => c.cuenta)]),
        folios: unicos(susFacturas.flatMap((f) => [f.doc?.folio, f.doc?.referencia, f.captura])),
      },
    });
  }
  return out;
}
