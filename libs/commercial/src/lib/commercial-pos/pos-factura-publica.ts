import { createHash } from 'node:crypto';
import type { Knex } from 'knex';
import { normaFiscalDelCfdi, type CfdiParaNorma } from '@megadulces/contracts/finance/norma-fiscal-cfdi';
import { todayMx } from '@megadulces/platform-core';

/**
 * `[PDV.VAL]` R1b de la factura por QR (anexo `FASE_PDV_ANEXO_FACTURA_POR_QR_2026-12-18.md` §4b, firmado por Edgar el
 * 2026-12-18) — Lo que la página pública sabe de un ticket por el código de su QR.
 *
 * El código (22 caracteres de base64url, 128 bits al azar) lo genera la caja y nunca llega al servidor en claro: el
 * libro guarda su huella SHA-256 en `ticket_cerrado.payload.factura_token_sha256`. Aquí se calcula la huella del código
 * que trae la liga y se busca el ticket por ella.
 *
 * Reglas de la superficie pública que viven aquí:
 *  · S1: la forma se revisa antes de buscar; nada se busca por folio ni por un id consecutivo.
 *  · S2: «no existe», «aún no llega» y «forma inválida» dan la MISMA respuesta. La huella se calcula siempre, también
 *        para una forma inválida, para que el tiempo no los distinga por ese lado.
 *  · S4: sólo sale lo que trae el papel: sucursal, fecha y total. Nunca los artículos, la cajera ni el cliente.
 */

/** La forma de un código: 22 caracteres de base64url. */
export const esCodigoFactura = (t: unknown): t is string => typeof t === 'string' && /^[A-Za-z0-9_-]{22}$/.test(t);

/** SHA-256 en hexadecimal: la misma huella que calcula la caja (`caja-libro/token-factura.ts`). */
export const huellaDeCodigo = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');

/** S2: un solo mensaje para «no existe», «aún no llega» y «no es un código». */
export const MENSAJE_SIN_TICKET =
  'No encontramos ese ticket. Si lo acabas de pagar, intenta en unos minutos; si no, pide tu factura en la sucursal.';

export interface TicketDelCodigo {
  /** El evento `ticket_cerrado` del libro: la llave del pedido (uno por ticket). Nunca sale a la página. */
  event_id: string;
  device_id: string;
  folio: string;
  /** El cliente que la cajera puso en el ticket (`[PDV.CLI]`), si lo puso. Nunca sale a la página (S4). */
  cliente_rfc: string | null;
  warehouse_code: string;
  /** La fecha del ticket en México (`YYYY-MM-DD`). */
  fecha: string;
  total_con_impuestos: number;
  practica: boolean;
  /** S16: hay un `ticket_devuelto` de este ticket en el libro. */
  devuelto?: boolean;
}

/** El ticket cerrado cuya huella es ésta, o `null`. Con el tenant de la transacción (RLS) y el explícito. */
export async function ticketPorHuella(trx: Knex | Knex.Transaction, tenantId: string, huella: string): Promise<TicketDelCodigo | null> {
  const { rows } = await trx.raw(
    `/* pdv:factura-publica */
     SELECT e.event_id::text AS event_id, e.device_id::text AS device_id, e.payload->>'folio' AS folio,
            nullif(btrim(upper(e.payload->'cliente'->>'rfc')), '') AS cliente_rfc,
            e.warehouse_code,
            to_char((e.occurred_at AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS fecha,
            e.payload->>'total_con_impuestos' AS total,
            coalesce((e.payload->>'practica')::boolean, false) AS practica,
            -- S16: la cajera lo devolvió (F2 → F10): ya no hay venta que facturar.
            EXISTS (SELECT 1 FROM commercial.pos_events d
                     WHERE d.tenant_id = e.tenant_id AND d.device_id = e.device_id AND d.kind = 'ticket_devuelto'
                       AND d.payload->>'ticket_id' = e.payload->>'ticket_id') AS devuelto
       FROM commercial.pos_events e
      WHERE e.tenant_id = ? AND e.kind = 'ticket_cerrado' AND e.payload->>'factura_token_sha256' = ?
      LIMIT 2`,
    [tenantId, huella],
  );
  // Dos tickets con la misma huella no deberían existir (128 bits al azar): si pasara, no se adivina cuál es.
  if (rows.length !== 1) return null;
  const r = rows[0] as Record<string, unknown>;
  const total = Number(r['total']);
  if (!Number.isFinite(total)) return null;
  return {
    event_id: String(r['event_id']), device_id: String(r['device_id']), folio: String(r['folio'] ?? ''),
    cliente_rfc: (r['cliente_rfc'] as string | null) ?? null,
    warehouse_code: String(r['warehouse_code']), fecha: String(r['fecha']), total_con_impuestos: Math.round(total * 100) / 100, practica: r['practica'] === true,
    devuelto: r['devuelto'] === true,
  };
}

// ── R1c · el pedido ──────────────────────────────────────────────────────────────────────────────────────────────

/** Los datos del receptor con los que se factura (CFDI 4.0). */
export interface DatosFiscales { rfc: string; razon_social: string; regimen_fiscal: string; uso_cfdi: string; codigo_postal: string }

/** S3: a lo más tantos RFC distintos por código. */
export const RFC_POR_CODIGO = 3;

/**
 * D4 b: el pedido se acepta el día del ticket y el siguiente, hasta las 23:59 de México. México no cambia de horario
 * desde 2022 (UTC−6).
 */
