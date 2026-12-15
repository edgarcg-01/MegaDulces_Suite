/**
 * `[GP.12.5]` — **Pasar a EMBARCADO un pedido `U-D-40` en Kepler, como lo pasa «Estatus Embarque», cuando la Suite
 * terminó de cargarlo en la unidad.**
 *
 * Plan: `FASE_GP_PLAN_IMPLEMENTACION.md` §2.2 (medido el 2026-11-19) y §6 (E4). Misma forma que `[GP.12.4]`
 * (`kepler-pedido-checado.ts`): la regla y las sentencias, sin base de datos, se prueban solas; el adaptador sólo lee,
 * decide con esto y escribe.
 *
 * ── Lo que escribe Kepler en CHECADO→EMBARCADO (§2.2) ──────────────────────────────────────────────────────
 *  · Cabecera (`kdm1`): `c11` = EMBARCADO, `c69` = hora; **`c43` `N`→`A`**; `c85` de `'0'` a número (domicilio de
 *    entrega) en todos; `c103` (responsable) en 2 de 4.
 *  · Renglones (`kdm2`): `c54` (embarcada); `c62`/`c63` se vacían.
 *  · La *Salida por Embarque* (`U-D-41`: inventario, guía, factura) es OTRA captura que pasa `c43` `A`→`F`: sigue en
 *    Kepler (D26). Esto sólo deja el pedido como lo deja «Estatus Embarque».
 *
 * ── Primer tiempo: la carga completa de un pedido que la Suite ya escribió CHECADO ──────────────────────────
 * Se embarca todo lo checado: `c54` = `c53`, en la misma unidad, sin convertir nada. Sólo llega aquí un pedido cuya
 * carga se terminó con todos sus bultos arriba y cuyo CHECADO escribió la Suite (renglones conocidos).
 *
 * ── Lo que esto deja fuera a propósito (fail-closed: lo no decodificado no se imita) ─────────────────────────
 *  · `c85` (domicilio de entrega): Kepler pone un número; falta el puente al `kdudent` del pedido. Se queda como está.
 *  · `c103` (responsable): falta el puente persona de la Suite → clave de Kepler (P-GP.11).
 *  · `kdm2.c61` (estiba): se desconoce su formato en Kepler (Canindo lo rellena con `3`); la Suite la guarda en
 *    `commercial.vehicle_load_scans`. `c62`/`c63`: sin decodificar.
 */
import { llavePedido, TABLAS_KEPLER, type Sentencia, type Tablas } from './kepler-pedido-checado';

/** Lo que el adaptador lee de Kepler, ya plano. */
export interface PedidoAEmbarcar {
  /** `kdm1.c11`, en mayúsculas y sin espacios. */
  estatus: string;
  /** `kdm1.c43`: `N` abierto, `A` embarcado, `F` cerrado, `C` cancelado. */
  estado: string;
  /** Renglones en `kdm2`. */
  renglones: number;
  /** Renglones con `c53` (checada) vacía o no numérica: no hay qué copiar a `c54`. */
  sin_checada: number;
}

export interface EntradaEmbarcado {
  pedido: PedidoAEmbarcar | null;
  /** Coincidencias por sucursal + serie + folio (más de una = la llave no es única). */
  coincidencias: number;
  /** Renglones que la Suite escribió CHECADO. */
  renglones_suite: number;
}

export type DecisionEmbarcado =
  | { ok: true }
  /** `ya_estaba` = Kepler ya lo trae EMBARCADO (lo escribió la Suite en un intento cuya respuesta se perdió, o alguien a mano). */
  | { ok: false; ya_estaba: boolean; motivo: string };

/** ¿Se puede escribir? Sólo el caso medido; lo demás se rechaza con su porqué. */
export function decidirEmbarcado(e: EntradaEmbarcado): DecisionEmbarcado {
  if (e.coincidencias === 0 || !e.pedido) return { ok: false, ya_estaba: false, motivo: 'Kepler no tiene ese pedido en esa sucursal' };
  if (e.coincidencias > 1) return { ok: false, ya_estaba: false, motivo: `Kepler tiene ${e.coincidencias} pedidos con esa llave: no se sabe cuál escribir` };
  const p = e.pedido;
  if (p.estatus === 'EMBARCADO') return { ok: false, ya_estaba: true, motivo: 'Kepler ya lo trae EMBARCADO' };
  if (p.estado !== 'N') return { ok: false, ya_estaba: false, motivo: `El pedido está en estado ${p.estado || '(vacío)'} en Kepler: sólo se embarca uno abierto (N)` };
  if (p.estatus !== 'CHECADO') return { ok: false, ya_estaba: false, motivo: `El pedido está ${p.estatus || 'sin estatus'} en Kepler: sólo se pasa a EMBARCADO uno CHECADO` };
  if (p.renglones <= 0) return { ok: false, ya_estaba: false, motivo: 'El pedido no tiene renglones en Kepler' };
  if (p.renglones !== e.renglones_suite) {
    return { ok: false, ya_estaba: false, motivo: `Kepler tiene ${p.renglones} renglones y la Suite checó ${e.renglones_suite}: el pedido cambió después del checado` };
  }
  if (p.sin_checada > 0) return { ok: false, ya_estaba: false, motivo: `${p.sin_checada} renglón(es) sin cantidad checada en Kepler: no hay qué embarcar` };
  return { ok: true };
}

export interface PlanEmbarcado {
  sucursal: string;
  serie: number;
  folio: string;
  renglones: number;
  /** `c69` (`HH:MM`, hora de México). */
  hora: string;
}

/**
 * Las sentencias, en orden. La cabecera repite en el `WHERE` lo que se leyó (CHECADO, abierto): si alguien lo tocó en
 * Kepler entre la lectura y la escritura, afecta 0 filas y todo se deshace. Repetirla tras un éxito también da 0 (ya es
 * EMBARCADO y `A`): no escribe dos veces.
 */
export function sentenciasEmbarcado(p: PlanEmbarcado, t: Tablas = TABLAS_KEPLER): Sentencia[] {
  const llave = [p.sucursal, String(p.serie), p.folio];
  return [
    {
      que: 'cabecera del pedido',
      sql: `UPDATE ${t.kdm1} SET c11 = 'EMBARCADO', c69 = $4, c43 = 'A'
             WHERE ${llavePedido(1)} AND upper(btrim(c11::text)) = 'CHECADO' AND btrim(c43) = 'N'`,
      params: [...llave, p.hora],
      esperadas: 1,
    },
    {
      que: 'renglones del pedido',
      sql: `UPDATE ${t.kdm2} SET c54 = c53 WHERE ${llavePedido(1)}`,
      params: llave,
      esperadas: p.renglones,
    },
  ];
}

/** Los permisos que `kepler_push` necesita (GP.12.0e: `gp120e_estatus_pedido.sql`). */
export function permisosEmbarcado(): string[] {
  const col = (tabla: string, c: string) => `has_column_privilege(current_user, '${tabla}', '${c}', 'UPDATE')`;
  return [col('md.kdm1', 'c11'), col('md.kdm1', 'c69'), col('md.kdm1', 'c43'), col('md.kdm2', 'c54')];
}
