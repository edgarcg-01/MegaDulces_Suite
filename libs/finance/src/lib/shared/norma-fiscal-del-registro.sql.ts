import type { Knex } from 'knex';
import {
  frenoDelRegistro, type CfdiParaNorma, type MotivoNorma, type UsoDelRegistro,
} from '@megadulces/contracts/finance/norma-fiscal-cfdi';

import { leerAutorizacionesNorma } from './norma-fiscal-autorizaciones.sql';

/**
 * `[PGP.226]` Lo que la regla (`normaFiscalDelCfdi`) lee de cada CFDI, por UUID. Cualquier rol y cualquier estatus: la
 * cancelada y la emitida se DICEN (la regla las vuelve informativas), no desaparecen.
 *
 * ⚠️ `fiscal.cfdis` guarda las recibidas en MAYÚSCULAS y la descarga masiva y la Suite en minúsculas: se busca por
 * igualdad con las dos variantes y el tenant, que usa el índice único `(tenant_id, uuid)` (con `lower(uuid)`
 * recorría las 455 mil facturas, `[PGP.123]`).
 *
 * Parámetros: `[tenant, uuids en las dos variantes]`.
 */
export const SQL_CFDI_PARA_NORMA = `
SELECT c.uuid::text AS uuid, c.rol, c.fecha, c.estatus_sat, c.metodo_pago, c.forma_pago, c.receptor_uso_cfdi,
       c.receptor_regimen, c.emisor_regimen, upper(btrim(c.emisor_rfc)) AS emisor_rfc, c.tipo_comprobante
  FROM fiscal.cfdis c
 WHERE c.tenant_id = ? AND c.uuid = ANY(?::text[])`;

/**
 * `[PGP.226]` **El freno de la norma fiscal al REGISTRAR con estas facturas** (anexo NF §4): por UUID en minúsculas,
 * `null` si se puede usar y el motivo si no. La regla vive en `libs/contracts` (`frenoDelRegistro`); aquí sólo se leen
 * la factura y lo que ya decidió Administración o Contabilidad (`[PGP.224]`, el único lector de esas decisiones).
 *
 * ⛔ Un UUID que no está en `fiscal.cfdis` **no aparece** en el mapa: quien llama decide qué significa (la solicitud lo
 * rechaza; la comprobación lo declara `sin_medir`). Nunca se trata como «se puede».
 */
export async function leerFrenosDelRegistro(
  trx: Knex | Knex.Transaction, tenantId: string, uuids: readonly (string | null | undefined)[], uso: UsoDelRegistro, hoy: string,
): Promise<Map<string, MotivoNorma | null>> {
  const out = new Map<string, MotivoNorma | null>();
  const llaves = [...new Set(uuids.map((u) => String(u ?? '').trim().toLowerCase()).filter(Boolean))];
  if (!llaves.length) return out;
  const variantes = [...new Set(llaves.flatMap((u) => [u, u.toUpperCase()]))];
  const cfdis = (await trx.raw(SQL_CFDI_PARA_NORMA, [tenantId, variantes])).rows as CfdiParaNorma[];
  const decisiones = await leerAutorizacionesNorma(trx, tenantId, cfdis.map((c) => c.uuid));
  for (const c of cfdis) {
    const u = String(c.uuid).trim().toLowerCase();
    out.set(u, frenoDelRegistro(c, uso, hoy, decisiones.get(u)));
  }
  return out;
}
