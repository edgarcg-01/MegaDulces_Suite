import type { Knex } from 'knex';
import type { PresaleKeplerCustomerRecord } from '@megadulces/contracts';

/**
 * `[MCP.89]` El mismo cliente dado de alta dos veces en el Kepler de una sucursal (medido en prod el 2026-12-28, en la
 * ruta de la 01). El pedido trae una y a veces se cobró a mano con la otra: la Suite no veía ese ticket, no lo
 * dejaba ligar y podía cobrar dos veces.
 *
 * ⚠️ El mismo nombre NO prueba que sea la misma tienda. Por eso aquí nada se junta solo: se ofrecen los registros con lo que los
 * distingue y la cajera decide (David, 2026-12-28).
 */
export interface OtroRegistro { clave: string; nombre: string; telefono: string | null; activo: boolean; telefono_pedido?: string | null }

const NOMBRE = (col: string) =>
  `regexp_replace(translate(upper(${col}), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNAEIOUUN'), '[^A-Z0-9]', '', 'g')`;
/** Con menos letras, el nombre no distingue a nadie. */
const MIN_NOMBRE = 6;

export const SQL_OTROS_REGISTROS = `
  SELECT DISTINCT ON (ltrim(btrim(x.erp_customer_code), '0'))
         btrim(x.erp_customer_code) AS clave, btrim(x.name) AS nombre,
         nullif(btrim(coalesce(x.phone, x.whatsapp, '')), '') AS telefono, x.active AS activo,
         nullif(btrim(coalesce(yo.phone, yo.whatsapp, '')), '') AS telefono_pedido
    FROM commercial.customers yo
    JOIN commercial.customers x ON x.tenant_id = yo.tenant_id AND x.id <> yo.id
   WHERE yo.tenant_id = ? AND yo.id = ?
     AND x.deleted_at IS NULL AND btrim(x.erp_source_branch) = ?
     AND ltrim(btrim(coalesce(x.erp_customer_code, '')), '0') NOT IN ('', 'CONTADO', ltrim(?, '0'))
     AND length(${NOMBRE('yo.name')}) >= ${MIN_NOMBRE} AND ${NOMBRE('x.name')} = ${NOMBRE('yo.name')}
   ORDER BY ltrim(btrim(x.erp_customer_code), '0'), x.active DESC`;

/** Los OTROS registros del cliente en esa sucursal (mismo nombre, otra clave). */
export async function otrosRegistros(
  trx: Knex.Transaction, tenantId: string, customerId: string, sucursal: string, clave: string,
): Promise<OtroRegistro[]> {
  if (!customerId || !sucursal) return [];
  const { rows } = await trx.raw(SQL_OTROS_REGISTROS, [tenantId, customerId, sucursal, clave]);
  return (rows ?? []) as OtroRegistro[];
}

export interface DetalleRegistro { direccion: string | null; ultima: string | null; rfc?: string | null }

/**
 * Lo que distingue a un registro de otro: su domicilio y su última compra (60 días). Es ayuda: si no se puede leer no frena, y la
 * pantalla lo muestra sin esos datos. Va en un savepoint para no romper la transacción.
 */
