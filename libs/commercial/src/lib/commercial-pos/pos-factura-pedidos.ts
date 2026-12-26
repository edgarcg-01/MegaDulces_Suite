import type { Knex } from 'knex';
import { normaFiscalDelCfdi, type CfdiParaNorma } from '@megadulces/contracts/finance/norma-fiscal-cfdi';
import { DIAS_HISTORIAL_PEDIDOS, estadoDelPedidoFactura, type PedidoFacturaSucursal } from '@megadulces/contracts/pos/protocolo-caja';
import { todayMx } from '@megadulces/platform-core';

/**
 * `[PDV.VAL]` R2 de la factura por QR — la bandeja de la sucursal: los pedidos que dejaron los clientes desde el QR de su
 * ticket, con sus datos para facturar en Kepler (D5 a), y el folio fiscal que dio quien facturó.
 *
 * ── El estado no se guarda: se deriva ───────────────────────────────────────────────────────────────────────────────
 * El pedido no se edita. Quien factura da el folio fiscal (UUID) del CFDI que timbró Kepler; la Suite lo busca en el
 * testigo del SAT (`fiscal.cfdis`, por su índice único) y lo lee con `normaFiscalDelCfdi` (cancelado o de otro RFC = no
 * cuadra). Así «facturado» lo dice el SAT, no un clic. El CFDI se identifica por su folio fiscal, nunca por el importe.
 */

/** Las columnas del CFDI que pide la norma fiscal (las mismas que `datosDelUltimoCfdi`). */
const COLUMNAS_NORMA = `c.uuid, c.rol, c.fecha, c.estatus_sat, c.metodo_pago, c.forma_pago, c.receptor_uso_cfdi, c.receptor_regimen,
       c.emisor_regimen, c.emisor_rfc, c.tipo_comprobante`;

const vigente = (r: CfdiParaNorma, hoy: string): boolean =>
  normaFiscalDelCfdi({ cfdi: r, uso: 'venta', fecha_operacion: hoy, hoy }).veredicto !== 'solo_informativa';

const n2 = (v: unknown): number => Math.round(Number(v ?? 0) * 100) / 100;
const iso = (v: unknown): string => new Date(v as string).toISOString();

/**
 * Los pedidos de las sucursales del alcance: lo pendiente, todo; lo resuelto, de los últimos {@link DIAS_HISTORIAL_PEDIDOS}
 * días. Un folio dado que no confirma (o no cuadra) se queda hasta que se resuelva. `ultimo_cfdi`: cuándo llegó a la Suite
 * el último CFDI emitido (la edad del testigo).
 */
