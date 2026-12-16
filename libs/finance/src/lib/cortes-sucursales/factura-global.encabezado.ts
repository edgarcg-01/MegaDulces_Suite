import type { EncabezadoFacturaGlobal } from './factura-global.escritor';

/**
 * `[CSU.GL.3.1]` De dónde sale el encabezado de la factura global de una sucursal: de los catálogos de su Kepler, por el ODS.
 * Medido el 2026-12-15 en las 8 sucursales con caja: el vendedor del cliente `CONTADO` es el que llevan todas sus globales de 60
 * días, y el almacén de la sucursal es el 1 (la 03 tiene también un 2, que no se usa para esto).
 */
const CAMPOS = ['nombre', 'almacen', 'cliente', 'agente', 'agente_nombre', 'regimen'] as const;
/** El público en general: «Sin obligaciones fiscales». */
const REGIMEN = '616';
const ALMACEN = '1';

/** `?` = sucursal. */
export const SQL_ENCABEZADO_FACTURA_GLOBAL = `
SELECT btrim(s.c2) AS nombre, q.c3 AS almacen, u.c3 AS cliente, btrim(coalesce(u.c11, '')) AS correo, btrim(u.c12) AS agente, v.c3 AS agente_nombre,
       r.c2 AS regimen, concat_ws(' / ', nullif(btrim(u.c17::text), ''), nullif(btrim(u.c18::text), ''), nullif(btrim(u.c19::text), '')) AS descuentos
  FROM kepler_ods.kdms s
  LEFT JOIN kepler_ods.kdiq q ON q.sucursal = s.sucursal AND btrim(q.c1) = s.sucursal AND q.c2 = ${ALMACEN}
  LEFT JOIN kepler_ods.kdud u ON u.sucursal = s.sucursal AND btrim(u.c2) = 'CONTADO'
  LEFT JOIN kepler_ods.kduv v ON v.sucursal = s.sucursal AND btrim(v.c2) = btrim(u.c12)
  LEFT JOIN kepler_ods.kdfe33satrf r ON r.sucursal = s.sucursal AND btrim(r.c1) = '${REGIMEN}'
 WHERE s.sucursal = ? AND btrim(s.c1) = s.sucursal
`;

export function encabezadoFacturaGlobal(sucursal: string, filas: readonly Record<string, unknown>[]): { ok: true; valor: EncabezadoFacturaGlobal } | { ok: false; motivo: string } {
  if (filas.length !== 1) return { ok: false, motivo: `Los catálogos de Kepler de la ${sucursal} dan ${filas.length} encabezados para la factura global, y debe ser uno` };
  const f = Object.fromEntries(Object.entries(filas[0]).map(([k, x]) => [k, x === null || x === undefined ? '' : String(x)]));
  const faltan = CAMPOS.filter((c) => !f[c]?.trim());
  if (faltan.length) return { ok: false, motivo: `En los catálogos de Kepler de la ${sucursal} falta: ${faltan.join(', ')}` };
  const descuentos = (f['descuentos'] ?? '').split(' / ').filter((d) => d && Number(d) !== 0);
  // La pantalla baja el descuento del cliente a cada renglón. Ninguna sucursal lo tiene, así que cómo queda no está medido.
  if (descuentos.length) return { ok: false, motivo: `El cliente CONTADO de la ${sucursal} tiene descuento en Kepler (${descuentos.join(' / ')}): no está medido cómo queda la global` };
  return {
    ok: true,
    valor: {
      nombreSucursal: f['nombre'],
      almacen: { codigo: ALMACEN, nombre: f['almacen'] },
      cliente: { nombre: f['cliente'], correo: f['correo'] || undefined, agente: { codigo: f['agente'], nombre: f['agente_nombre'] } },
      regimenes: { [REGIMEN]: f['regimen'] },
    },
  };
}