export async function detalleDeRegistros(
  trx: Knex.Transaction, tenantId: string, sucursal: string, claves: readonly string[], alFallar: (m: string) => void,
): Promise<Map<string, DetalleRegistro>> {
  try {
    const rows = await trx.transaction(async (sp) => {
      // La cajera está esperando: si tarda más de 3 s, se sigue sin estos datos. Al fallar, el savepoint regresa el valor de antes.
      const antes = (await sp.raw(`SELECT current_setting('statement_timeout') AS v`)).rows[0].v as string;
      await sp.raw(`SELECT set_config('statement_timeout', '3000', true)`);
      const leido = await sp.raw(
      `SELECT k.clave, m.direccion, u.ultima, f.rfc
         FROM unnest(?::text[]) AS k(clave)
         LEFT JOIN LATERAL (
           SELECT nullif(concat_ws(', ', nullif(btrim(v.direccion), ''), nullif(btrim(v.ciudad), '')), '') AS direccion
             FROM analytics.v_customer_master v
            WHERE v.fuente_sucursal = ? AND ltrim(btrim(v.cliente_code), '0') = ltrim(k.clave, '0') LIMIT 1) m ON true
         LEFT JOIN LATERAL (
           SELECT upper(regexp_replace(coalesce(d.c10, ''), '[^A-Za-z0-9&Ññ]', '', 'g')) AS rfc FROM kepler_ods.kdud d
            WHERE d.sucursal = ? AND ltrim(btrim(d.c2), '0') = ltrim(k.clave, '0') LIMIT 1) f ON true
         LEFT JOIN LATERAL (
           SELECT to_char(max(t.fecha), 'YYYY-MM-DD') AS ultima FROM analytics.erp_sale_tickets t
            WHERE t.tenant_id = ? AND t.sucursal = ? AND ltrim(btrim(t.cliente_code), '0') = ltrim(k.clave, '0')
              AND t.fecha >= current_date - 60) u ON true`,
      [[...claves], sucursal, sucursal, tenantId, sucursal]);
      await sp.raw(`SELECT set_config('statement_timeout', ?, true)`, [antes]);
      return leido.rows as unknown[];
    });
    return new Map((rows as (DetalleRegistro & { clave: string })[]).map((r) => [r.clave, { direccion: r.direccion, ultima: r.ultima, rfc: r.rfc }]));
  } catch (e) {
    alFallar((e as Error).message);
    return new Map();
  }
}

/** Con qué se cobra y entre qué se elige. */
export interface EleccionRegistro {
  /** La clave con la que se cobraría. */
  cliente: string;
  /** Hay más de un registro y nadie ha elegido. */
  falta: boolean;
  /** Lo elegido no es un registro de este cliente. */
  motivo: string | null;
  /** Las demás claves del cliente: ahí también se busca si ya se cobró. */
  otrasClaves: string[];
}

const sinCeros = (c: string) => c.trim().replace(/^0+/, '');

/**
 * `propio` = la clave del pedido. Un registro inactivo no se ofrece para cobrar, pero sí se
 * mira para el doble cobro.
 */
export function elegirRegistro(propio: string, otros: readonly OtroRegistro[], elegido?: unknown): EleccionRegistro {
  const pedida = typeof elegido === 'string' ? elegido.trim() : '';
  const activos = otros.filter((o) => o.activo);
  const opciones = [propio, ...activos.map((o) => o.clave)];
  const cual = pedida ? opciones.find((c) => sinCeros(c) === sinCeros(pedida)) : undefined;
  const cliente = cual ?? propio;
  return {
    cliente,
    falta: !pedida && elegido == null && activos.length > 0,
    motivo: elegido != null && !cual ? 'El registro elegido no es de este cliente en esta sucursal. Vuelve a preguntar y elige otra vez' : null,
    otrasClaves: [propio, ...otros.map((o) => o.clave)].filter((c) => sinCeros(c) !== sinCeros(cliente)),
  };
}

/** El RFC propio; '' si es el genérico, está vacío o mal capturado: ésos no distinguen a nadie. */
const rfcPropio = (r: string): string => (/^X[AE]X/.test(r) || !/^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/.test(r) ? '' : r);

/** Las opciones que ve la cajera: la del pedido primero. Vacío = un solo registro, no hay nada que elegir. */
export function opcionesDeRegistro(
  propio: string, nombre: string, telefono: string | null, otros: readonly OtroRegistro[], detalle: ReadonlyMap<string, DetalleRegistro>,
): PresaleKeplerCustomerRecord[] {
  const activos = otros.filter((o) => o.activo);
  if (!activos.length) return [];
  const una = (code: string, name: string, phone: string | null, delPedido: boolean): PresaleKeplerCustomerRecord => ({
    code, name, phone, address: detalle.get(code)?.direccion ?? null, last_purchase: detalle.get(code)?.ultima ?? null,
    from_order: delPedido,
    ...(typeof detalle.get(code)?.rfc === 'string' ? { rfc: rfcPropio(detalle.get(code)?.rfc as string) } : {}),
  });
  return [una(propio, nombre, telefono, true), ...activos.map((o) => una(o.clave, o.nombre, o.telefono, false))];
}
