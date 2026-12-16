/**
 * ⭐ `[ICR.R6c]` **El interruptor del inventario real, por sucursal** (D43, Edgar 2026-12-16).
 *
 * Un folio TOTAL que no es de prueba es un evento con gente a la vez: congela la tienda y su ajuste va a Kepler. La
 * regla de la veda dice que no se hace sin el simulacro de esa sucursal aprobado (CLAUDE.md, «Nunca», 10). Hasta hoy
 * esa regla era una intención: nada impedía abrir un real en una sucursal que nunca ensayó. Ahora es un dato con
 * dueño (ley 5): el renglón `inventario_real` de `commercial.kepler_push_switch`, una pieza que ya existe por
 * sucursal y tipo (ley 9), apagado en las nueve al nacer. Se enciende por sucursal cuando su simulacro está aprobado.
 *
 * Lo que NO frena: un folio de prueba (no congela ni va a Kepler) ni un cíclico (no es un evento con gente a la vez).
 *
 * ⚠️ Lo que NO aplica, y se declara: un almacén sin sucursal de Kepler de dos dígitos (las rutas sin clave, los
 * almacenes de las pruebas), o con una clave que no tiene ningún renglón en el interruptor, no es una sucursal que
 * el interruptor conozca: ahí el candado no aplica (`no_aplica`). Las nueve sucursales de Kepler tienen renglón.
 */
import type { Knex } from 'knex';

export const TIPO_INVENTARIO_REAL = 'inventario_real';
export const CODIGO_INVENTARIO_REAL_APAGADO = 'INVENTARIO_REAL_APAGADO';

/** `encendido` / `apagado`: el renglón lo dice. `sin_tabla`: no se pudo leer, y se lee como apagado (falla cerrada). */
export type EstadoDelInventarioReal = 'encendido' | 'apagado' | 'no_aplica' | 'sin_tabla';

/**
 * La sucursal de Kepler de un almacén: su clave de Kepler o, sin ella, su código; los dos primeros dígitos cuando
 * siguen un guion (las rutas `01-002` son de la 01). `null` = no es una sucursal de Kepler.
 */
export function sucursalDelAlmacen(w: { kepler_code?: string | null; code?: string | null }): string | null {
  const clave = String(w.kepler_code ?? '').trim() || String(w.code ?? '').trim();
  const m = /^([0-9]{2})(?:-|$)/.exec(clave);
  return m ? m[1] : null;
}

export interface LecturaDelInterruptor {
  sucursal: string | null;
  /** false = la tabla no existe (42P01). */
  tabla: boolean;
  /** El renglón `inventario_real` de esa sucursal, si existe. */
  fila: { encendida: boolean } | null;
  /** La sucursal tiene algún renglón (de cualquier tipo) en el interruptor: es una sucursal que se conoce. */
  conocida: boolean;
}

export function estadoDelInventarioReal(l: LecturaDelInterruptor): EstadoDelInventarioReal {
  if (!l.tabla) return 'sin_tabla';
  if (!l.sucursal) return 'no_aplica';
  if (l.fila) return l.fila.encendida ? 'encendido' : 'apagado';
  // Una sucursal que el interruptor conoce y no tiene renglón de inventario real: apagado (falla cerrada).
  return l.conocida ? 'apagado' : 'no_aplica';
}

/** ¿Se puede abrir este folio? Sólo frena un TOTAL que no es de prueba. */
export function inventarioRealPermite(o: { type: string; esPrueba: boolean; estado: EstadoDelInventarioReal }): boolean {
  if (o.type !== 'full' || o.esPrueba) return true;
  return o.estado === 'encendido' || o.estado === 'no_aplica';
}

export function mensajeInventarioRealApagado(nombre: string | null | undefined): string {
  return `El inventario real está apagado en ${nombre || 'esta sucursal'}: sólo se puede abrir un folio de prueba. `
    + 'Se enciende cuando su simulacro está aprobado.';
}

export interface EstadoDeLaSucursal {
  warehouse_id: string;
  sucursal: string | null;
  estado: EstadoDelInventarioReal;
  nota: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

/** Lee el interruptor de un almacén. Con `trx` dentro del contexto del tenant (RLS). */
export async function leerInventarioReal(
  trx: Knex | Knex.Transaction,
  w: { id: string; kepler_code?: string | null; code?: string | null },
): Promise<EstadoDeLaSucursal> {
  const sucursal = sucursalDelAlmacen(w);
  const base = { warehouse_id: w.id, sucursal, nota: null, updated_at: null, updated_by: null };
  const reg = await trx.raw(`SELECT to_regclass('commercial.kepler_push_switch') IS NOT NULL AS ok`);
  const tabla = !!(reg as { rows: { ok: boolean }[] }).rows[0]?.ok;
  if (!tabla || !sucursal) return { ...base, estado: estadoDelInventarioReal({ sucursal, tabla, fila: null, conocida: false }) };
  const filas = await trx('commercial.kepler_push_switch as s')
    .leftJoin('identity.users as u', 'u.id', 's.updated_by')
    .where('s.sucursal', sucursal)
    .andWhereRaw('s.tenant_id = public.current_tenant_id()')
    .select('s.tipo', 's.encendida', 's.nota', 's.updated_at', 'u.username as updated_by');
  const fila = (filas as Array<{ tipo: string; encendida: boolean; nota: string | null; updated_at: Date | string | null; updated_by: string | null }>)
    .find((f) => f.tipo === TIPO_INVENTARIO_REAL) ?? null;
  const estado = estadoDelInventarioReal({ sucursal, tabla, fila: fila ? { encendida: fila.encendida === true } : null, conocida: filas.length > 0 });
  return {
    ...base,
    estado,
    nota: fila?.nota ?? null,
    updated_at: fila?.updated_at ? new Date(fila.updated_at).toISOString() : null,
    updated_by: fila?.updated_by ?? null,
  };
}