export async function pedidosDeLaSucursal(
  trx: Knex | Knex.Transaction, tenantId: string, warehouse_codes: string[] | null, ahora = new Date(), hoy = todayMx(),
): Promise<{ pedidos: PedidoFacturaSucursal[]; ultimo_cfdi: string | null }> {
  if (warehouse_codes && warehouse_codes.length === 0) return { pedidos: [], ultimo_cfdi: null };
  const porSucursal = warehouse_codes ? 'AND p.warehouse_code = ANY(?::text[])' : '';
  const { rows } = await trx.raw(
    `/* pdv:factura-pedidos-bandeja */
     WITH ult AS (
       SELECT DISTINCT ON (f.pedido_id) f.pedido_id, f.uuid, f.created_by, f.created_at
         FROM commercial.pos_factura_pedido_cfdis f
        WHERE f.tenant_id = ?
        ORDER BY f.pedido_id, f.created_at DESC
     )
     SELECT p.id, p.warehouse_code, p.folio, p.practica, p.rfc, p.razon_social, p.regimen_fiscal, p.uso_cfdi, p.codigo_postal,
            p.correo, p.origen_datos, p.registrar, p.celular, p.created_at AS pedido_at, p.vence_at,
            -- ⚠️ ticket_fecha, no fecha: las columnas del CFDI (COLUMNAS_NORMA) traen su propia fecha, y sin CFDI la
            -- nula tapaba a la del ticket (la bandeja decía «Invalid Date», prueba de punta a punta del 2026-12-20).
            (e.occurred_at AT TIME ZONE 'America/Mexico_City')::date::text AS ticket_fecha,
            (e.payload->>'total_con_impuestos')::numeric AS total,
            -- S16: el ticket se devolvió en la caja.
            EXISTS (SELECT 1 FROM commercial.pos_events d
                     WHERE d.tenant_id = e.tenant_id AND d.device_id = e.device_id AND d.kind = 'ticket_devuelto'
                       AND d.payload->>'ticket_id' = e.payload->>'ticket_id') AS devuelto,
            u.uuid AS cfdi_uuid, u.created_by AS cfdi_por, u.created_at AS cfdi_at,
            upper(btrim(c.receptor_rfc)) AS t_rfc, c.total AS t_total, ${COLUMNAS_NORMA}
       FROM commercial.pos_factura_pedidos p
       JOIN commercial.pos_events e ON e.tenant_id = p.tenant_id AND e.event_id = p.ticket_event_id
       LEFT JOIN ult u ON u.pedido_id = p.id
       LEFT JOIN fiscal.cfdis c ON c.tenant_id = p.tenant_id AND c.uuid = u.uuid AND c.rol = 'emitidas'
      WHERE p.tenant_id = ? ${porSucursal}
        AND (p.created_at > now() - make_interval(days => ?)
             OR (u.uuid IS NOT NULL AND (c.uuid IS NULL OR upper(btrim(c.receptor_rfc)) <> p.rfc)))
      ORDER BY p.vence_at, p.created_at`,
    [tenantId, tenantId, ...(warehouse_codes ? [warehouse_codes] : []), DIAS_HISTORIAL_PEDIDOS],
  );

  const pedidos: PedidoFacturaSucursal[] = (rows as Array<Record<string, unknown> & CfdiParaNorma>).map((r) => {
    const cfdi = r['cfdi_uuid'] ? {
      uuid: String(r['cfdi_uuid']),
      capturado_por: String(r['cfdi_por']),
      capturado_at: iso(r['cfdi_at']),
      testigo: r.uuid ? { receptor_rfc: String(r['t_rfc'] ?? ''), total: n2(r['t_total']), vigente: vigente(r, hoy) } : null,
    } : null;
    const base = {
      id: String(r['id']), warehouse_code: String(r['warehouse_code']), folio: String(r['folio']), fecha: String(r['ticket_fecha']),
      total_con_impuestos: n2(r['total']), practica: r['practica'] === true, rfc: String(r['rfc']), razon_social: String(r['razon_social']),
      regimen_fiscal: String(r['regimen_fiscal']), uso_cfdi: String(r['uso_cfdi']), codigo_postal: String(r['codigo_postal']),
      correo: (r['correo'] as string | null) ?? null,
      origen_datos: r['origen_datos'] as PedidoFacturaSucursal['origen_datos'],
      registrar: r['registrar'] === true, celular: (r['celular'] as string | null) ?? null,
      pedido_at: iso(r['pedido_at']), vence_at: iso(r['vence_at']), cfdi, devuelto: r['devuelto'] === true,
    };
    return { ...base, estado: estadoDelPedidoFactura(base, ahora), candidatos: [], alta: null };
  });

  const porFacturar = pedidos.filter((p) => p.estado === 'por_facturar');
  if (porFacturar.length) await proponerCandidatos(trx, tenantId, porFacturar, hoy);
  if (pedidos.length) await altaDeCadaRfc(trx, tenantId, pedidos);

  const { rows: [u] } = await trx.raw(
    `/* pdv:factura-pedidos-testigo */ SELECT max(created_at) AS ultimo FROM fiscal.cfdis WHERE tenant_id = ? AND rol = 'emitidas'`, [tenantId]);
  return { pedidos, ultimo_cfdi: u?.ultimo ? iso(u.ultimo) : null };
}

/**
 * Los CFDI vigentes emitidos a cada RFC desde que llegó su pedido y que ningún pedido ha tomado: la bandeja los propone.
 * Se llenan en `candidatos` de cada pedido (a lo más 5, del más nuevo).
 */
async function proponerCandidatos(trx: Knex | Knex.Transaction, tenantId: string, pedidos: PedidoFacturaSucursal[], hoy: string): Promise<void> {
  const rfcs = [...new Set(pedidos.map((p) => p.rfc))];
  const desde = pedidos.reduce((m, p) => (p.pedido_at < m ? p.pedido_at : m), pedidos[0].pedido_at);
  const { rows } = await trx.raw(
    `/* pdv:factura-pedidos-candidatos */
     SELECT upper(btrim(c.receptor_rfc)) AS t_rfc, c.total AS t_total, c.created_at AS llego, ${COLUMNAS_NORMA}
       FROM fiscal.cfdis c
      WHERE c.tenant_id = ? AND c.rol = 'emitidas' AND c.tipo_comprobante = 'I'
        AND upper(btrim(c.receptor_rfc)) = ANY(?::text[]) AND c.fecha >= ?::timestamptz
        AND NOT EXISTS (SELECT 1 FROM commercial.pos_factura_pedido_cfdis f WHERE f.tenant_id = c.tenant_id AND f.uuid = c.uuid)
      ORDER BY c.fecha DESC
      LIMIT 200`,
    [tenantId, rfcs, desde],
  );
  for (const p of pedidos) {
    p.candidatos = (rows as Array<Record<string, unknown> & CfdiParaNorma>)
      .filter((r) => r['t_rfc'] === p.rfc && new Date(r.fecha as string).toISOString() >= p.pedido_at && vigente(r, hoy))
      .slice(0, 5)
      .map((r) => ({ uuid: String(r.uuid), total: n2(r['t_total']), fecha: iso(r.fecha) }));
  }
}