export function venceDe(fechaTicket: string): Date {
  const d = new Date(fechaTicket + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return new Date(d.toISOString().slice(0, 10) + 'T23:59:59.999-06:00');
}

/** ¿Ya hay un pedido de este ticket? (S5). */
export async function hayPedido(trx: Knex | Knex.Transaction, tenantId: string, eventId: string): Promise<boolean> {
  const { rows } = await trx.raw(
    `/* pdv:factura-pedido-existe */ SELECT 1 FROM commercial.pos_factura_pedidos WHERE tenant_id = ? AND ticket_event_id = ? LIMIT 1`,
    [tenantId, eventId],
  );
  return rows.length > 0;
}

/**
 * Los datos del último CFDI de ingreso emitido a ese RFC que la norma fiscal deja usar (`fiscal.cfdis`, validado por el
 * SAT). Medido en R0 (2026-12-18): es mejor fuente que la ficha de Kepler, que en 25 RFC trae otro CP según la sucursal.
 * El SQL sólo trae candidatos; si el CFDI sirve lo decide `normaFiscalDelCfdi` (anexo NF §3.3), no una comparación a
 * mano: uno cancelado queda «sólo informativo» y se pasa al siguiente.
 */
export async function datosDelUltimoCfdi(trx: Knex | Knex.Transaction, tenantId: string, rfc: string, hoy = todayMx()): Promise<DatosFiscales | null> {
  const { rows } = await trx.raw(
    `/* pdv:factura-ultimo-cfdi */
     SELECT c.uuid, c.rol, c.fecha, c.estatus_sat, c.metodo_pago, c.forma_pago, c.receptor_uso_cfdi, c.receptor_regimen,
            c.emisor_regimen, c.emisor_rfc, c.tipo_comprobante,
            upper(btrim(c.receptor_rfc)) AS rfc, btrim(c.receptor_nombre) AS razon_social, btrim(c.receptor_domicilio) AS codigo_postal
       FROM fiscal.cfdis c
      WHERE c.tenant_id = ? AND c.rol = 'emitidas' AND c.tipo_comprobante = 'I' AND upper(btrim(c.receptor_rfc)) = ?
      ORDER BY c.fecha DESC
      LIMIT 10`,
    [tenantId, rfc],
  );
  for (const r of rows as Array<CfdiParaNorma & { rfc: string; razon_social: string | null; codigo_postal: string | null }>) {
    if (normaFiscalDelCfdi({ cfdi: r, uso: 'venta', fecha_operacion: hoy, hoy }).veredicto === 'solo_informativa') continue;
    const regimen = String(r.receptor_regimen ?? '').trim();
    const uso = String(r.receptor_uso_cfdi ?? '').trim();
    if (!r.razon_social || !/^\d{5}$/.test(r.codigo_postal ?? '') || !regimen || !uso) return null;
    return { rfc: r.rfc, razon_social: r.razon_social, regimen_fiscal: regimen, uso_cfdi: uso, codigo_postal: String(r.codigo_postal) };
  }
  return null;
}

/**
 * S3: anota que este código probó este RFC (en huella) y dice cuántos RFC distintos lleva. Un RFC ya probado no suma.
 */
export async function rfcProbados(trx: Knex | Knex.Transaction, tenantId: string, tokenSha: string, rfc: string): Promise<number> {
  const rfcSha = createHash('sha256').update(rfc, 'utf8').digest('hex');
  const { rows: [ya] } = await trx.raw(
    `/* pdv:factura-rfc-probados */ SELECT count(*)::int AS n, bool_or(rfc_sha256 = ?) AS este
       FROM commercial.pos_factura_consultas_rfc WHERE tenant_id = ? AND token_sha256 = ?`,
    [rfcSha, tenantId, tokenSha],
  );
  if (ya?.este) return Number(ya.n);
  if (Number(ya?.n ?? 0) >= RFC_POR_CODIGO) return Number(ya.n) + 1;
  await trx.raw(
    `INSERT INTO commercial.pos_factura_consultas_rfc (tenant_id, token_sha256, rfc_sha256) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
    [tenantId, tokenSha, rfcSha],
  );
  return Number(ya?.n ?? 0) + 1;
}

export interface NuevoPedido extends DatosFiscales {
  tokenSha: string; ticket: TicketDelCodigo; correo: string | null;
  /** R1d: pidió guardar sus datos para sus próximas compras, con su celular (10 dígitos). */
  registrar?: boolean; celular?: string | null;
  origen: 'cliente_del_ticket' | 'ultimo_cfdi' | 'capturado'; vence: Date;
}

/** Inserta el pedido. `false` si ese ticket ya tenía uno (otra petición ganó la carrera): no se duplica (S5, ley 6). */
export async function insertarPedido(trx: Knex | Knex.Transaction, tenantId: string, p: NuevoPedido): Promise<boolean> {
  const { rows } = await trx.raw(
    `/* pdv:factura-pedido-alta */
     INSERT INTO commercial.pos_factura_pedidos (tenant_id, ticket_event_id, token_sha256, warehouse_code, device_id, folio, practica,
       rfc, razon_social, regimen_fiscal, uso_cfdi, codigo_postal, correo, origen_datos, vence_at, registrar, celular, created_by, updated_by)
     VALUES (?, ?::uuid, ?, ?, ?::uuid, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'publico', 'publico')
     ON CONFLICT (tenant_id, ticket_event_id) DO NOTHING
     RETURNING id`,
    [tenantId, p.ticket.event_id, p.tokenSha, p.ticket.warehouse_code, p.ticket.device_id, p.ticket.folio, p.ticket.practica,
      p.rfc, p.razon_social, p.regimen_fiscal, p.uso_cfdi, p.codigo_postal, p.correo, p.origen, p.vence.toISOString(), p.registrar ?? false, p.celular ?? null],
  );
  return rows.length === 1;
}
