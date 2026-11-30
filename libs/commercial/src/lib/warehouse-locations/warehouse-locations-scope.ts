import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { ScopeService, branchKeySql, type ResolvedDimension } from '@megadulces/platform-core';

/**
 * `[UB.3]` El almacén de una operación de Ubicaciones, validado UNA vez para todos los servicios
 * del módulo (alta suelta, captura masiva, asignación). Antes cada servicio lo repetía.
 *
 *  · Visible para quien consulta (alcance de LECTURA, `warehouseIds`).
 *  · No es un camión (`RUTA-*`): los camiones no tienen racks.
 *  · Con alcance de ESCRITURA si `escribir` — comparado contra la clave CANÓNICA de la sucursal
 *    (`branchKeySql`), no contra `code`: en Morelia `code` es `MD-30` y la clave es `30`.
 *
 * Fuera de alcance responde igual que "no existe": no se confirma qué tiene otra sucursal.
 */
export interface AlmacenUbicaciones {
  id: string;
  code: string;
  name: string;
  /** Sucursal de Kepler (`kdii.sucursal`); NULL = sólo Wincaja o ruta, sin ficha de Kepler. */
  kepler_code: string | null;
}

export const ES_RUTA = /^RUTA-/i;

/**
 * `[UB.3b]` — **El 403 dice QUÉ le falta a esa persona, no sólo que no puede.**
 *
 * ── El agujero que cierra (medido en prod el 2026-11-30, ventana 2026-10-01 → 11-30) ────────
 * Un usuario de `direccion` con el permiso `ALMACEN_UBICACIONES_GESTIONAR` otorgado a mano
 * (`identity.user_permissions`, nota «jefe») hizo **6 peticiones de escritura y las 6 dieron
 * 4xx** el 2026-10-29 — `POST /warehouse/locations` ×2, `POST /bulk/preview` ×1 y
 * `GET /batches` ×3, que son exactamente los tres endpoints que pasan por acá con
 * `escribir = true`. Las **30 lecturas** del mismo módulo, el mismo día, dieron **0 errores**.
 * La causa no era el permiso (lo tenía) sino el ALCANCE: `identity.role_scopes` tiene para
 * `direccion` la regla `warehouse: mode = all, mode_write = none` («ve toda la red, no escribe
 * en ninguna parte»), y el permiso y el alcance son dos ejes distintos.
 *
 * El mensaje de entonces —«No puedes cambiar ubicaciones en Padre Hidalgo.»— es verdadero y
 * **no accionable**: quien lo lee acaba de ver el botón, tiene el permiso, y no tiene forma de
 * saber que lo que le falta es alcance de ESCRITURA ni a quién pedírselo. Nadie volvió a
 * intentarlo: 6 intentos, un solo día, y el módulo quedó con 2 de 9 almacenes capturados.
 *
 * Los tres motivos son los tres estados que `ResolvedDimension` ya distingue y que el mensaje
 * aplanaba en uno solo (ADR-056: lo que no se pudo resolver se DECLARA, no se dibuja igual que
 * un «no»):
 *   · `modeWrite = 'none'`  → su rol no edita en ninguna sucursal.
 *   · `modeWrite = 'own'` sin `users.warehouse_code` → `resolvable = false`, alcance DESCONOCIDO.
 *   · con valores → puede, pero en OTRA sucursal; se nombran cuáles.
 *
 * Pura y exportada a propósito: así la prueba la ejerce sin Nest ni base.
 */
export function motivoSinEscritura(dim: ResolvedDimension | null | undefined, nombreAlmacen: string): string {
  const cabeza = `No puedes cambiar ubicaciones en ${nombreAlmacen}`;
  // Sin dimensión resuelta no se INVENTA un motivo: se dice que no se pudo saber (ADR-056).
  if (!dim) return `${cabeza}. No se pudo leer tu alcance de escritura; avisale a Sistemas.`;
  if (dim.modeWrite === 'none') {
    return `${cabeza}: tu puesto no edita el catálogo de ubicaciones en ninguna sucursal. Pedile a un administrador alcance de escritura en Almacén.`;
  }
  if (dim.modeWrite === 'own' && !dim.valuesWrite.length) {
    return `${cabeza}: tu usuario no tiene sucursal asignada. Pedile a un administrador que te la ponga en tu ficha.`;
  }
  if (dim.valuesWrite.length) {
    const suyas = dim.valuesWrite.join(', ');
    return `${cabeza}: sólo puedes cambiarlas en ${dim.valuesWrite.length === 1 ? `la sucursal ${suyas}` : `las sucursales ${suyas}`}.`;
  }
  return `${cabeza}: tu alcance de escritura está vacío. Pedile a un administrador que te asigne sucursal en Almacén.`;
}

export async function almacenDeUbicaciones(
  trx: Knex | Knex.Transaction,
  scope: ScopeService,
  ctx: { visibles: string[] | null; resuelto: Awaited<ReturnType<ScopeService['current']>> },
  warehouseId: string,
  escribir: boolean,
): Promise<AlmacenUbicaciones> {
  if (ctx.visibles !== null && !ctx.visibles.includes(warehouseId)) throw new NotFoundException('Almacén no encontrado.');
  const wh = await trx('commercial.warehouses as w')
    .where('w.id', warehouseId)
    .whereNull('w.deleted_at')
    .first('w.id', 'w.code', 'w.name', 'w.kepler_code', trx.raw(`${branchKeySql('w')} AS clave`));
  if (!wh || ES_RUTA.test(wh.code)) throw new NotFoundException('Almacén no encontrado.');
  if (escribir && !scope.canWrite(ctx.resuelto, 'warehouse', wh.clave)) {
    // `[UB.3b]` El motivo, no sólo el no: el permiso y el alcance son dos ejes y la pantalla
    // sólo mira el primero. Ver `motivoSinEscritura`.
    throw new ForbiddenException(motivoSinEscritura(ctx.resuelto?.dims?.warehouse, wh.name));
  }
  return { id: wh.id, code: wh.code, name: wh.name, kepler_code: wh.kepler_code ? String(wh.kepler_code).trim() : null };
}

/** El contexto de alcance, que se arma FUERA de `tk.run` (ScopeService abre su propia consulta). */
export async function contextoDeAlcance(scope: ScopeService, ruta: string) {
  const visibles = await scope.warehouseIds({}, ruta, 'almacen');
  const resuelto = await scope.current('almacen');
  return { visibles, resuelto };
}