/**
 * R3: la solicitud de Alta de clientes más reciente de cada RFC que no está cancelada (de cualquier fecha). Se liga por el
 * RFC, la identidad fiscal; los RFC genéricos del SAT no se ligan (no son una persona). Llena `alta` de cada pedido.
 */
async function altaDeCadaRfc(trx: Knex | Knex.Transaction, tenantId: string, pedidos: PedidoFacturaSucursal[]): Promise<void> {
  const rfcs = [...new Set(pedidos.map((p) => p.rfc))].filter((r) => r !== 'XAXX010101000' && r !== 'XEXX010101000');
  if (!rfcs.length) return;
  const { rows } = await trx.raw(
    `/* pdv:factura-pedidos-alta */
     SELECT DISTINCT ON (upper(btrim(a.rfc))) upper(btrim(a.rfc)) AS rfc, a.folio_num, a.status,
            nullif(btrim(coalesce(a.kepler_code, a.erp_customer_code, '')), '') AS clave
       FROM commercial.customer_onboarding_requests a
      WHERE a.tenant_id = ? AND a.deleted_at IS NULL AND a.status <> 'cancelada' AND upper(btrim(a.rfc)) = ANY(?::text[])
      ORDER BY upper(btrim(a.rfc)), a.created_at DESC`,
    [tenantId, rfcs],
  );
  const porRfc = new Map((rows as Array<Record<string, unknown>>).map((r) => [String(r['rfc']), r]));
  for (const p of pedidos) {
    const a = porRfc.get(p.rfc);
    p.alta = a ? {
      folio: `ALC-${String(a['folio_num']).padStart(5, '0')}`,
      estado: a['status'] as NonNullable<PedidoFacturaSucursal['alta']>['estado'],
      kepler_clave: (a['clave'] as string | null) ?? null,
    } : null;
  }
}

/**
 * Asienta el folio fiscal que dio quien facturó. Un mismo CFDI no sirve para dos pedidos. Repetir el mismo folio en el
 * mismo pedido no duplica (doble clic, ley 6). El pedido tiene que ser de una sucursal del alcance.
 */
export async function darFolioFiscal(
  trx: Knex | Knex.Transaction, tenantId: string, pedidoId: string, uuid: string, usuario: string, warehouse_codes: string[] | null,
): Promise<'asentado' | 'ya_estaba' | 'sin_pedido' | 'de_otro_pedido'> {
  const porSucursal = warehouse_codes ? 'AND warehouse_code = ANY(?::text[])' : '';
  const { rows: [p] } = await trx.raw(
    `SELECT id FROM commercial.pos_factura_pedidos WHERE tenant_id = ? AND id = ?::uuid ${porSucursal}`,
    [tenantId, pedidoId, ...(warehouse_codes ? [warehouse_codes] : [])],
  );
  if (!p) return 'sin_pedido';
  const { rows } = await trx.raw(
    `/* pdv:factura-pedido-folio */
     INSERT INTO commercial.pos_factura_pedido_cfdis (tenant_id, pedido_id, uuid, created_by, updated_by)
     VALUES (?, ?::uuid, ?, ?, ?)
     ON CONFLICT (tenant_id, uuid) DO NOTHING
     RETURNING id`,
    [tenantId, pedidoId, uuid, usuario, usuario],
  );
  if (rows.length) return 'asentado';
  const { rows: [ya] } = await trx.raw(
    'SELECT pedido_id FROM commercial.pos_factura_pedido_cfdis WHERE tenant_id = ? AND uuid = ?', [tenantId, uuid]);
  return ya && String(ya.pedido_id) === pedidoId ? 'ya_estaba' : 'de_otro_pedido';
}

/** La sucursal de un pedido, para revisar el alcance antes de asentar; `null` si no existe en el tenant. */
export async function sucursalDelPedido(trx: Knex | Knex.Transaction, tenantId: string, pedidoId: string): Promise<string | null> {
  const { rows: [p] } = await trx.raw(
    'SELECT warehouse_code FROM commercial.pos_factura_pedidos WHERE tenant_id = ? AND id = ?::uuid', [tenantId, pedidoId]);
  return p ? String(p.warehouse_code) : null;
}
