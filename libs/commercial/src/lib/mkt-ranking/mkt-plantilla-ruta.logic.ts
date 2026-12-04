import type { Canal } from './mkt-ranking.logic';
import { enFiltro, type FiltroVenta, type SucursalInfo } from './mkt-venta.logic';

/** La llave de una camioneta en el ranking. Es `PREFIJO_CAMIONETA` del servicio (la prueba lo fija; importarlo
 * de ahí haría un ciclo servicio ↔ regla). */
export const CLAVE_CAMIONETA = 'ruta:';

/**
 * `[MKT.58]` Los vendedores de ruta que NO vendieron en su canal en el periodo, para que el ranking de vendedores
 * diga que existen («que estén ahí», dev 2026-12-04). Sale de la PLANTILLA de rutas, no de la venta:
 *  · vecinal: las rutas del catálogo con persona asignada y clave de Kepler (vende como `<sucursal>:<clave>`);
 *  · ruta directa: las camionetas de la configuración de comisiones (vende como `ruta:<número>`), MENOS las que ya
 *    son rutas vecinales (la configuración trae `1V002`, que vende vecinal: no es una camioneta sin venta).
 * Telemarketing NO tiene plantilla en la Suite: no se inventa a nadie (la pantalla lo dice).
 *
 * Medido en prod (sólo lectura, semana 48, 23–29 nov 2026): las camionetas 321 y 322 no vendieron nada; la ruta
 * 20005 no vendió vecinal pero SÍ en mostrador, mayoreo y crédito — decir «sin venta» habría sido falso.
 */

export interface PuestoDeRuta {
  canal: Extract<Canal, 'preventa' | 'ruta'>;
  /** La sucursal (la de la ruta; en camionetas, la de su sucursal padre, como en el ranking). */
  warehouse_code: string;
  /** El código de la ruta («1V001», «321»). */
  codigo: string;
}

/** La venta del periodo de una clave de Kepler, en CUALQUIER canal (crédito incluido). */
export interface VentaDeClave { warehouse_code: string; vendedor: string; canal: string; tickets: number }

export interface PuestoSinVenta {
  /** Misma forma de llave que el ranking: `canal|sucursal|vendedor`. */
  clave: string;
  canal: PuestoDeRuta['canal'];
  warehouse_code: string;
  vendedor: string;
  codigo: string;
  /** `sin_venta` = ningún ticket en ningún canal · `otro_canal` = vendió, pero no en el suyo. */
  estado: 'sin_venta' | 'otro_canal';
  otros_canales: string[];
  tickets_otros: number;
}

/** La clave con que vende cada puesto, y la de Kepler con que podría haber vendido por otro canal. */
export function clavesDePuesto(p: PuestoDeRuta): { vendedor: string; kepler: string } {
  const kepler = `${p.warehouse_code}:${p.codigo}`;
  return { vendedor: p.canal === 'ruta' ? `${CLAVE_CAMIONETA}${p.codigo}` : kepler, kepler };
}

/** Une las dos plantillas: cada código en UN canal; el que ya es ruta vecinal no cuenta como camioneta. */
export function armarPlantilla(vecinal: Array<{ suc: string | null; codigo: string | null }>, camionetas: Array<{ suc: string | null; codigo: string | null }>): PuestoDeRuta[] {
  const out = new Map<string, PuestoDeRuta>();
  const vecinales = new Set<string>();
  for (const v of vecinal) {
    const suc = v.suc?.trim(); const codigo = v.codigo?.trim();
    if (!suc || !codigo) continue;
    vecinales.add(codigo.toUpperCase());
    out.set(`preventa|${suc}|${codigo}`, { canal: 'preventa', warehouse_code: suc, codigo });
  }
  for (const c of camionetas) {
    const suc = c.suc?.trim(); const codigo = c.codigo?.trim();
    if (!suc || !codigo || vecinales.has(codigo.toUpperCase())) continue;
    out.set(`ruta|${suc}|${codigo}`, { canal: 'ruta', warehouse_code: suc, codigo });
  }
  return [...out.values()];
}

/**
 * Los puestos de la plantilla que NO aparecen en la actividad de su canal (`claves` = las llaves de la actividad,
 * ya filtradas con el mismo filtro). Respeta canal · sucursal · zona. Orden: sin venta primero, luego por sucursal.
 */
export function puestosSinVenta(
  plantilla: PuestoDeRuta[], claves: ReadonlySet<string>, ventaKepler: VentaDeClave[],
  f: FiltroVenta, sucursales: Map<string, SucursalInfo>,
): PuestoSinVenta[] {
  const out: PuestoSinVenta[] = [];
  for (const p of plantilla) {
    if (!enFiltro(f, p.canal, p.warehouse_code, sucursales)) continue;
    const { vendedor, kepler } = clavesDePuesto(p);
    const clave = `${p.canal}|${p.warehouse_code}|${vendedor}`;
    if (claves.has(clave)) continue;
    const otras = ventaKepler.filter((v) => v.warehouse_code === p.warehouse_code && v.vendedor === kepler && v.tickets > 0);
    out.push({
      clave, canal: p.canal, warehouse_code: p.warehouse_code, vendedor, codigo: p.codigo,
      estado: otras.length ? 'otro_canal' : 'sin_venta',
      otros_canales: [...new Set(otras.map((v) => v.canal))].sort(),
      tickets_otros: otras.reduce((a, v) => a + v.tickets, 0),
    });
  }
  const rango = (x: PuestoSinVenta) => (x.estado === 'sin_venta' ? 0 : 1);
  return out.sort((a, b) => rango(a) - rango(b) || a.warehouse_code.localeCompare(b.warehouse_code) || a.codigo.localeCompare(b.codigo));
}
